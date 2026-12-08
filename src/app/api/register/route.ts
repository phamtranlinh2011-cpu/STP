import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";
import { FieldValue, type DocumentReference } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";
const hash = (value: string) => {
  const secret = process.env.IDENTIFIER_HASH_SECRET;
  if (!secret || secret.length < 32) throw new Error("IDENTIFIER_HASH_SECRET must contain at least 32 characters.");
  return createHmac("sha256", secret).update(value).digest("hex");
};
function canonicalGmail(email: string) {
  const [local] = email.split("@");
  return `${local.split("+")[0].replace(/\./g, "")}@gmail.com`;
}

async function verifyTurnstile(token: string, ip: string | null) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return process.env.NODE_ENV !== "production" && process.env.TURNSTILE_DEV_BYPASS === "true";
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", body, cache: "no-store", signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) return false;
    const result = await response.json() as { success?: boolean; hostname?: string };
    if (result.success !== true) return false;
    const hostname = typeof result.hostname === "string" ? result.hostname.toLowerCase() : "";
    if (!hostname) return false;

    // Localhost is accepted only for local development, never in production.
    if (process.env.NODE_ENV !== "production" && ["localhost", "127.0.0.1"].includes(hostname)) {
      return true;
    }

    let configuredHost = "";
    try {
      configuredHost = process.env.NEXT_PUBLIC_APP_URL
        ? new URL(process.env.NEXT_PUBLIC_APP_URL).hostname.toLowerCase()
        : "";
    } catch {
      return false;
    }
    const vercelHost = (process.env.VERCEL_URL || "").toLowerCase();
    const allowedHosts = [configuredHost, vercelHost].filter(Boolean);
    return allowedHosts.includes(hostname);
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  let createdUid: string | null = null;
  let claimRefs: DocumentReference[] = [];
  let firestore: ReturnType<typeof adminDb> | null = null;
  try {
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 16_384) return NextResponse.json({ message: "Dữ liệu đăng ký vượt quá giới hạn." }, { status: 413 });
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid JSON object");
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ message: "Dữ liệu đăng ký không hợp lệ." }, { status: 400 });
    }
    const fullName = typeof body.fullName === "string" ? body.fullName.trim().replace(/\s+/g, " ") : "";
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const studentId = typeof body.studentId === "string" ? body.studentId.trim().toUpperCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const emailIdentity = canonicalGmail(email);
    const captchaToken = typeof body.captchaToken === "string" ? body.captchaToken : "";
    if (fullName.length < 2 || fullName.length > 60 || !/^[\p{L}][\p{L}\p{M} .'-]*[\p{L}.]$/u.test(fullName)) return NextResponse.json({ message: "Họ tên không đúng định dạng hoặc độ dài." }, { status: 400 });
    if (!/^[a-z0-9_.]{3,20}$/.test(username)) return NextResponse.json({ message: "Username cần 3–20 ký tự chữ thường, số, dấu chấm hoặc gạch dưới." }, { status: 400 });
    if (email.length > 254 || !/^[^\s@]+@gmail\.com$/.test(email)) return NextResponse.json({ message: "Vui lòng sử dụng địa chỉ Gmail kết thúc bằng @gmail.com." }, { status: 400 });
    if (!/^[A-Z0-9-]{5,20}$/.test(studentId)) return NextResponse.json({ message: "Mã sinh viên không đúng định dạng." }, { status: 400 });
    if (password.length < 10 || password.length > 64 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return NextResponse.json({ message: "Mật khẩu cần 10–64 ký tự, gồm ít nhất chữ và số." }, { status: 400 });
    if (body.notBot !== true) return NextResponse.json({ message: "Bạn cần xác nhận thông tin đăng ký là do bạn cung cấp." }, { status: 400 });
    if (body.agree !== true) return NextResponse.json({ message: "Bạn cần đồng ý với quy định STP." }, { status: 400 });
    if (!captchaToken || !(await verifyTurnstile(captchaToken, request.headers.get("x-forwarded-for")?.split(",")[0] ?? null))) return NextResponse.json({ message: "Xác minh chống bot thất bại. Hãy thử lại." }, { status: 400 });

    const auth = adminAuth();
    const db = adminDb();
    firestore = db;
    const user = await auth.createUser({ email, password, displayName: fullName, emailVerified: false, disabled: false });
    createdUid = user.uid;
    const claims = [
      db.collection("emailClaims").doc(hash(emailIdentity)),
      db.collection("usernameClaims").doc(hash(username)),
      db.collection("studentIdClaims").doc(hash(studentId))
    ];
    claimRefs = claims;
    await db.runTransaction(async tx => {
      const existing = await Promise.all(claims.map(ref => tx.get(ref)));
      const labels = ["Gmail", "Username", "Mã sinh viên"];
      const duplicate = existing.findIndex(snap => snap.exists);
      if (duplicate >= 0) throw new Error(`${labels[duplicate]} đã được sử dụng.`);
      const uid = user.uid;
      claims.forEach(ref => tx.create(ref, { uid, createdAt: FieldValue.serverTimestamp() }));
      tx.create(db.collection("users").doc(uid), {
        fullName, username, studentIdMasked: `${"•".repeat(Math.max(0, studentId.length - 4))}${studentId.slice(-4)}`, role: "member", status: "pending_email", bio: "", createdAt: FieldValue.serverTimestamp(),
        preferences: { theme: "light", locale: "vi" }
      });
      tx.create(db.collection("privateUsers").doc(uid), {
        email, studentId, verificationStatus: "pending", termsVersion: "2026-12-08", termsAcceptedAt: FieldValue.serverTimestamp()
      });
    });
    const customToken = await auth.createCustomToken(user.uid);
    return NextResponse.json({ customToken, message: "Tạo tài khoản thành công." }, { status: 201 });
  } catch (error) {
    if (createdUid) {
      try {
        const db = firestore || adminDb();
        await db.runTransaction(async tx => {
          const refs = [...claimRefs, db.collection("users").doc(createdUid!), db.collection("privateUsers").doc(createdUid!)];
          const snapshots = await Promise.all(refs.map(ref => tx.get(ref)));
          snapshots.forEach((snapshot, index) => {
            if (snapshot.exists && (index >= claimRefs.length || snapshot.get("uid") === createdUid)) tx.delete(refs[index]);
          });
        });
      } catch { /* best-effort Firestore rollback */ }
      try { await adminAuth().deleteUser(createdUid); } catch { /* best-effort Auth rollback */ }
    }
    const message = error instanceof Error ? error.message : "Không thể tạo tài khoản.";
    const code = typeof error === "object" && error && "code" in error ? String((error as { code?: unknown }).code) : "";
    const duplicate = /already exists|đã được sử dụng|email-already-exists|auth\/email-already-exists/i.test(`${message} ${code}`);
    return NextResponse.json({ message: duplicate ? message : "Không thể tạo tài khoản. Hãy kiểm tra cấu hình máy chủ hoặc thử lại." }, { status: duplicate ? 409 : 500 });
  }
}
