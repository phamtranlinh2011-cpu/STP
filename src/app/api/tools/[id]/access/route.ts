import { NextResponse } from "next/server";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import {
  isActivePrivateUserData,
  isBootstrappedSuperAdminIdentity,
  isPremiumToolPricing,
} from "@/lib/firebase/onboarding-helpers.mjs";
import { resolveEffectiveUserRank } from "@/lib/redeem-code.mjs";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";
import { safeExternalUrl } from "@/lib/utils";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!hasAdminCredentials) {
    return NextResponse.json(
      { message: "Dịch vụ xác thực công cụ Premium chưa được cấu hình." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) {
    return NextResponse.json(
      { message: "Vui lòng đăng nhập để mở công cụ." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { id } = await context.params;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
    return NextResponse.json(
      { message: "Mã công cụ không hợp lệ." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const auth = adminAuth();
    const decoded = await auth.verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) {
      return NextResponse.json(
        { message: "Tài khoản chưa đủ điều kiện truy cập." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }
    const account = await auth.getUser(decoded.uid);
    if (account.disabled) {
      return NextResponse.json(
        { message: "Tài khoản đã bị vô hiệu hóa." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const db = adminDb();
    const rate = await enforceSharedUserRateLimit(db, decoded.uid, "tool-access", {
      limit: 30,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn mở công cụ quá nhanh. Vui lòng thử lại sau ít giây." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }

    const [viewerSnap, privateSnap, adminSnap, toolSnap, secretSnap, protectedSnap] = await Promise.all([
      db.collection("users").doc(decoded.uid).get(),
      db.collection("privateUsers").doc(decoded.uid).get(),
      db.collection("admins").doc(decoded.uid).get(),
      db.collection("tools").doc(id).get(),
      db.collection("toolSecrets").doc(id).get(),
      db.collection("premiumToolLinks").doc(id).get(),
    ]);

    const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(
      decoded.email || account.email,
      decoded.email_verified === true,
    );
    const hasAdminDoc = adminSnap.exists && ["admin", "super_admin"].includes(String(adminSnap.get("role") || ""));
    const isAdmin = isBootstrappedSuper
      ? !viewerSnap.exists || viewerSnap.get("status") !== "suspended"
      : hasAdminDoc && viewerSnap.exists && viewerSnap.get("status") === "active";
    const isActiveMember =
      viewerSnap.exists &&
      viewerSnap.get("status") === "active" &&
      isActivePrivateUserData(privateSnap.data());

    if (!isAdmin && !isActiveMember) {
      return NextResponse.json(
        { message: "Tài khoản chưa được kích hoạt hoặc xác minh." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (!toolSnap.exists || (!isAdmin && toolSnap.get("status") !== "published")) {
      return NextResponse.json(
        { message: "Không tìm thấy công cụ này." },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }

    const pricing = typeof toolSnap.get("pricing") === "string" ? String(toolSnap.get("pricing")) : "";
    const isPremium = isPremiumToolPricing(pricing);
    const rank = resolveEffectiveUserRank(viewerSnap.get("rank"), viewerSnap.get("premiumExpiresAt"));

    if (isPremium && rank !== "premium" && !isAdmin) {
      return NextResponse.json(
        { message: "Tài khoản Free không có quyền truy cập liên kết Tool Premium.", code: "PREMIUM_REQUIRED" },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const secretUrl = typeof secretSnap.get("sourceUrl") === "string" ? String(secretSnap.get("sourceUrl")) : "";
    const protectedUrl = typeof protectedSnap.get("sourceUrl") === "string" ? String(protectedSnap.get("sourceUrl")) : "";
    const publicUrl = typeof toolSnap.get("sourceUrl") === "string" ? String(toolSnap.get("sourceUrl")) : "";
    const resolvedUrl = safeExternalUrl(secretUrl || protectedUrl || publicUrl);

    if (!resolvedUrl) {
      return NextResponse.json(
        { message: "Công cụ này chưa có liên kết chính thức hợp lệ." },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json(
      { url: resolvedUrl },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { message: "Không thể xác thực quyền truy cập công cụ." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
}
