import { NextResponse } from "next/server";
import { FieldValue, type DocumentReference, type DocumentSnapshot } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  if (!hasAdminCredentials) {
    return NextResponse.json({ message: "Máy chủ chưa cấu hình dịch vụ xác minh tài khoản." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const auth = adminAuth();
    const decoded = await auth.verifyIdToken(token, true);
    if (decoded.email_verified !== true) {
      return NextResponse.json({ message: "Email chưa được xác minh." }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    const account = await auth.getUser(decoded.uid);
    if (account.disabled) {
      return NextResponse.json({ message: "Tài khoản đã bị vô hiệu hóa." }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }

    const db = adminDb();
    const activated = await db.runTransaction(async transaction => {
      const userRef = db.collection("users").doc(decoded.uid);
      const privateRef = db.collection("privateUsers").doc(decoded.uid);
      const adminRef = db.collection("admins").doc(decoded.uid);
      const [userSnap, privateSnap, adminSnap] = await Promise.all([
        transaction.get(userRef),
        transaction.get(privateRef),
        transaction.get(adminRef),
      ]);
      if (!userSnap.exists || !privateSnap.exists) return false;

      const status = userSnap.get("status");
      const privateData = privateSnap.data();
      const isBootstrappedAdmin = (adminSnap.exists
        && ["admin", "super_admin"].includes(String(adminSnap.get("role")))
        && privateData?.accountType === "administrator")
        || isBootstrappedSuperAdminIdentity(decoded.email || account.email, decoded.email_verified === true);
      if (!["pending_email", "active"].includes(String(status))) return false;
      if (isBootstrappedAdmin) {
        if (privateData?.verificationStatus !== "pending_email" && privateData?.verificationStatus !== "verified") return false;
      } else if (!privateData?.termsAcceptedAt || typeof privateData.studentId !== "string" || !privateData.studentId.trim()) {
        return false;
      }

      const memberId = userSnap.get("memberId");
      let publicProfileRef: DocumentReference | null = null;
      let publicProfileSnap: DocumentSnapshot | null = null;
      if (typeof memberId === "string" && /^[0-9]{6}$/.test(memberId) && memberId !== "000000") {
        publicProfileRef = db.collection("publicProfiles").doc(memberId);
        publicProfileSnap = await transaction.get(publicProfileRef);
      }

      const verifiedAt = FieldValue.serverTimestamp();
      transaction.update(userRef, { status: "active", emailVerifiedAt: verifiedAt });
      transaction.set(privateRef, {
        verificationStatus: "verified",
        emailVerifiedAt: verifiedAt,
      }, { merge: true });
      if (publicProfileRef && publicProfileSnap?.exists && publicProfileSnap.get("uid") === decoded.uid) {
        transaction.update(publicProfileRef, { emailVerified: true, updatedAt: verifiedAt });
      }
      return true;
    });

    if (!activated) {
      return NextResponse.json({ message: "Tài khoản chưa hoàn tất đăng ký hoặc đang bị khóa. Vui lòng liên hệ quản trị viên." }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Phiên đăng nhập không hợp lệ." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
}
