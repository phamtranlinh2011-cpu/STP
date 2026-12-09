import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const header = request.headers.get("authorization") || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

    if (!hasAdminCredentials) {
      const decoded = await adminAuth().verifyIdToken(token);
      if (decoded.email_verified !== true) {
        return NextResponse.json({ message: "Email chưa được xác minh." }, { status: 403 });
      }
      return NextResponse.json({ ok: true, mode: "client" }, { headers: { "Cache-Control": "no-store" } });
    }

    const decoded = await adminAuth().verifyIdToken(token, true);
    if (decoded.email_verified !== true) {
      return NextResponse.json({ message: "Email chưa được xác minh." }, { status: 403 });
    }

    const db = adminDb();
    const verifiedAt = FieldValue.serverTimestamp();
    await db.runTransaction(async transaction => {
      transaction.set(db.collection("users").doc(decoded.uid), {
        status: "active",
        emailVerifiedAt: verifiedAt
      }, { merge: true });
      transaction.set(db.collection("privateUsers").doc(decoded.uid), {
        verificationStatus: "verified",
        emailVerifiedAt: verifiedAt
      }, { merge: true });
    });

    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Phiên đăng nhập không hợp lệ." }, { status: 401 });
  }
}
