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
    const rate = await enforceSharedUserRateLimit(db, decoded.uid, "forum-reaction", { limit: 30, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít giây." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }
    const account = await adminAuth().getUser(decoded.uid);
    if (account.disabled) return NextResponse.json({ message: "Tài khoản đã bị vô hiệu hóa." }, { status: 403 });
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 2048) return NextResponse.json({ message: "Dữ liệu gửi lên quá lớn." }, { status: 413 });
    const body = JSON.parse(rawBody) as { postId?: unknown };
    const postId = typeof body.postId === "string" ? body.postId.trim() : "";
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(postId)) return NextResponse.json({ message: "Bài viết không hợp lệ." }, { status: 400 });

    const [actor, privateProfile, adminProfile] = await Promise.all([
      db.collection("users").doc(decoded.uid).get(), db.collection("privateUsers").doc(decoded.uid).get(), db.collection("admins").doc(decoded.uid).get(),
    ]);
    const isAdmin = (adminProfile.exists && ["admin", "super_admin"].includes(String(adminProfile.get("role"))))
      || isBootstrappedSuperAdminIdentity(decoded.email || account.email, decoded.email_verified === true);
    if (!actor.exists || actor.get("status") !== "active" || (!isAdmin && !isActivePrivateUserData(privateProfile.data()))) return NextResponse.json({ message: "Hồ sơ thành viên chưa được xác minh hoặc đã bị khóa." }, { status: 403 });

    const postRef = db.collection("forumPosts").doc(postId);
    const reactionRef = db.collection("forumReactions").doc(`${postId}_${decoded.uid}`);
    const notificationRef = db.collection("notifications").doc();
    const result = await db.runTransaction(async transaction => {
      const [post, reaction] = await Promise.all([transaction.get(postRef), transaction.get(reactionRef)]);
      if (!post.exists || post.get("status") !== "published") throw new Error("POST_NOT_AVAILABLE");
      const liked = !reaction.exists;
      const previousCount = Math.max(0, Number(post.get("reactionCount") || 0));
      const count = Math.max(0, previousCount + (liked ? 1 : -1));
      const ownerUid = String(post.get("authorId") || "");
      let owner = null;
      let isBlocked = false;
      const ownerRef = ownerUid && ownerUid !== decoded.uid ? db.collection("users").doc(ownerUid) : null;
      if (ownerRef) {
        const [ownerSnap, blockOut, blockIn] = await Promise.all([
          transaction.get(ownerRef),
          transaction.get(db.collection("userBlocks").doc(`${decoded.uid}_${ownerUid}`)),
          transaction.get(db.collection("userBlocks").doc(`${ownerUid}_${decoded.uid}`)),
        ]);
        owner = ownerSnap;
        isBlocked = blockOut.exists || blockIn.exists;
      }
      if (liked) transaction.create(reactionRef, { postId, uid: decoded.uid, createdAt: FieldValue.serverTimestamp() });
      else transaction.delete(reactionRef);
      transaction.update(postRef, { reactionCount: count });
      if (ownerRef && owner?.exists) {
        const previousLikes = Math.max(0, Number(owner.get("receivedLikesCount") || 0));
        transaction.update(ownerRef, { receivedLikesCount: Math.max(0, previousLikes + (liked ? 1 : -1)), updatedAt: FieldValue.serverTimestamp() });
      }
      if (liked && !isBlocked && owner?.exists && owner.get("status") === "active") {
        const prefs = owner.get("preferences") as Record<string, unknown> | undefined;
        if (prefs?.notifyLikes !== false) {
          transaction.set(notificationRef, {
            uid: ownerUid, title: "Có người thích bài viết của bạn",
            body: `${String(actor.get("fullName") || "Một thành viên").slice(0, 60)} đã thích bài viết của bạn.`,
            isRead: false, type: "like", actorUid: decoded.uid,
            actorName: String(actor.get("fullName") || "Thành viên").slice(0, 60),
            targetType: "forumPost", targetId: postId, href: `/forum?post=${postId}`,
            createdAt: FieldValue.serverTimestamp(),
          });
        }
      }
      return { liked, count };
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "POST_NOT_AVAILABLE") return NextResponse.json({ message: "Bài viết không còn khả dụng." }, { status: 404 });
    return NextResponse.json({ message: "Không thể cập nhật lượt thích." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
