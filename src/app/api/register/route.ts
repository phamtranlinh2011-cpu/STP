import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

async function verifyTurnstile(token: string, ip: string | null) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return process.env.NODE_ENV !== "production" && process.env.TURNSTILE_DEV_BYPASS === "true";
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set("remoteip", ip);
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body, cache: "no-store" });
  if (!response.ok) return false;
  const result = await response.json() as { success?: boolean };
  return result.success === true;
}

export async function POST(request: Request) {
  let createdUid: string | null = null;
  try {
    const body = await request.json() as Record<string, unknown>;
    const fullName = typeof body.fullName === "string" ? body.fullName.trim().replace(/\s+/g, " ") : "";
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const studentId = typeof body.studentId === "string" ? body.studentId.trim().toUpperCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const captchaToken = typeof body.captchaToken === "string" ? body.captchaToken : "";
    if (fullName.length < 2 || fullName.length > 60 || !/^[\p{L}][\p{L}\p{M} .'-]*[\p{L}.]$/u.test(fullName)) return NextResponse.json({ message: "Họ tên không đúng định dạng hoặc độ dài." }, { status: 400 });
    if (!/^[a-z0-9_.]{3,20}$/.test(username)) return NextResponse.json({ message: "Username cần 3–20 ký tự chữ thường, số, dấu chấm hoặc gạch dưới." }, { status: 400 });
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ message: "Gmail không hợp lệ." }, { status: 400 });
    if (!/^[A-Z0-9-]{5,20}$/.test(studentId)) return NextResponse.json({ message: "Mã sinh viên không đúng định dạng." }, { status: 400 });
    if (password.length < 10 || password.length > 64 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return NextResponse.json({ message: "Mật khẩu cần 10–64 ký tự, gồm ít nhất chữ và số." }, { status: 400 });
    if (body.agree !== true) return NextResponse.json({ message: "Bạn cần đồng ý với quy định STP." }, { status: 400 });
    if (!captchaToken || !(await verifyTurnstile(captchaToken, request.headers.get("x-forwarded-for")?.split(",")[0] ?? null))) return NextResponse.json({ message: "Xác minh chống bot thất bại. Hãy thử lại." }, { status: 400 });

    const auth = adminAuth();
    const db = adminDb();
    const user = await auth.createUser({ email, password, displayName: fullName, emailVerified: false, disabled: false });
    createdUid = user.uid;
    const claims = [
      db.collection("emailClaims").doc(hash(email)),
      db.collection("usernameClaims").doc(hash(username)),
      db.collection("studentIdClaims").doc(hash(studentId))
    ];
    await db.runTransaction(async tx => {
      const existing = await Promise.all(claims.map(ref => tx.get(ref)));
      const labels = ["Gmail", "Username", "Mã sinh viên"];
      const duplicate = existing.findIndex(snap => snap.exists);
      if (duplicate >= 0) throw new Error(`${labels[duplicate]} đã được sử dụng.`);
      const uid = user.uid;
      claims.forEach(ref => tx.create(ref, { uid, createdAt: FieldValue.serverTimestamp() }));
      tx.create(db.collection("users").doc(uid), {
        fullName, username, role: "member", status: "pending_email", bio: "", createdAt: FieldValue.serverTimestamp(),
        preferences: { theme: "light", locale: "vi" }
      });
      tx.create(db.collection("privateUsers").doc(uid), {
        email, studentId, verificationStatus: "pending", termsVersion: "2026-12-08", termsAcceptedAt: FieldValue.serverTimestamp()
      });
    });
    const customToken = await auth.createCustomToken(user.uid);
    return NextResponse.json({ customToken, message: "Tạo tài khoản thành công." }, { status: 201 });
  } catch (error) {
    if (createdUid) { try { await adminAuth().deleteUser(createdUid); } catch { /* best-effort rollback */ } }
    const message = error instanceof Error ? error.message : "Không thể tạo tài khoản.";
    const duplicate = /already exists|đã được sử dụng/i.test(message);
    return NextResponse.json({ message: duplicate ? message : "Không thể tạo tài khoản. Hãy kiểm tra cấu hình máy chủ hoặc thử lại." }, { status: duplicate ? 409 : 500 });
  }
}
