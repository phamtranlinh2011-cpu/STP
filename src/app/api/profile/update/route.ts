import { createHash, createHmac } from "node:crypto";
import { NextResponse } from "next/server";
import { FieldPath, FieldValue, type DocumentReference, type DocumentSnapshot, type Firestore } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { isActivePrivateUserData, isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

const USERNAME_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
const NAME_SYNC_MAX_DOCS_PER_COLLECTION = 400;

function hashUsername(value: string): string {
  const secret = process.env.IDENTIFIER_HASH_SECRET;
  if (!secret || secret.length < 32) throw new Error("USERNAME_CLAIM_CONFIG_MISSING");
  return createHmac("sha256", secret).update(value).digest("hex");
}

function isExpiredCooldownClaim(snap: DocumentSnapshot | null, nowMs: number): boolean {
  if (!snap?.exists) return false;
  if (snap.get("status") !== "cooldown") return false;
  const reservedUntil = Number(snap.get("reservedUntil") || 0);
  return Number.isFinite(reservedUntil) && reservedUntil > 0 && reservedUntil <= nowMs;
}

async function syncFieldByMatch(
  db: Firestore,
  collectionName: string,
  matchField: string,
  uid: string,
  updateField: string,
  value: string,
): Promise<{ updated: number; truncated: boolean }> {
  let updated = 0;
  let cursor: string | null = null;
  let truncated = false;
  while (updated < NAME_SYNC_MAX_DOCS_PER_COLLECTION) {
    const remaining = NAME_SYNC_MAX_DOCS_PER_COLLECTION - updated;
    const pageSize = Math.min(200, remaining);
    let q = db
      .collection(collectionName)
      .where(matchField, "==", uid)
      .orderBy(FieldPath.documentId())
      .limit(pageSize);
    if (cursor) q = q.startAfter(cursor);
    const snap = await q.get();
    if (snap.empty) break;
    const batch = db.batch();
    for (const docSnap of snap.docs) {
      batch.update(docSnap.ref, { [updateField]: value });
    }
    await batch.commit();
    updated += snap.size;
    cursor = snap.docs[snap.docs.length - 1].id;
    if (snap.size < pageSize) break;
    if (updated >= NAME_SYNC_MAX_DOCS_PER_COLLECTION) truncated = true;
  }
  return { updated, truncated };
}

export async function POST(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Dịch vụ hồ sơ chưa được cấu hình." }, { status: 503 });
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return NextResponse.json({ message: "Vui lòng đăng nhập." }, { status: 401 });

  try {
    const decoded = await adminAuth().verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) return NextResponse.json({ message: "Tài khoản chưa đủ điều kiện." }, { status: 403 });
    const db = adminDb();
    const rate = await enforceSharedUserRateLimit(db, decoded.uid, "profile-update", { limit: 6, windowMs: 5 * 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn cập nhật hồ sơ quá nhiều lần. Vui lòng thử lại sau ít phút." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }
    const account = await adminAuth().getUser(decoded.uid);
    if (account.disabled) return NextResponse.json({ message: "Tài khoản đã bị vô hiệu hóa." }, { status: 403 });

    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 8192) return NextResponse.json({ message: "Dữ liệu quá lớn." }, { status: 413 });
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid payload");
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ message: "Dữ liệu hồ sơ không hợp lệ." }, { status: 400 });
    }

    const fullName = typeof body.fullName === "string" ? body.fullName.trim().replace(/\s+/g, " ") : "";
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const bio = typeof body.bio === "string" ? body.bio.trim() : "";
    if (fullName.length < 2 || fullName.length > 60) return NextResponse.json({ message: "Tên hiển thị cần từ 2 đến 60 ký tự." }, { status: 400 });
    if (!/^[a-z0-9_.]{3,20}$/.test(username)) return NextResponse.json({ message: "Username cần 3–20 ký tự chữ thường, số, dấu chấm hoặc gạch dưới." }, { status: 400 });
    if (bio.length > 500) return NextResponse.json({ message: "Phần giới thiệu tối đa 500 ký tự." }, { status: 400 });

    const nowMs = Date.now();
    const userRef = db.collection("users").doc(decoded.uid);
    const privateRef = db.collection("privateUsers").doc(decoded.uid);
    const adminRef = db.collection("admins").doc(decoded.uid);
    const transactionResult = await db.runTransaction(async transaction => {
      const [userSnap, privateSnap, adminSnap] = await Promise.all([
        transaction.get(userRef), transaction.get(privateRef), transaction.get(adminRef),
      ]);
      const isAdmin = (adminSnap.exists && ["admin", "super_admin"].includes(String(adminSnap.get("role"))))
        || isBootstrappedSuperAdminIdentity(decoded.email || account.email, decoded.email_verified === true);
      if (!userSnap.exists || userSnap.get("status") !== "active" || (!isAdmin && !isActivePrivateUserData(privateSnap.data()))) throw new Error("PROFILE_NOT_ACTIVE");

      const memberId = String(userSnap.get("memberId") || "");
      if (!/^\d{6}$/.test(memberId) || memberId === "000000") throw new Error("PROFILE_NOT_READY");
      const profileRef = db.collection("publicProfiles").doc(memberId);
      const profileSnap = await transaction.get(profileRef);
      if (!profileSnap.exists || profileSnap.get("uid") !== decoded.uid) throw new Error("PROFILE_NOT_READY");

      const previousFullName = String(userSnap.get("fullName") || "");
      const previousUsername = String(userSnap.get("username") || "").toLowerCase();
      let oldClaimRef: DocumentReference | null = null;
      let newClaimRef: DocumentReference | null = null;
      let oldClientClaimRef: DocumentReference | null = null;
      let newClientClaimRef: DocumentReference | null = null;
      let oldClaimSnap: DocumentSnapshot | null = null;
      let newClaimSnap: DocumentSnapshot | null = null;
      let oldClientClaimSnap: DocumentSnapshot | null = null;
      let newClientClaimSnap: DocumentSnapshot | null = null;
      const usernameChanged = username !== previousUsername;
      if (usernameChanged) {
        const oldHash = previousUsername ? hashUsername(previousUsername) : null;
        const newHash = hashUsername(username);
        oldClaimRef = oldHash ? db.collection("usernameClaims").doc(oldHash) : null;
        newClaimRef = db.collection("usernameClaims").doc(newHash);
        oldClientClaimRef = previousUsername
          ? db.collection("clientUsernameClaims").doc(createHash("sha256").update(previousUsername).digest("hex"))
          : null;
        newClientClaimRef = db.collection("clientUsernameClaims").doc(createHash("sha256").update(username).digest("hex"));
        const claimReads = await Promise.all([
          oldClaimRef ? transaction.get(oldClaimRef) : Promise.resolve(null),
          transaction.get(newClaimRef),
          oldClientClaimRef ? transaction.get(oldClientClaimRef) : Promise.resolve(null),
          transaction.get(newClientClaimRef),
        ]);
        oldClaimSnap = claimReads[0];
        newClaimSnap = claimReads[1];
        oldClientClaimSnap = claimReads[2];
        newClientClaimSnap = claimReads[3];
        if (
          (newClaimSnap?.exists
            && newClaimSnap.get("uid") !== decoded.uid
            && !isExpiredCooldownClaim(newClaimSnap, nowMs))
          || (newClientClaimSnap?.exists && newClientClaimSnap.get("uid") !== decoded.uid)
        ) {
          throw new Error("USERNAME_TAKEN");
        }
        if (
          (oldClaimSnap?.exists && oldClaimSnap.get("uid") !== decoded.uid)
          || (oldClientClaimSnap?.exists && oldClientClaimSnap.get("uid") !== decoded.uid)
        ) {
          throw new Error("USERNAME_CLAIM_MISMATCH");
        }
      }

      const updatedAt = FieldValue.serverTimestamp();
      transaction.update(userRef, { fullName, username, bio, updatedAt });
      transaction.update(profileRef, { fullName, username, bio, updatedAt });
      if (newClaimRef) {
        if (!newClaimSnap?.exists) {
          transaction.create(newClaimRef, { uid: decoded.uid, status: "active", createdAt: updatedAt, updatedAt });
        } else {
          transaction.set(newClaimRef, { uid: decoded.uid, status: "active", reservedUntil: FieldValue.delete(), releasedAt: FieldValue.delete(), updatedAt }, { merge: true });
        }
      }
      if (oldClaimRef && oldClaimRef.path !== newClaimRef?.path) {
        // Hold old username for 30 days to prevent immediate hijacking or impersonation.
        transaction.set(oldClaimRef, {
          uid: decoded.uid,
          status: "cooldown",
          reservedUntil: nowMs + USERNAME_COOLDOWN_MS,
          releasedAt: updatedAt,
          updatedAt,
        }, { merge: true });
      }
      if (oldClientClaimRef && oldClientClaimSnap?.exists && oldClientClaimRef.path !== newClientClaimRef?.path) {
        transaction.delete(oldClientClaimRef);
      }
      return {
        memberId,
        fullName,
        username,
        bio,
        nameChanged: fullName !== previousFullName,
        usernameChanged,
        usernameCooldownDays: usernameChanged ? 30 : 0,
      };
    });

    let nameSyncedCount = 0;
    let nameSyncTruncated = false;
    if (transactionResult.nameChanged) {
      const [postsSync, commentsSync, replySync, materialsSync] = await Promise.allSettled([
        syncFieldByMatch(db, "forumPosts", "authorId", decoded.uid, "authorName", fullName),
        syncFieldByMatch(db, "forumComments", "authorId", decoded.uid, "authorName", fullName),
        syncFieldByMatch(db, "forumComments", "replyToAuthorId", decoded.uid, "replyToAuthorName", fullName),
        syncFieldByMatch(db, "materials", "authorId", decoded.uid, "authorName", fullName),
        db.collection("contributionStats").doc(decoded.uid).set({ name: fullName, updatedAt: FieldValue.serverTimestamp() }, { merge: true }),
      ]);
      for (const result of [postsSync, commentsSync, replySync, materialsSync]) {
        if (result.status === "fulfilled") {
          nameSyncedCount += result.value.updated;
          if (result.value.truncated) nameSyncTruncated = true;
        }
      }
    }

    try { await adminAuth().updateUser(decoded.uid, { displayName: fullName }); } catch { /* Firestore is canonical; Auth display name is a best-effort mirror. */ }
    return NextResponse.json(
      {
        memberId: transactionResult.memberId,
        fullName: transactionResult.fullName,
        username: transactionResult.username,
        bio: transactionResult.bio,
        usernameCooldownDays: transactionResult.usernameCooldownDays,
        nameSyncedCount,
        nameSyncTruncated,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "USERNAME_TAKEN") return NextResponse.json({ message: "Username này đã được sử dụng hoặc đang trong thời gian tạm giữ." }, { status: 409 });
    if (message === "PROFILE_NOT_ACTIVE") return NextResponse.json({ message: "Tài khoản chưa xác minh hoặc đã bị khóa." }, { status: 403 });
    if (message === "PROFILE_NOT_READY") return NextResponse.json({ message: "Hồ sơ thành viên chưa sẵn sàng." }, { status: 409 });
    if (message === "USERNAME_CLAIM_MISMATCH") return NextResponse.json({ message: "Không thể xác minh quyền sở hữu username hiện tại. Hãy liên hệ quản trị viên." }, { status: 409 });
    if (message === "USERNAME_CLAIM_CONFIG_MISSING") return NextResponse.json({ message: "Máy chủ chưa cấu hình IDENTIFIER_HASH_SECRET để đổi username an toàn." }, { status: 503 });
    return NextResponse.json({ message: "Không thể cập nhật hồ sơ." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
