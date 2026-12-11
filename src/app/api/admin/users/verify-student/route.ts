import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import {
  VERIFICATION_STATUS,
  isBootstrappedSuperAdminIdentity,
  isFallbackStudentId,
} from "@/lib/firebase/onboarding-helpers.mjs";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!hasAdminCredentials) {
    return NextResponse.json({ message: "Admin service is not configured." }, { status: 503 });
  }
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  try {
    const auth = adminAuth();
    const decoded = await auth.verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) {
      return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 2048) {
      return NextResponse.json({ message: "Payload too large" }, { status: 413 });
    }
    const body = JSON.parse(rawBody) as { uid?: unknown; verified?: unknown };
    const targetUid = typeof body.uid === "string" ? body.uid.trim() : "";
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(targetUid) || typeof body.verified !== "boolean") {
      return NextResponse.json({ message: "Invalid target or verification state." }, { status: 400 });
    }

    const db = adminDb();
    const [adminSnap, actorSnap, actorAuth] = await Promise.all([
      db.collection("admins").doc(decoded.uid).get(),
      db.collection("users").doc(decoded.uid).get(),
      auth.getUser(decoded.uid),
    ]);

    const isBootstrappedActor = isBootstrappedSuperAdminIdentity(
      decoded.email || actorAuth.email,
      decoded.email_verified === true,
    );
    const actorAdminRole = adminSnap.exists ? String(adminSnap.get("role") || "") : "";
    const hasSuperDoc = actorAdminRole === "super_admin";
    const actorAllowed = !actorAuth.disabled && (isBootstrappedActor
      ? (!actorSnap.exists || actorSnap.get("status") !== "suspended")
      : (hasSuperDoc && actorSnap.exists && actorSnap.get("status") === "active"));
    if (!actorAllowed) {
      return NextResponse.json({ message: "Only an active super administrator can approve student verification." }, { status: 403 });
    }

    const userRef = db.collection("users").doc(targetUid);
    const privateRef = db.collection("privateUsers").doc(targetUid);

    const outcome = await db.runTransaction(async (transaction) => {
      const [targetUserSnap, targetPrivateSnap] = await Promise.all([
        transaction.get(userRef),
        transaction.get(privateRef),
      ]);
      if (!targetUserSnap.exists || !targetPrivateSnap.exists) {
        throw new Error("TARGET_NOT_FOUND");
      }

      const studentId = String(targetPrivateSnap.get("studentId") || "").trim();
      const hasNonFallbackStudentId = studentId.length >= 5 && !isFallbackStudentId(studentId);
      if (body.verified && !hasNonFallbackStudentId) {
        throw new Error("FALLBACK_STUDENT_ID");
      }

      const nextVerificationStatus = body.verified
        ? VERIFICATION_STATUS.STUDENT_VERIFIED
        : hasNonFallbackStudentId
          ? VERIFICATION_STATUS.PENDING_REVIEW
          : VERIFICATION_STATUS.EMAIL_VERIFIED;
      const memberId = typeof targetUserSnap.get("memberId") === "string"
        ? String(targetUserSnap.get("memberId"))
        : "";
      const publicRef = /^\d{6}$/.test(memberId) && memberId !== "000000"
        ? db.collection("publicProfiles").doc(memberId)
        : null;
      const publicSnap = publicRef ? await transaction.get(publicRef) : null;
      const now = FieldValue.serverTimestamp();

      const privatePatch: Record<string, unknown> = {
        verificationStatus: nextVerificationStatus,
      };
      if (body.verified) {
        privatePatch.studentVerifiedAt = now;
        privatePatch.studentVerifiedBy = decoded.uid;
      } else {
        privatePatch.studentVerifiedAt = FieldValue.delete();
        privatePatch.studentVerifiedBy = FieldValue.delete();
      }
      transaction.update(privateRef, privatePatch);
      transaction.update(userRef, {
        studentVerified: body.verified,
        updatedAt: now,
      });
      if (publicRef && publicSnap?.exists && publicSnap.get("uid") === targetUid) {
        transaction.update(publicRef, {
          studentVerified: body.verified,
          updatedAt: now,
        });
      }

      return { verificationStatus: nextVerificationStatus, studentVerified: body.verified };
    });

    try {
      await db.collection("auditLogs").add({
        actorUid: decoded.uid,
        actorRole: "super_admin",
        action: body.verified ? "account.verify_student" : "account.unverify_student",
        entityType: "user",
        entityId: targetUid,
        summary: `${body.verified ? "Approved official student verification" : "Revoked student verification"} for member account.`,
        createdAt: FieldValue.serverTimestamp(),
      });
    } catch { /* Verification state is already committed. */ }

    return NextResponse.json(
      { ok: true, ...outcome },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    if (msg === "TARGET_NOT_FOUND") {
      return NextResponse.json({ message: "Member account was not found." }, { status: 404 });
    }
    if (msg === "FALLBACK_STUDENT_ID") {
      return NextResponse.json(
        { message: "Tài khoản này chưa khai báo mã sinh viên hợp lệ (đang dùng mã tạm thời)." },
        { status: 409 },
      );
    }
    return NextResponse.json({ message: "Unable to update student verification." }, { status: 400 });
  }
}
