import { createHash, createHmac } from "node:crypto";
import { NextResponse } from "next/server";
import { FieldValue, type DocumentReference } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { DEFAULT_USER_PREFERENCES, TERMS_VERSION, maskStudentId } from "@/lib/firebase/onboarding-helpers.mjs";
import {
  reserveNextMemberIdInTransaction,
  writeMemberCounterInTransaction,
} from "@/lib/firebase/server-member-counter";
import { extractClientIpFromHeaders, isExtractedRealIp } from "@/lib/security/rate-limit";
import {
  TurnstileConfigReadError,
  resolveTurnstileConfig,
  verifyTurnstileToken,
} from "@/lib/security/turnstile";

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
    const turnstileToken = typeof body.turnstileToken === "string" ? body.turnstileToken.trim() : "";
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

    let turnstileConfig: Awaited<ReturnType<typeof resolveTurnstileConfig>>;
    try {
      turnstileConfig = await resolveTurnstileConfig(db);
    } catch (configError) {
      if (configError instanceof TurnstileConfigReadError) {
        return NextResponse.json(
          { message: "Không thể xác minh cấu hình chống bot lúc này. Vui lòng thử lại sau." },
          { status: 503, headers: { "Cache-Control": "no-store" } },
        );
      }
      throw configError;
    }
    const requireTurnstile = turnstileConfig.enabled;
    if (requireTurnstile && !turnstileConfig.secretKey) {
      return NextResponse.json(
        { message: "Máy chủ chưa cấu hình xác minh Cloudflare Turnstile. Vui lòng liên hệ quản trị viên." },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }

    const forwardedIp = extractClientIpFromHeaders(request.headers);
    const registrationLimitRef = db.collection("authRegistrationAttempts").doc(hash(`registration:${forwardedIp}`));
    const nowMs = Date.now();
    const isLimited = await db.runTransaction(async (tx) => {
      const attemptSnap = await tx.get(registrationLimitRef);
      const startedAt = Number(attemptSnap.data()?.windowStartedAt || 0);
      const count = startedAt > 0 && nowMs - startedAt < 15 * 60 * 1000 ? Number(attemptSnap.data()?.count || 0) : 0;
      if (count >= 10) return true;
      tx.set(registrationLimitRef, { windowStartedAt: count ? startedAt : nowMs, count: count + 1, updatedAt: FieldValue.serverTimestamp(), expiresAt: new Date(nowMs + 24 * 60 * 60 * 1000) });
      return false;
    });
    if (isLimited) return NextResponse.json({ message: "Bạn đã đăng ký quá nhiều lần. Vui lòng thử lại sau 15 phút." }, { status: 429, headers: { "Retry-After": "900", "Cache-Control": "no-store" } });

    if (requireTurnstile) {
      const turnstileCheck = await verifyTurnstileToken({
        token: turnstileToken,
        remoteIp: isExtractedRealIp(forwardedIp) ? forwardedIp : undefined,
        expectedAction: "register",
        secretKey: turnstileConfig.secretKey,
        allowedHostnames: turnstileConfig.allowedHostnames,
      });
      if (!turnstileCheck.ok) {
        return NextResponse.json(
          { message: turnstileCheck.message, code: `TURNSTILE_${turnstileCheck.reason.toUpperCase()}` },
          { status: turnstileCheck.status, headers: { "Cache-Control": "no-store" } },
        );
      }
    }

    const user = await auth.createUser({ email, password, displayName: fullName, emailVerified: false, disabled: false });
    createdUid = user.uid;
    const claims = [
      db.collection("emailClaims").doc(hash(emailIdentity)),
      db.collection("usernameClaims").doc(hash(username)),
      db.collection("studentIdClaims").doc(hash(studentId)),
    ];
    claimRefs = claims;
    const clientClaimRefs = [
      db.collection("clientUsernameClaims").doc(createHash("sha256").update(username.toLowerCase()).digest("hex")),
      db.collection("clientStudentIdClaims").doc(createHash("sha256").update(studentId.toUpperCase()).digest("hex")),
    ];
    await db.runTransaction(async tx => {
      const [claimSnaps, clientClaimSnaps] = await Promise.all([
        Promise.all(claims.map(ref => tx.get(ref))),
        Promise.all(clientClaimRefs.map(ref => tx.get(ref))),
      ]);
      const labels = ["Gmail", "Username", "Mã sinh viên"];
      const nowMs = Date.now();
      const duplicate = claimSnaps.findIndex((snap, index) => {
        if (!snap.exists) return false;
        if (index === 1 && snap.get("status") === "cooldown") {
          const reservedUntil = Number(snap.get("reservedUntil") || 0);
          if (Number.isFinite(reservedUntil) && reservedUntil > 0 && reservedUntil <= nowMs) {
            return false;
          }
        }
        return true;
      });
      if (duplicate >= 0) throw new Error(`${labels[duplicate]} đã được sử dụng.`);
      if (clientClaimSnaps[0].exists) throw new Error("Username đã được sử dụng.");
      if (clientClaimSnaps[1].exists) throw new Error("Mã sinh viên đã được sử dụng.");
      const allocated = await reserveNextMemberIdInTransaction(db, tx, user.uid);
      const memberId = allocated.memberId;
      createdMemberId = memberId;
      const uid = user.uid;
      claims.forEach((ref, index) => {
        const snap = claimSnaps[index];
        if (index === 1 && snap.exists) {
          tx.set(ref, { uid, status: "active", reservedUntil: FieldValue.delete(), releasedAt: FieldValue.delete(), createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
        } else {
          tx.create(ref, { uid, ...(index === 1 ? { status: "active" } : {}), createdAt: FieldValue.serverTimestamp() });
        }
      });
      writeMemberCounterInTransaction(db, tx, allocated.counterNumber, memberId);
      tx.set(db.collection("publicProfiles").doc(memberId), {
        memberId,
        uid,
        fullName,
        username,
        bio: "",
        role: "member",
        rank: "free",
        emailVerified: false,
        studentVerified: false,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
      tx.create(db.collection("users").doc(uid), {
        memberId,
        fullName,
        username,
        studentIdMasked: maskStudentId(studentId),
        role: "member",
        rank: "free",
        status: "pending_email",
        bio: "",
        studentVerified: false,
        receivedLikesCount: 0,
        profileVisibility: "members",
        createdAt: FieldValue.serverTimestamp(),
        preferences: DEFAULT_USER_PREFERENCES,
      });
      tx.create(db.collection("privateUsers").doc(uid), {
        email, studentId, verificationStatus: "pending", termsVersion: TERMS_VERSION, termsAcceptedAt: FieldValue.serverTimestamp()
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
