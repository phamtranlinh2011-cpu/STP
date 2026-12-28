import { createHash, createHmac } from "node:crypto";
import { NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { extractClientIpFromHeaders, isExtractedRealIp } from "@/lib/security/rate-limit";
import {
  TurnstileConfigReadError,
  resolveTurnstileConfig,
  verifyTurnstileToken,
} from "@/lib/security/turnstile";
import appletConfig from "../../../../../firebase-applet-config.json";

export const runtime = "nodejs";

function hashIdentifier(value: string) {
  const secret = process.env.IDENTIFIER_HASH_SECRET;
  if (!secret || secret.length < 32) throw new Error("IDENTIFIER_HASH_SECRET must contain at least 32 characters.");
  return createHmac("sha256", secret).update(value).digest("hex");
}

async function registerAttempt(db: ReturnType<typeof adminDb>, ip: string, username: string) {
  const pairRef = db.collection("authLoginAttempts").doc(hashIdentifier(`pair:${ip}:${username}`));
  const ipRef = db.collection("authLoginAttempts").doc(hashIdentifier(`ip:${ip}`));
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const expiry = Timestamp.fromMillis(now + 24 * 60 * 60 * 1000);

  return db.runTransaction(async transaction => {
    const snapshots = await Promise.all([transaction.get(pairRef), transaction.get(ipRef)]);
    // Limit by (IP + username) pair so an attacker on another network cannot lock out a victim's username,
    // paired with a per-IP cap to curb credential stuffing across multiple usernames.
    const limits = [8, 25];
    const refs = [pairRef, ipRef];
    let retryAfterSeconds = 0;

    snapshots.forEach((snapshot, index) => {
      const state = snapshot.data();
      const windowStartedAt = typeof state?.windowStartedAt === "number" ? state.windowStartedAt : now;
      const sameWindow = now >= windowStartedAt && now - windowStartedAt < windowMs;
      const attempts = sameWindow && typeof state?.attempts === "number" ? state.attempts : 0;
      const blockedUntil = sameWindow && typeof state?.blockedUntil === "number" ? state.blockedUntil : 0;
      if (blockedUntil > now || attempts >= limits[index]) {
        const until = blockedUntil > now ? blockedUntil : windowStartedAt + windowMs;
        retryAfterSeconds = Math.max(retryAfterSeconds, Math.ceil((until - now) / 1000));
      }
    });

    if (retryAfterSeconds > 0) return { allowed: false, retryAfterSeconds };

    snapshots.forEach((snapshot, index) => {
      const state = snapshot.data();
      const previousStart = typeof state?.windowStartedAt === "number" ? state.windowStartedAt : now;
      const sameWindow = now >= previousStart && now - previousStart < windowMs;
      const windowStartedAt = sameWindow ? previousStart : now;
      const attempts = (sameWindow && typeof state?.attempts === "number" ? state.attempts : 0) + 1;
      transaction.set(refs[index], {
        windowStartedAt,
        attempts,
        blockedUntil: attempts >= limits[index] ? windowStartedAt + windowMs : 0,
        expiresAt: expiry,
      });
    });
    return { allowed: true, retryAfterSeconds: 0 };
  });
}

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 8192) {
      return NextResponse.json({ message: "Thông tin đăng nhập không hợp lệ." }, { status: 413 });
    }

    let body: { username?: unknown; password?: unknown; turnstileToken?: unknown };
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid JSON");
      body = parsed as { username?: unknown; password?: unknown; turnstileToken?: unknown };
    } catch {
      return NextResponse.json({ message: "Thông tin đăng nhập không hợp lệ." }, { status: 400 });
    }

    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const turnstileToken = typeof body.turnstileToken === "string" ? body.turnstileToken.trim() : "";
    if (!/^[a-z0-9_.]{3,20}$/.test(username) || password.length < 1 || password.length > 128) {
      return NextResponse.json({ message: "Username hoặc mật khẩu không chính xác." }, { status: 401 });
    }

    const hashSecret = process.env.IDENTIFIER_HASH_SECRET;
    if (!hasAdminCredentials || !hashSecret || hashSecret.length < 32) {
      return NextResponse.json(
        { message: "Hiện tại chỉ hỗ trợ đăng nhập bằng Gmail hoặc Google." },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }

    const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || appletConfig.apiKey;
    if (!apiKey) return NextResponse.json({ message: "Dịch vụ đăng nhập chưa được cấu hình." }, { status: 503 });

    const ip = extractClientIpFromHeaders(request.headers);
    const db = adminDb();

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

    const rate = await registerAttempt(db, ip, username);
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds), "Cache-Control": "no-store" } }
      );
    }

    if (turnstileConfig.enabled) {
      if (!turnstileConfig.secretKey) {
        return NextResponse.json(
          { message: "Máy chủ chưa cấu hình xác minh Cloudflare Turnstile." },
          { status: 503, headers: { "Cache-Control": "no-store" } },
        );
      }
      const turnstileCheck = await verifyTurnstileToken({
        token: turnstileToken,
        remoteIp: isExtractedRealIp(ip) ? ip : undefined,
        expectedAction: "login",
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

    let claim = await db.collection("usernameClaims").doc(hashIdentifier(username)).get();
    if (claim.exists && claim.get("status") === "cooldown") {
      return NextResponse.json({ message: "Username hoặc mật khẩu không chính xác." }, { status: 401 });
    }
    if (!claim.exists) {
      const clientClaimHash = createHash("sha256").update(username).digest("hex");
      claim = await db.collection("clientUsernameClaims").doc(clientClaimHash).get();
    }
    if (!claim.exists || typeof claim.get("uid") !== "string") {
      return NextResponse.json({ message: "Username hoặc mật khẩu không chính xác." }, { status: 401 });
    }

    const uid = claim.get("uid") as string;
    const user = await adminAuth().getUser(uid);
    const memberProfile = await db.collection("users").doc(uid).get();
    const memberStatus = memberProfile.get("status");
    if (!memberProfile.exists || !["pending_email", "active"].includes(String(memberStatus))) {
      return NextResponse.json({ message: "Username hoặc mật khẩu không chính xác." }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    if (!user.email || user.disabled) {
      return NextResponse.json({ message: "Username hoặc mật khẩu không chính xác." }, { status: 401 });
    }

    const verification = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: user.email, password, returnSecureToken: true }),
      cache: "no-store",
      signal: AbortSignal.timeout(7000)
    });
    if (!verification.ok) {
      return NextResponse.json({ message: "Username hoặc mật khẩu không chính xác." }, { status: 401 });
    }

    const result = await verification.json() as { localId?: string };
    if (result.localId !== uid) {
      return NextResponse.json({ message: "Username hoặc mật khẩu không chính xác." }, { status: 401 });
    }

    const customToken = await adminAuth().createCustomToken(uid);
    await db.collection("authLoginAttempts").doc(hashIdentifier(`pair:${ip}:${username}`)).delete().catch(() => undefined);
    return NextResponse.json({ customToken }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Dịch vụ đăng nhập tạm thời không khả dụng." }, { status: 503 });
  }
}
