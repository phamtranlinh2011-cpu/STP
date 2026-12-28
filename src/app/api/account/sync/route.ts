import { createHash, createHmac } from "node:crypto";
import { NextResponse } from "next/server";
import { FieldValue, type DocumentReference, type DocumentSnapshot } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import {
  DEFAULT_USER_PREFERENCES,
  TERMS_VERSION,
  VERIFICATION_STATUS,
  deriveFallbackStudentId,
  deriveFallbackUsername,
  isBootstrappedSuperAdminIdentity,
  maskStudentId,
  normalizeDisplayName,
  resolveSyncedVerificationStatus,
} from "@/lib/firebase/onboarding-helpers.mjs";
import { resolveEffectiveUserRank } from "@/lib/redeem-code.mjs";
import {
  reserveNextMemberIdInTransaction,
  writeMemberCounterInTransaction,
} from "@/lib/firebase/server-member-counter";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

function hashIdentifier(value: string): string | null {
  const secret = process.env.IDENTIFIER_HASH_SECRET;
  if (!secret || secret.length < 32) return null;
  return createHmac("sha256", secret).update(value).digest("hex");
}

function canonicalGmail(email: string): string {
  const clean = email.trim().toLowerCase();
  const [local, domain] = clean.split("@");
  if (!local || domain !== "gmail.com") return clean;
  return `${local.split("+")[0].replace(/\./g, "")}@gmail.com`;
}

export async function POST(request: Request) {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (!hasAdminCredentials) {
    return NextResponse.json(
      { message: "Máy chủ chưa cấu hình dịch vụ xác minh tài khoản." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  let decoded;
  try {
    decoded = await adminAuth().verifyIdToken(token, true);
  } catch {
    return NextResponse.json({ message: "Phiên đăng nhập không hợp lệ." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  try {
    if (decoded.email_verified !== true) {
      return NextResponse.json(
        { message: "Email chưa được xác minh." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }
    const auth = adminAuth();
    const account = await auth.getUser(decoded.uid);
    if (account.disabled) {
      return NextResponse.json(
        { message: "Tài khoản đã bị vô hiệu hóa." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const db = adminDb();
    const rate = await enforceSharedUserRateLimit(db, decoded.uid, "account-sync", { limit: 15, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn đồng bộ tài khoản quá nhanh. Vui lòng thử lại sau ít giây." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }
    const email = (decoded.email || account.email || "").trim().toLowerCase();

    const syncResult = await db.runTransaction(async (transaction) => {
      const userRef = db.collection("users").doc(decoded.uid);
      const privateRef = db.collection("privateUsers").doc(decoded.uid);
      const pendingRef = db.collection("pendingRegistrations").doc(decoded.uid);
      const adminRef = db.collection("admins").doc(decoded.uid);

      const [userSnap, privateSnap, pendingSnap, adminSnap] = await Promise.all([
        transaction.get(userRef),
        transaction.get(privateRef),
        transaction.get(pendingRef),
        transaction.get(adminRef),
      ]);

      const existingUser = userSnap.exists ? userSnap.data() : null;
      if (existingUser?.status === "suspended") {
        return { ok: false as const, status: 403, message: "Tài khoản STP đang bị tạm khóa. Vui lòng liên hệ quản trị viên." };
      }

      const privateData = privateSnap.exists ? privateSnap.data() : null;
      const pendingData = pendingSnap.exists ? pendingSnap.data() : null;
      const adminDocRole = adminSnap.exists ? String(adminSnap.get("role") || "") : "";
      const hasAdminDoc = adminDocRole === "admin" || adminDocRole === "super_admin";
      const isBootstrappedAdmin =
        hasAdminDoc
        || isBootstrappedSuperAdminIdentity(email, decoded.email_verified === true);

      if (existingUser) {
        const status = String(existingUser.status || "");
        if (!["pending_email", "active"].includes(status)) {
          return { ok: false as const, status: 403, message: "Tài khoản chưa đủ điều kiện kích hoạt." };
        }
        if (!isBootstrappedAdmin) {
          if (
            !privateData?.termsAcceptedAt
            || typeof privateData.studentId !== "string"
            || !privateData.studentId.trim()
          ) {
            return { ok: false as const, status: 403, message: "Tài khoản chưa hoàn tất hồ sơ xác minh." };
          }
        }
      } else if (!pendingData && !isBootstrappedAdmin) {
        return {
          ok: false as const,
          status: 403,
          message: "Tài khoản chưa hoàn tất đăng ký hoặc đang bị khóa. Vui lòng liên hệ quản trị viên.",
        };
      }

      // Resolve profile fields cleanly before any remaining reads or writes.
      const existingRawFullName = typeof existingUser?.fullName === "string" ? existingUser.fullName : "";
      const hasValidExistingName =
        existingRawFullName.length >= 1
        && existingRawFullName.length <= 60
        && existingRawFullName.trim() === existingRawFullName;
      const rawFullName =
        (hasValidExistingName ? existingRawFullName : undefined)
        || (typeof pendingData?.fullName === "string" ? pendingData.fullName : undefined)
        || account.displayName;
      const fullName = normalizeDisplayName(rawFullName, email);

      const rawUsername =
        (typeof existingUser?.username === "string" ? existingUser.username : undefined)
        || (typeof pendingData?.username === "string" ? pendingData.username : undefined);
      const username =
        rawUsername && /^[a-z0-9_.]{3,20}$/.test(rawUsername)
          ? rawUsername
          : deriveFallbackUsername(email, decoded.uid);

      const rawExistingStudentId =
        typeof privateData?.studentId === "string"
        && privateData.studentId.trim().length >= 5
        && privateData.studentId.trim().length <= 20
          ? privateData.studentId.trim()
          : undefined;
      const rawPendingStudentId =
        typeof pendingData?.studentId === "string"
        && pendingData.studentId.trim().length >= 5
        && pendingData.studentId.trim().length <= 20
          ? pendingData.studentId.trim().toUpperCase()
          : undefined;
      const studentId = rawExistingStudentId ?? rawPendingStudentId ?? deriveFallbackStudentId(decoded.uid);

      const claimWrites: DocumentReference[] = [];
      if (!existingUser && pendingData) {
        const emailHmac = email ? hashIdentifier(canonicalGmail(email)) : null;
        const usernameHmac = hashIdentifier(username);
        const studentIdHmac = hashIdentifier(studentId);
        if (!usernameHmac || !studentIdHmac || (email && !emailHmac)) {
          return {
            ok: false as const,
            status: 503,
            message: "Máy chủ chưa cấu hình khóa bảo mật định danh để kích hoạt tài khoản.",
          };
        }
        const candidateClaimRefs: Array<{ ref: DocumentReference; label: string; writeOnMissing: boolean }> = [
          { ref: db.collection("usernameClaims").doc(usernameHmac), label: "Username", writeOnMissing: true },
          { ref: db.collection("studentIdClaims").doc(studentIdHmac), label: "Mã sinh viên", writeOnMissing: true },
          { ref: db.collection("clientUsernameClaims").doc(createHash("sha256").update(username.toLowerCase()).digest("hex")), label: "Username", writeOnMissing: false },
          { ref: db.collection("clientStudentIdClaims").doc(createHash("sha256").update(studentId.toUpperCase()).digest("hex")), label: "Mã sinh viên", writeOnMissing: false },
        ];
        if (emailHmac) candidateClaimRefs.push({ ref: db.collection("emailClaims").doc(emailHmac), label: "Gmail", writeOnMissing: true });

        const claimSnaps = await Promise.all(candidateClaimRefs.map((item) => transaction.get(item.ref)));
        for (let i = 0; i < claimSnaps.length; i += 1) {
          const snap = claimSnaps[i];
          if (snap.exists && snap.get("uid") !== decoded.uid) {
            return {
              ok: false as const,
              status: 409,
              message: `${candidateClaimRefs[i].label} đã được sử dụng cho một tài khoản khác.`,
            };
          }
          if (!snap.exists && candidateClaimRefs[i].writeOnMissing) {
            claimWrites.push(candidateClaimRefs[i].ref);
          }
        }
      }

      const rawExistingMemberId =
        typeof existingUser?.memberId === "string"
        && /^[0-9]{6}$/.test(existingUser.memberId)
        && existingUser.memberId !== "000000"
          ? existingUser.memberId
          : null;

      let existingPublicSnap: DocumentSnapshot | null = rawExistingMemberId
        ? await transaction.get(db.collection("publicProfiles").doc(rawExistingMemberId))
        : null;

      const canReuseMemberId = Boolean(
        rawExistingMemberId && (!existingPublicSnap?.exists || existingPublicSnap.get("uid") === decoded.uid),
      );

      let allocatedSlot: Awaited<ReturnType<typeof reserveNextMemberIdInTransaction>> | null = null;
      let assignedMemberId: string;
      if (canReuseMemberId) {
        assignedMemberId = rawExistingMemberId!;
      } else {
        allocatedSlot = await reserveNextMemberIdInTransaction(db, transaction, decoded.uid);
        assignedMemberId = allocatedSlot.memberId;
        existingPublicSnap = allocatedSlot.existingPublicProfileSnap;
      }

      const resolvedRole: "member" | "admin" | "super_admin" =
        adminDocRole === "super_admin" || adminDocRole === "admin"
          ? adminDocRole
          : existingUser?.role === "super_admin" || existingUser?.role === "admin"
            ? existingUser.role
            : isBootstrappedAdmin
              ? "super_admin"
              : "member";

      const resolvedVerificationStatus = resolveSyncedVerificationStatus({
        studentId,
        currentStatus: privateData?.verificationStatus,
      });
      const resolvedRank = resolveEffectiveUserRank(existingUser?.rank, existingUser?.premiumExpiresAt);
      const isOfficialStudentVerified =
        resolvedVerificationStatus === VERIFICATION_STATUS.STUDENT_VERIFIED;
      const verifiedAt = FieldValue.serverTimestamp();

      // Writes begin only after all reads above have completed.
      if (allocatedSlot) {
        writeMemberCounterInTransaction(db, transaction, allocatedSlot.counterNumber, assignedMemberId);
      }

      for (const claimRef of claimWrites) {
        transaction.create(claimRef, { uid: decoded.uid, createdAt: verifiedAt });
      }

      if (!privateSnap.exists) {
        transaction.set(privateRef, {
          email: email || `${decoded.uid}@users.stp.local`,
          studentId,
          accountType: isBootstrappedAdmin
            ? "administrator"
            : account.providerData.some((item) => item.providerId === "password")
              ? "email_password"
              : "google",
          verificationStatus: resolvedVerificationStatus,
          termsVersion: TERMS_VERSION,
          termsAcceptedAt: verifiedAt,
          emailVerifiedAt: verifiedAt,
        });
      } else {
        const privatePatch: Record<string, unknown> = {
          verificationStatus: resolvedVerificationStatus,
          emailVerifiedAt: verifiedAt,
        };
        if (!privateData?.termsAcceptedAt) privatePatch.termsAcceptedAt = verifiedAt;
        if (!privateData?.termsVersion) privatePatch.termsVersion = TERMS_VERSION;
        if (typeof privateData?.studentId !== "string" || !privateData.studentId.trim()) {
          privatePatch.studentId = studentId;
        }
        transaction.set(privateRef, privatePatch, { merge: true });
      }

      if (!existingUser) {
        transaction.set(userRef, {
          memberId: assignedMemberId,
          fullName,
          username,
          studentIdMasked: maskStudentId(studentId),
          role: resolvedRole,
          rank: resolvedRank,
          status: "active",
          studentVerified: isOfficialStudentVerified,
          bio: "",
          receivedLikesCount: 0,
          profileVisibility: "members",
          preferences: DEFAULT_USER_PREFERENCES,
          createdAt: verifiedAt,
          updatedAt: verifiedAt,
          emailVerifiedAt: verifiedAt,
        });
      } else {
        const userPatch: Record<string, unknown> = {
          status: "active",
          emailVerifiedAt: verifiedAt,
          updatedAt: verifiedAt,
        };
        if (!canReuseMemberId) {
          userPatch.memberId = assignedMemberId;
        }
        if (!hasValidExistingName) {
          userPatch.fullName = fullName;
        }
        if (typeof existingUser.bio !== "string") {
          userPatch.bio = "";
        }
        if (!existingUser.preferences || typeof existingUser.preferences !== "object") {
          userPatch.preferences = DEFAULT_USER_PREFERENCES;
        }
        if (existingUser.role !== resolvedRole) {
          userPatch.role = resolvedRole;
        }
        if (existingUser.rank !== resolvedRank) {
          userPatch.rank = resolvedRank;
          if (resolvedRank === "free" && existingUser.premiumExpiresAt !== undefined) {
            userPatch.premiumExpiresAt = FieldValue.delete();
          }
        }
        if (Boolean(existingUser.studentVerified) !== isOfficialStudentVerified) {
          userPatch.studentVerified = isOfficialStudentVerified;
        }
        transaction.update(userRef, userPatch);
      }

      const publicProfileRef = db.collection("publicProfiles").doc(assignedMemberId);
      if (!existingPublicSnap?.exists) {
        transaction.set(publicProfileRef, {
          memberId: assignedMemberId,
          uid: decoded.uid,
          fullName,
          username,
          bio: typeof existingUser?.bio === "string" ? existingUser.bio.slice(0, 500) : "",
          profileVisibility: existingUser?.profileVisibility === "private" ? "private" : "members",
          role: resolvedRole,
          rank: resolvedRank,
          emailVerified: true,
          studentVerified: isOfficialStudentVerified,
          createdAt: verifiedAt,
          updatedAt: verifiedAt,
        });
      } else if (existingPublicSnap.get("uid") === decoded.uid) {
        transaction.update(publicProfileRef, {
          emailVerified: true,
          studentVerified: isOfficialStudentVerified,
          fullName,
          role: resolvedRole,
          rank: resolvedRank,
          updatedAt: verifiedAt,
        });
      }

      if (pendingSnap.exists) {
        transaction.delete(pendingRef);
      }

      return { ok: true as const, memberId: assignedMemberId, verificationStatus: resolvedVerificationStatus };
    });

    if (!syncResult.ok) {
      return NextResponse.json(
        { message: syncResult.message },
        { status: syncResult.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { ok: true, memberId: syncResult.memberId, verificationStatus: syncResult.verificationStatus },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const errorCode =
      typeof error === "object" && error && "code" in error ? String((error as { code?: unknown }).code || "") : "";
    const isQuotaOrUnavailable =
      error instanceof Error
      && (
        /giới hạn mã thành viên/i.test(error.message)
        || /permission[- ]denied|insufficient|unavailable|credential|iam/i.test(error.message)
        || errorCode === "7"
        || errorCode === "14"
        || errorCode.includes("permission-denied")
      );
    const message = error instanceof Error && /giới hạn mã thành viên/i.test(error.message)
      ? error.message
      : isQuotaOrUnavailable
        ? "Dịch vụ đồng bộ tài khoản trên máy chủ tạm thời không khả dụng."
        : "Không thể đồng bộ tài khoản ngay lúc này.";
    return NextResponse.json({ message }, { status: isQuotaOrUnavailable ? 503 : 500, headers: { "Cache-Control": "no-store" } });
  }
}
