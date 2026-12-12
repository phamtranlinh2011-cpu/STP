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
    const rate = await enforceSharedUserRateLimit(db, decoded.uid, "forum-comment", { limit: 10, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn gửi bình luận quá nhanh. Vui lòng thử lại sau ít giây." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 8192) return NextResponse.json({ message: "Dữ liệu quá lớn." }, { status: 413 });
    const body = JSON.parse(raw) as { postId?: unknown; content?: unknown };
    const postId = typeof body.postId === "string" ? body.postId.trim() : "";
    const content = typeof body.content === "string" ? body.content.trim() : "";
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(postId) || content.length < 1 || content.length > 2000) return NextResponse.json({ message: "Bình luận không hợp lệ." }, { status: 400 });

    const [account, authorSnap, privateSnap, adminSnap] = await Promise.all([
      adminAuth().getUser(decoded.uid), db.collection("users").doc(decoded.uid).get(),
      db.collection("privateUsers").doc(decoded.uid).get(), db.collection("admins").doc(decoded.uid).get(),
    ]);
    const isAdmin = (adminSnap.exists && ["admin", "super_admin"].includes(String(adminSnap.get("role"))))
      || isBootstrappedSuperAdminIdentity(decoded.email || account.email, decoded.email_verified === true);
    if (account.disabled || !authorSnap.exists || authorSnap.get("status") !== "active" || (!isAdmin && !isActivePrivateUserData(privateSnap.data()))) return NextResponse.json({ message: "Hồ sơ chưa được xác minh hoặc đã bị khóa." }, { status: 403 });

    const postRef = db.collection("forumPosts").doc(postId);
    const commentRef = db.collection("forumComments").doc();
    const authorName = String(authorSnap.get("fullName") || "Thành viên").slice(0, 60);

    await db.runTransaction(async transaction => {
      const latestPost = await transaction.get(postRef);
      if (!latestPost.exists || latestPost.get("status") !== "published") throw new Error("POST_NOT_AVAILABLE");
      const ownerUid = String(latestPost.get("authorId") || "");
      const ownerRef = ownerUid && ownerUid !== decoded.uid ? db.collection("users").doc(ownerUid) : null;
      const owner = ownerRef ? await transaction.get(ownerRef) : null;
      transaction.create(commentRef, { postId, authorId: decoded.uid, authorName, content, createdAt: FieldValue.serverTimestamp() });
      transaction.update(postRef, { lastCommentAt: FieldValue.serverTimestamp() });
      const prefs = owner?.data()?.preferences as Record<string, unknown> | undefined;
      if (owner?.exists && owner.get("status") === "active" && prefs?.notifyComments !== false && ownerRef) {
        const notificationRef = db.collection("notifications").doc(`comment_${commentRef.id}`);
        transaction.create(notificationRef, {
          uid: ownerUid, title: "Có bình luận mới trên bài viết của bạn",
          body: `${authorName}: ${content.slice(0, 360)}`,
          isRead: false, type: "comment", actorUid: decoded.uid, actorName: authorName,
          targetType: "forumPost", targetId: postId, href: `/forum?post=${postId}`,
          createdAt: FieldValue.serverTimestamp(),
        });
      }
    });
    return NextResponse.json({ id: commentRef.id, postId, authorId: decoded.uid, authorName, content, createdAt: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Không thể gửi bình luận." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
