import { NextResponse } from "next/server";
import { FieldPath, FieldValue, type Firestore } from "firebase-admin/firestore";
import { adminAuth, adminDb, adminStorageBucket, hasAdminCredentials } from "@/lib/firebase/admin";
import { isActivePrivateUserData, isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

const STORAGE_PATH_PATTERN = /^forum-images\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9._-]{1,160}$/;

async function deleteMatchingBySingleField(
  db: Firestore,
  collectionName: string,
  field: string,
  value: string,
  predicate?: (data: Record<string, unknown>) => boolean,
): Promise<string[]> {
  const deletedIds: string[] = [];
  let cursor: string | null = null;
  while (true) {
    let q = db
      .collection(collectionName)
      .where(field, "==", value)
      .orderBy(FieldPath.documentId())
      .limit(200);
    if (cursor) {
      q = q.startAfter(cursor);
    }
    const snap = await q.get();
    if (snap.empty) break;
    cursor = snap.docs[snap.docs.length - 1].id;
    const targets = predicate ? snap.docs.filter((docSnap) => predicate(docSnap.data())) : snap.docs;
    if (targets.length > 0) {
      const batch = db.batch();
      for (const docSnap of targets) {
        batch.delete(docSnap.ref);
        deletedIds.push(docSnap.id);
      }
      await batch.commit();
    }
    if (snap.size < 200) break;
  }
  return deletedIds;
}

export async function DELETE(request: Request) {
  if (!hasAdminCredentials) {
    return NextResponse.json({ message: "Máy chủ chưa cấu hình Firebase Admin." }, { status: 503 });
  }
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) {
    return NextResponse.json({ message: "Vui lòng đăng nhập." }, { status: 401 });
  }

  try {
    const auth = adminAuth();
    const decoded = await auth.verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) {
      return NextResponse.json({ message: "Tài khoản chưa đủ điều kiện." }, { status: 403 });
    }

    const db = adminDb();
    const rate = await enforceSharedUserRateLimit(db, decoded.uid, "forum-post-delete", { limit: 20, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít giây." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 2048) {
      return NextResponse.json({ message: "Dữ liệu gửi lên quá lớn." }, { status: 413 });
    }
    const body = JSON.parse(rawBody) as { postId?: unknown };
    const postId = typeof body.postId === "string" ? body.postId.trim() : "";
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(postId)) {
      return NextResponse.json({ message: "Mã bài viết không hợp lệ." }, { status: 400 });
    }

    const account = await auth.getUser(decoded.uid);
    if (account.disabled) {
      return NextResponse.json({ message: "Tài khoản đã bị vô hiệu hóa." }, { status: 403 });
    }

    const [actorSnap, privateSnap, adminSnap, postSnap] = await Promise.all([
      db.collection("users").doc(decoded.uid).get(),
      db.collection("privateUsers").doc(decoded.uid).get(),
      db.collection("admins").doc(decoded.uid).get(),
      db.collection("forumPosts").doc(postId).get(),
    ]);

    const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(decoded.email || account.email, decoded.email_verified === true);
    const adminRole = adminSnap.exists && ["admin", "super_admin"].includes(String(adminSnap.get("role")))
      ? String(adminSnap.get("role"))
      : isBootstrappedSuper
        ? "super_admin"
        : "";
    const isAdmin = Boolean(adminRole);
    const actorAllowed = isBootstrappedSuper
      ? (!actorSnap.exists || actorSnap.get("status") !== "suspended")
      : (actorSnap.exists && actorSnap.get("status") === "active" && (isAdmin || isActivePrivateUserData(privateSnap.data())));

    if (!actorAllowed) {
      return NextResponse.json({ message: "Hồ sơ thành viên chưa được xác minh hoặc đã bị khóa." }, { status: 403 });
    }

    if (!postSnap.exists) {
      return NextResponse.json({ message: "Bài viết không tồn tại hoặc đã bị xóa." }, { status: 404 });
    }

    const postAuthorId = typeof postSnap.get("authorId") === "string" ? String(postSnap.get("authorId")) : "";
    const postTitle = typeof postSnap.get("title") === "string" ? String(postSnap.get("title")).slice(0, 120) : postId;
    const imagePath = typeof postSnap.get("imagePath") === "string" ? String(postSnap.get("imagePath")).trim() : "";

    if (!isAdmin && postAuthorId !== decoded.uid) {
      return NextResponse.json({ message: "Bạn không có quyền xóa bài viết này." }, { status: 403 });
    }

    await postSnap.ref.delete();

    const deletedCommentIds = await deleteMatchingBySingleField(db, "forumComments", "postId", postId);
    const commentReportDeletions = deletedCommentIds.map((commentId) =>
      deleteMatchingBySingleField(
        db,
        "reports",
        "targetId",
        commentId,
        (data) => data.targetType === "forumComment",
      ),
    );
    const commentNotificationDeletions = deletedCommentIds.map((commentId) =>
      deleteMatchingBySingleField(
        db,
        "notifications",
        "targetId",
        commentId,
        (data) => data.targetType === "forumComment",
      ),
    );

    const [deletedReactions, deletedBookmarks, deletedReports, deletedNotifications] = await Promise.all([
      deleteMatchingBySingleField(db, "forumReactions", "postId", postId),
      deleteMatchingBySingleField(db, "bookmarks", "itemId", postId, (data) => data.itemType === "forumPost"),
      deleteMatchingBySingleField(db, "reports", "targetId", postId, (data) => data.targetType === "forumPost"),
      deleteMatchingBySingleField(db, "notifications", "targetId", postId, (data) => data.targetType === "forumPost"),
      ...commentReportDeletions,
      ...commentNotificationDeletions,
    ]);

    if (deletedReactions.length > 0 && postAuthorId) {
      const authorRef = db.collection("users").doc(postAuthorId);
      await db.runTransaction(async (transaction) => {
        const latestAuthor = await transaction.get(authorRef);
        if (!latestAuthor.exists) return;
        const previousLikes = Math.max(0, Number(latestAuthor.get("receivedLikesCount") || 0));
        transaction.update(authorRef, {
          receivedLikesCount: Math.max(0, previousLikes - deletedReactions.length),
          updatedAt: FieldValue.serverTimestamp(),
        });
      });
    }

    if (imagePath && STORAGE_PATH_PATTERN.test(imagePath)) {
      await adminStorageBucket().file(imagePath).delete({ ignoreNotFound: true }).catch(() => undefined);
    }

    if (isAdmin && postAuthorId !== decoded.uid) {
      await db.collection("auditLogs").add({
        actorUid: decoded.uid,
        actorRole: adminRole,
        action: "forum_post.delete",
        entityType: "forumPost",
        entityId: postId,
        summary: `Deleted forum post "${postTitle}" with cascade cleanup`,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    return NextResponse.json(
      {
        ok: true,
        deletedPostId: postId,
        deletedComments: deletedCommentIds.length,
        deletedReactions: deletedReactions.length,
        deletedBookmarks: deletedBookmarks.length,
        deletedReports: deletedReports.length,
        deletedNotifications: deletedNotifications.length,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ message: "Không thể xóa bài viết lúc này." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
