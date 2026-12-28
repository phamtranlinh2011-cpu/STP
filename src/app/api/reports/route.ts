import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import {
  isActivePrivateUserData,
  isBootstrappedSuperAdminIdentity,
} from "@/lib/firebase/onboarding-helpers.mjs";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

const VALID_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const ALLOWED_TARGET_TYPES = new Set([
  "forumPost",
  "forumComment",
  "news",
  "opportunity",
  "tool",
  "material",
  "profile",
]);

function buildReportDocId(reporterUid: string, targetType: string, targetId: string) {
  const digest = createHash("sha256")
    .update(`stp-report:${reporterUid}:${targetType}:${targetId}`)
    .digest("hex")
    .slice(0, 40);
  return `rep_${digest}`;
}

export async function POST(request: Request) {
  if (!hasAdminCredentials) {
    return NextResponse.json(
      { message: "Máy chủ chưa cấu hình Firebase Admin." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) {
    return NextResponse.json(
      { message: "Vui lòng đăng nhập để gửi báo cáo." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const auth = adminAuth();
    const decoded = await auth.verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) {
      return NextResponse.json(
        { message: "Tài khoản chưa đủ điều kiện gửi báo cáo." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const db = adminDb();
    const rate = await enforceSharedUserRateLimit(db, decoded.uid, "report-create", {
      limit: 5,
      windowMs: 5 * 60_000,
      penaltyThreshold: 3,
      penaltyMs: 10 * 60_000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn đã gửi báo cáo quá nhanh. Vui lòng thử lại sau ít phút." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 8192) {
      return NextResponse.json(
        { message: "Dữ liệu báo cáo quá lớn." },
        { status: 413, headers: { "Cache-Control": "no-store" } },
      );
    }
    const body = JSON.parse(rawBody) as {
      targetId?: unknown;
      targetType?: unknown;
      reason?: unknown;
    };
    const targetId = typeof body.targetId === "string" ? body.targetId.trim() : "";
    const targetType = typeof body.targetType === "string" ? body.targetType.trim() : "";
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 1000) : "";

    if (!VALID_ID_RE.test(targetId) || !ALLOWED_TARGET_TYPES.has(targetType) || reason.length < 5) {
      return NextResponse.json(
        { message: "Thông tin báo cáo không hợp lệ (lý do tối thiểu 5 ký tự)." },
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

    const [actorSnap, privateSnap, adminSnap] = await Promise.all([
      db.collection("users").doc(decoded.uid).get(),
      db.collection("privateUsers").doc(decoded.uid).get(),
      db.collection("admins").doc(decoded.uid).get(),
    ]);
    const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(
      decoded.email || account.email,
      decoded.email_verified === true,
    );
    const isAdmin =
      (adminSnap.exists && ["admin", "super_admin"].includes(String(adminSnap.get("role") || "")))
      || isBootstrappedSuper;
    const actorAllowed = isBootstrappedSuper
      ? (!actorSnap.exists || actorSnap.get("status") !== "suspended")
      : (actorSnap.exists && actorSnap.get("status") === "active" && (isAdmin || isActivePrivateUserData(privateSnap.data())));

    if (!actorAllowed) {
      return NextResponse.json(
        { message: "Hồ sơ thành viên chưa được xác minh hoặc đã bị khóa." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const actorMemberId = String(actorSnap.get("memberId") || "");
    if (targetId === decoded.uid || (targetType === "profile" && actorMemberId && targetId === actorMemberId)) {
      return NextResponse.json(
        { message: "Bạn không thể tự báo cáo nội dung hoặc hồ sơ của chính mình." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (targetType === "forumPost" || targetType === "forumComment" || targetType === "material") {
      const targetCollection =
        targetType === "forumPost" ? "forumPosts" : targetType === "forumComment" ? "forumComments" : "materials";
      const targetSnap = await db.collection(targetCollection).doc(targetId).get();
      if (!targetSnap.exists) {
        return NextResponse.json(
          { message: "Nội dung cần báo cáo không tồn tại hoặc đã bị xóa." },
          { status: 404, headers: { "Cache-Control": "no-store" } },
        );
      }
      if (String(targetSnap.get("authorId") || "") === decoded.uid) {
        return NextResponse.json(
          { message: "Bạn không thể tự báo cáo nội dung của chính mình." },
          { status: 400, headers: { "Cache-Control": "no-store" } },
        );
      }
    }

    const reportRef = db.collection("reports").doc(buildReportDocId(decoded.uid, targetType, targetId));
    await db.runTransaction(async (tx) => {
      const existing = await tx.get(reportRef);
      if (existing.exists && ["open", "reviewing"].includes(String(existing.get("status") || ""))) {
        throw new Error("REPORT_ALREADY_OPEN");
      }
      tx.set(reportRef, {
        reporterId: decoded.uid,
        targetId,
        targetType,
        reason,
        status: "open",
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json(
      { ok: true, id: reportRef.id },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    if (err instanceof Error && err.message === "REPORT_ALREADY_OPEN") {
      return NextResponse.json(
        { message: "Bạn đã gửi báo cáo cho mục này và đang chờ quản trị viên xem xét.", code: "REPORT_ALREADY_OPEN" },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { message: "Không thể gửi báo cáo lúc này." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
}
