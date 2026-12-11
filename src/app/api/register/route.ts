import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";
import { FieldValue, type DocumentReference } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { hashClientStudentIdClaim, hashClientUsernameClaim } from "@/lib/firebase/onboarding-helpers.mjs";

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

export async function POST(request: Request) {
  let createdUid: string | null = null;
  let createdMemberId: string | null = null;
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
    if (fullName.length < 2 || fullName.length > 60 || !/^[\p{L}][\p{L}\p{M} .'-]*[\p{L}.]$/u.test(fullName)) return NextResponse.json({ message: "Họ tên không đúng định dạng hoặc độ dài." }, { status: 400 });
    if (!/^[a-z0-9_.]{3,20}$/.test(username)) return NextResponse.json({ message: "Username cần 3–20 ký tự chữ thường, số, dấu chấm hoặc gạch dưới." }, { status: 400 });
    if (email.length > 254 || !/^[^\s@]+@gmail\.com$/.test(email)) return NextResponse.json({ message: "Vui lòng sử dụng địa chỉ Gmail kết thúc bằng @gmail.com." }, { status: 400 });
    if (!/^[A-Z0-9-]{5,20}$/.test(studentId)) return NextResponse.json({ message: "Mã sinh viên không đúng định dạng." }, { status: 400 });
    if (password.length < 10 || password.length > 64 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return NextResponse.json({ message: "Mật khẩu cần 10–64 ký tự, gồm ít nhất chữ và số." }, { status: 400 });
    if (body.agree !== true) return NextResponse.json({ message: "Bạn cần đồng ý với quy định STP." }, { status: 400 });

    const hashSecret = process.env.IDENTIFIER_HASH_SECRET;
    if (!hasAdminCredentials || !hashSecret || hashSecret.length < 32) {
      return NextResponse.json(
        { message: "Máy chủ chưa cấu hình đăng ký an toàn. Vui lòng liên hệ quản trị viên." },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }

    const auth = adminAuth();
    const db = adminDb();
    firestore = db;
    const forwardedIp = request.headers.get("x-vercel-forwarded-for") || request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const registrationLimitRef = db.collection("authRegistrationAttempts").doc(hash(`registration:${forwardedIp}`));
    const nowMs = Date.now();
    const isLimited = await db.runTransaction(async (tx) => {
      const attemptSnap = await tx.get(registrationLimitRef);
      const startedAt = Number(attemptSnap.data()?.windowStartedAt || 0);
      const count = startedAt > 0 && nowMs - startedAt < 15 * 60 * 1000 ? Number(attemptSnap.data()?.count || 0) : 0;
      if (count >= 5) return true;
      tx.set(registrationLimitRef, { windowStartedAt: count ? startedAt : nowMs, count: count + 1, updatedAt: FieldValue.serverTimestamp(), expiresAt: new Date(nowMs + 24 * 60 * 60 * 1000) });
      return false;
    });
    if (isLimited) return NextResponse.json({ message: "Bạn đã đăng ký quá nhiều lần. Vui lòng thử lại sau 15 phút." }, { status: 429, headers: { "Retry-After": "900", "Cache-Control": "no-store" } });
    const user = await auth.createUser({ email, password, displayName: fullName, emailVerified: false, disabled: false });
    createdUid = user.uid;
    const [clientUsernameHash, clientStudentIdHash] = await Promise.all([
      hashClientUsernameClaim(username),
      hashClientStudentIdClaim(studentId),
    ]);
    const claims = [
      db.collection("emailClaims").doc(hash(emailIdentity)),
      db.collection("usernameClaims").doc(hash(username)),
      db.collection("studentIdClaims").doc(hash(studentId)),
      db.collection("clientUsernameClaims").doc(clientUsernameHash),
      db.collection("clientStudentIdClaims").doc(clientStudentIdHash),
    ];
    claimRefs = claims;
    await db.runTransaction(async tx => {
      const counterRef = db.collection("counters").doc("memberId");
      const existing = await Promise.all([...claims.map(ref => tx.get(ref)), tx.get(counterRef)]);
      const claimSnaps = existing.slice(0, claims.length);
      const counterSnap = existing[claims.length];
      const labels = ["Gmail", "Username", "Mã sinh viên", "Username", "Mã sinh viên"];
      const duplicate = claimSnaps.findIndex(snap => snap.exists);
      if (duplicate >= 0) throw new Error(`${labels[duplicate]} đã được sử dụng.`);
      const nextNum = counterSnap.exists ? Number(counterSnap.data()?.current || 0) + 1 : 1;
      if (!Number.isInteger(nextNum) || nextNum < 1 || nextNum > 999999) {
        throw new Error("Đã đạt giới hạn mã thành viên.");
      }
      const memberId = String(nextNum).padStart(6, "0");
      createdMemberId = memberId;
      const uid = user.uid;
      claims.forEach(ref => tx.create(ref, { uid, createdAt: FieldValue.serverTimestamp() }));
      tx.set(counterRef, { current: nextNum, lastMemberId: memberId, updatedAt: FieldValue.serverTimestamp() });
      tx.create(db.collection("publicProfiles").doc(memberId), {
        memberId,
        uid,
        fullName,
        username,
        bio: "",
        role: "member",
        emailVerified: false,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
      tx.create(db.collection("users").doc(uid), {
        memberId,
        fullName, username, studentIdMasked: `${"•".repeat(Math.max(0, studentId.length - 4))}${studentId.slice(-4)}`, role: "member", status: "pending_email", bio: "", createdAt: FieldValue.serverTimestamp(),
        preferences: { theme: "light", locale: "vi", emailNotifications: true, drlReminders: true, reducedMotion: false, compactMode: false }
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
          const refs = [...claimRefs, db.collection("users").doc(createdUid!), db.collection("privateUsers").doc(createdUid!), ...(createdMemberId ? [db.collection("publicProfiles").doc(createdMemberId)] : [])];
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
