import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { isActivePrivateUserData, isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Máy chủ chưa cấu hình Firebase Admin." }, { status: 503 });
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return NextResponse.json({ message: "Vui lòng đăng nhập." }, { status: 401 });
  try {
    const decoded = await adminAuth().verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) return NextResponse.json({ message: "Tài khoản chưa đủ điều kiện." }, { status: 403 });
    const db = adminDb();
    const rate = await enforceSharedUserRateLimit(db, decoded.uid, "social-follow", { limit: 20, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn thao tác theo dõi quá nhanh. Vui lòng thử lại sau ít giây." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 2048) return NextResponse.json({ message: "Dữ liệu quá lớn." }, { status: 413 });
    const body = JSON.parse(raw) as { targetUid?: unknown };
    const targetUid = typeof body.targetUid === "string" ? body.targetUid.trim() : "";
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(targetUid) || targetUid === decoded.uid) return NextResponse.json({ message: "Không thể tự theo dõi chính mình." }, { status: 400 });

    const [account, actorRef, targetRef, privateRef, adminRef] = await Promise.all([
      adminAuth().getUser(decoded.uid),
      db.collection("users").doc(decoded.uid).get(),
      db.collection("users").doc(targetUid).get(),
      db.collection("privateUsers").doc(decoded.uid).get(),
      db.collection("admins").doc(decoded.uid).get(),
    ]);
    const isAdmin =
      (adminRef.exists && ["admin", "super_admin"].includes(String(adminRef.get("role"))))
      || isBootstrappedSuperAdminIdentity(account.email || decoded.email, decoded.email_verified === true);
    if (account.disabled || !actorRef.exists || actorRef.get("status") !== "active" || (!isAdmin && !isActivePrivateUserData(privateRef.data()))) return NextResponse.json({ message: "Hồ sơ chưa được xác minh hoặc đã bị khóa." }, { status: 403 });
    if (!targetRef.exists || targetRef.get("status") !== "active") return NextResponse.json({ message: "Không tìm thấy thành viên." }, { status: 404 });

    const targetMemberId = String(targetRef.get("memberId") || "");
    if (!/^\d{6}$/.test(targetMemberId)) return NextResponse.json({ message: "Hồ sơ thành viên không hợp lệ." }, { status: 404 });
    const [targetPublic, actorBlocksTarget, targetBlocksActor] = await Promise.all([
      db.collection("publicProfiles").doc(targetMemberId).get(),
      db.collection("userBlocks").doc(`${decoded.uid}_${targetUid}`).get(),
      db.collection("userBlocks").doc(`${targetUid}_${decoded.uid}`).get(),
    ]);
    if (actorBlocksTarget.exists) return NextResponse.json({ message: "Bạn đang chặn thành viên này. Hãy bỏ chặn trước khi theo dõi." }, { status: 403 });
    if (!targetPublic.exists || targetPublic.get("profileVisibility") === "private" || targetBlocksActor.exists) return NextResponse.json({ message: "Hồ sơ thành viên không cho phép theo dõi." }, { status: 404 });
    const actorMemberId = String(actorRef.get("memberId") || "");
    const followRef = db.collection("follows").doc(`${decoded.uid}_${targetUid}`);
    const actorBlockRef = db.collection("userBlocks").doc(`${decoded.uid}_${targetUid}`);
    const targetBlockRef = db.collection("userBlocks").doc(`${targetUid}_${decoded.uid}`);
    const notificationRef = db.collection("notifications").doc();
    const result = await db.runTransaction(async transaction => {
      const [existing, actorBlock, targetBlock, latestActor, latestTarget] = await Promise.all([
        transaction.get(followRef), transaction.get(actorBlockRef), transaction.get(targetBlockRef),
        transaction.get(db.collection("users").doc(decoded.uid)), transaction.get(db.collection("users").doc(targetUid)),
      ]);
      if (actorBlock.exists || targetBlock.exists) throw new Error("FOLLOW_BLOCKED");
      if (!latestActor.exists || latestActor.get("status") !== "active" || !latestTarget.exists || latestTarget.get("status") !== "active") throw new Error("FOLLOW_ACCOUNT_INACTIVE");
      if (existing.exists) {
        transaction.delete(followRef);
        return { following: false };
      }
      transaction.create(followRef, { followerUid: decoded.uid, followingUid: targetUid, createdAt: FieldValue.serverTimestamp() });
      const prefs = latestTarget.get("preferences") as Record<string, unknown> | undefined;
      const actorName = String(latestActor.get("fullName") || "Thành viên").slice(0, 60);
      if (prefs?.notifyFollows !== false) {
        transaction.create(notificationRef, {
          uid: targetUid, title: "Có người mới theo dõi bạn",
          body: `${actorName} đã bắt đầu theo dõi bạn.`,
          isRead: false, type: "follow", actorUid: decoded.uid,
          actorName,
          targetType: "profile",
          ...(/^\d{6}$/.test(actorMemberId) ? { targetId: actorMemberId } : {}),
          href: /^\d{6}$/.test(actorMemberId) ? `/profile/${actorMemberId}` : "/notifications",
          createdAt: FieldValue.serverTimestamp(),
        });
      }
      return { following: true };
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Không thể cập nhật theo dõi." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
