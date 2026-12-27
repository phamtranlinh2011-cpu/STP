import { NextResponse } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import {
  isActivePrivateUserData,
  isBootstrappedSuperAdminIdentity,
} from "@/lib/firebase/onboarding-helpers.mjs";
import {
  REDEEM_CODE_MAX_LENGTH,
  computeGrantedPremiumExpiresAtMs,
  isRedeemCodeExpired,
  isValidRedeemCode,
  normalizeRedeemCodeInput,
  toMillisOrNull,
} from "@/lib/redeem-code.mjs";
import {
  enforceSharedIpRateLimit,
  enforceSharedUserRateLimit,
  extractClientIpFromHeaders,
  isExtractedRealIp,
  rateLimitHeaders,
} from "@/lib/security/rate-limit";

export const runtime = "nodejs";

class RedeemError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export async function POST(request: Request) {
  if (!hasAdminCredentials) {
    return NextResponse.json(
      {
        code: "SERVICE_UNAVAILABLE",
        message: "Dịch vụ đổi mã trên máy chủ chưa được cấu hình. Vui lòng thử lại sau.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) {
    return NextResponse.json(
      { message: "Vui lòng đăng nhập để nhập mã code." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const auth = adminAuth();
    const decoded = await auth.verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) {
      return NextResponse.json(
        { message: "Vui lòng xác minh email trước khi nhập mã code." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const db = adminDb();
    const clientIp = extractClientIpFromHeaders(request.headers);
    const [ipRate, userRate] = await Promise.all([
      isExtractedRealIp(clientIp)
        ? enforceSharedIpRateLimit(db, clientIp, "redeem-code", {
            limit: 10,
            windowMs: 60_000,
            penaltyThreshold: 5,
            penaltyMs: 15 * 60_000,
          })
        : Promise.resolve(null),
      enforceSharedUserRateLimit(db, decoded.uid, "redeem-code", {
        limit: 5,
        windowMs: 60_000,
        penaltyThreshold: 3,
        penaltyMs: 15 * 60_000,
      }),
    ]);

    const blockedRate = ipRate && !ipRate.allowed ? ipRate : !userRate.allowed ? userRate : null;
    if (blockedRate) {
      return NextResponse.json(
        {
          code: "RATE_LIMITED",
          message: "Bạn đã thử nhập mã quá nhiều lần. Vui lòng chờ ít phút rồi thử lại.",
        },
        { status: 429, headers: { ...rateLimitHeaders(blockedRate), "Cache-Control": "no-store" } },
      );
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 2_048) {
      return NextResponse.json(
        { message: "Dữ liệu gửi lên vượt quá giới hạn cho phép." },
        { status: 413, headers: { "Cache-Control": "no-store" } },
      );
    }

    let body: { code?: unknown };
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid JSON");
      body = parsed as { code?: unknown };
    } catch {
      return NextResponse.json(
        { message: "Yêu cầu gửi lên không hợp lệ." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const code = normalizeRedeemCodeInput(body.code);
    if (!isValidRedeemCode(code)) {
      return NextResponse.json(
        {
          code: "INVALID_FORMAT",
          message: `Vui lòng nhập mã code hợp lệ (1–${REDEEM_CODE_MAX_LENGTH} ký tự: chữ A-Z, số 0-9, '-' hoặc '_').`,
        },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const account = await auth.getUser(decoded.uid);
    if (account.disabled) {
      return NextResponse.json(
        { message: "Tài khoản đã bị vô hiệu hóa." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const [privateSnap, adminSnap] = await Promise.all([
      db.collection("privateUsers").doc(decoded.uid).get(),
      db.collection("admins").doc(decoded.uid).get(),
    ]);
    const isAdmin =
      (adminSnap.exists && ["admin", "super_admin"].includes(String(adminSnap.get("role") || "")))
      || isBootstrappedSuperAdminIdentity(account.email || decoded.email, decoded.email_verified === true);
    if (!isAdmin && !isActivePrivateUserData(privateSnap.data())) {
      return NextResponse.json(
        { message: "Hồ sơ thành viên chưa được kích hoạt hoặc xác minh." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const outcome = await db.runTransaction(async (tx) => {
      const codeRef = db.collection("redeemCodes").doc(code);
      const redemptionRef = codeRef.collection("redemptions").doc(decoded.uid);
      const userRef = db.collection("users").doc(decoded.uid);

      const [codeSnap, redemptionSnap, userSnap] = await Promise.all([
        tx.get(codeRef),
        tx.get(redemptionRef),
        tx.get(userRef),
      ]);

      if (!userSnap.exists) {
        throw new RedeemError("USER_MISSING", 404);
      }
      const userData = userSnap.data()!;
      if (userData.status === "suspended") {
        throw new RedeemError("USER_SUSPENDED", 403);
      }
      if (!isAdmin && userData.status !== "active") {
        throw new RedeemError("USER_INACTIVE", 403);
      }

      if (!codeSnap.exists) {
        throw new RedeemError("CODE_UNAVAILABLE", 400);
      }
      const codeData = codeSnap.data()!;
      if (codeData.active !== true || isRedeemCodeExpired(codeData.expiresAt)) {
        throw new RedeemError("CODE_UNAVAILABLE", 400);
      }

      if (redemptionSnap.exists) {
        throw new RedeemError("ALREADY_REDEEMED", 409);
      }

      const usedSlots = Number(codeData.usedSlots || 0);
      const maxSlots = Number(codeData.maxSlots || 0);
      if (!Number.isFinite(usedSlots) || !Number.isFinite(maxSlots) || usedSlots >= maxSlots) {
        throw new RedeemError("CODE_UNAVAILABLE", 400);
      }

      const currentExpMs = toMillisOrNull(userData.premiumExpiresAt);
      const hasUnlimitedPremium = userData.rank === "premium" && currentExpMs === null;
      if (hasUnlimitedPremium) {
        throw new RedeemError("ALREADY_UNLIMITED", 409);
      }

      const durationSeconds = typeof codeData.durationSeconds === "number" ? codeData.durationSeconds : null;
      const durationKey = typeof codeData.durationKey === "string" ? codeData.durationKey : "unlimited";
      const grantedExpiresAtMs = computeGrantedPremiumExpiresAtMs({
        currentRank: userData.rank,
        currentExpiresAt: userData.premiumExpiresAt,
        durationSeconds,
      });
      const grantedExpiresAtVal = grantedExpiresAtMs === null ? null : Timestamp.fromMillis(grantedExpiresAtMs);

      const memberId = typeof userData.memberId === "string" ? userData.memberId : "";
      const publicRef = /^\d{6}$/.test(memberId) && memberId !== "000000"
        ? db.collection("publicProfiles").doc(memberId)
        : null;
      const publicSnap = publicRef ? await tx.get(publicRef) : null;

      const now = FieldValue.serverTimestamp();
      tx.create(redemptionRef, {
        uid: decoded.uid,
        code,
        durationKey,
        durationSeconds,
        grantedExpiresAt: grantedExpiresAtVal,
        redeemedAt: now,
      });
      tx.update(codeRef, {
        usedSlots: usedSlots + 1,
        updatedAt: now,
      });
      tx.update(userRef, {
        rank: "premium",
        premiumExpiresAt: grantedExpiresAtVal,
        lastRedeemedCode: code,
        updatedAt: now,
      });
      if (publicRef && publicSnap?.exists && publicSnap.get("uid") === decoded.uid) {
        tx.update(publicRef, {
          rank: "premium",
          updatedAt: now,
        });
      }

      return { durationKey, grantedExpiresAtMs };
    });

    return NextResponse.json(
      { ok: true, ...outcome },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof RedeemError) {
      const messages: Record<string, string> = {
        CODE_UNAVAILABLE: "Mã code không hợp lệ, đã hết hạn hoặc đã hết lượt sử dụng.",
        ALREADY_REDEEMED: "Bạn đã nhập mã code này rồi và không thể nhập lại.",
        ALREADY_UNLIMITED: "Tài khoản của bạn đã có Premium không giới hạn.",
        USER_SUSPENDED: "Tài khoản đang bị tạm khóa nên không thể nhập mã.",
        USER_INACTIVE: "Tài khoản chưa được kích hoạt đầy đủ.",
        USER_MISSING: "Không tìm thấy hồ sơ tài khoản. Vui lòng đăng nhập lại.",
      };
      return NextResponse.json(
        { code: error.code, message: messages[error.code] || "Không thể xử lý mã code lúc này." },
        { status: error.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    const errCode = typeof error === "object" && error && "code" in error ? String((error as { code?: unknown }).code || "") : "";
    if (errCode.startsWith("auth/")) {
      return NextResponse.json(
        { message: "Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { message: "Không thể xử lý mã code lúc này. Vui lòng thử lại." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
