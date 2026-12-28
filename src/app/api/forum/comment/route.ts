import { NextResponse } from "next/server";
import { FieldPath, FieldValue, type DocumentSnapshot, type Firestore } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { isActivePrivateUserData, isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

const VALID_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

async function authenticateCommentActor(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) {
    return { error: NextResponse.json({ message: "Vui lòng đăng nhập." }, { status: 401 }) } as const;
  }
  const auth = adminAuth();
  const decoded = await auth.verifyIdToken(token, true);
  if (decoded.email_verified !== true || decoded.mustChangePassword === true) {
    return { error: NextResponse.json({ message: "Tài khoản chưa đủ điều kiện." }, { status: 403 }) } as const;
  }
  const db = adminDb();
  const [account, authorSnap, privateSnap, adminSnap] = await Promise.all([
    auth.getUser(decoded.uid),
    db.collection("users").doc(decoded.uid).get(),
    db.collection("privateUsers").doc(decoded.uid).get(),
    db.collection("admins").doc(decoded.uid).get(),
  ]);
  const isBootstrappedSuper = isBootstrappedSuperAdminIdentity(decoded.email || account.email, decoded.email_verified === true);
  const adminRole = adminSnap.exists && ["admin", "super_admin"].includes(String(adminSnap.get("role")))
    ? String(adminSnap.get("role"))
    : isBootstrappedSuper
      ? "super_admin"
      : "";
  const isAdmin = Boolean(adminRole);
  const actorAllowed = isBootstrappedSuper
    ? (!account.disabled && (!authorSnap.exists || authorSnap.get("status") !== "suspended"))
    : (
      !account.disabled
      && authorSnap.exists
      && authorSnap.get("status") === "active"
      && (isAdmin || isActivePrivateUserData(privateSnap.data()))
    );
  if (!actorAllowed) {
    return { error: NextResponse.json({ message: "Hồ sơ chưa được xác minh hoặc đã bị khóa." }, { status: 403 }) } as const;
  }
  const authorName = String(authorSnap.get("fullName") || "Thành viên").slice(0, 60);
  return { uid: decoded.uid, db, isAdmin, adminRole, authorName } as const;
}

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
    if (cursor) q = q.startAfter(cursor);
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

export async function POST(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Máy chủ chưa cấu hình Firebase Admin." }, { status: 503 });
  try {
    const actor = await authenticateCommentActor(request);
    if ("error" in actor) return actor.error;
    const { uid, db, authorName } = actor;

    const rate = await enforceSharedUserRateLimit(db, uid, "forum-comment", { limit: 10, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn gửi bình luận quá nhanh. Vui lòng thử lại sau ít giây." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 8192) return NextResponse.json({ message: "Dữ liệu quá lớn." }, { status: 413 });
    const body = JSON.parse(raw) as { postId?: unknown; content?: unknown; parentCommentId?: unknown };
    const postId = typeof body.postId === "string" ? body.postId.trim() : "";
    const content = typeof body.content === "string" ? body.content.trim() : "";
    const hasParentField = body.parentCommentId !== undefined && body.parentCommentId !== null;
    const rawParentCommentId = typeof body.parentCommentId === "string" ? body.parentCommentId.trim() : "";
    if (hasParentField && typeof body.parentCommentId !== "string") {
      return NextResponse.json({ message: "Bình luận được trả lời không hợp lệ." }, { status: 400 });
    }
    if (rawParentCommentId && !VALID_ID_RE.test(rawParentCommentId)) {
      return NextResponse.json({ message: "Bình luận được trả lời không hợp lệ." }, { status: 400 });
    }
    if (!VALID_ID_RE.test(postId) || content.length < 1 || content.length > 2000) {
      return NextResponse.json({ message: "Bình luận không hợp lệ." }, { status: 400 });
    }

    const postRef = db.collection("forumPosts").doc(postId);
    const commentRef = db.collection("forumComments").doc();

    let resolvedParentId = "";
    let replyToAuthorId = "";
    let replyToAuthorName = "";

    await db.runTransaction(async transaction => {
      const latestPost = await transaction.get(postRef);
      if (!latestPost.exists || latestPost.get("status") !== "published") throw new Error("POST_NOT_AVAILABLE");

      let parentSnap: DocumentSnapshot | null = null;
      if (rawParentCommentId) {
        parentSnap = await transaction.get(db.collection("forumComments").doc(rawParentCommentId));
        if (!parentSnap.exists || String(parentSnap.get("postId") || "") !== postId) {
          throw new Error("PARENT_COMMENT_NOT_AVAILABLE");
        }
        const grandParentId = typeof parentSnap.get("parentCommentId") === "string"
          ? String(parentSnap.get("parentCommentId")).trim()
          : "";
        if (grandParentId && VALID_ID_RE.test(grandParentId)) {
          const grandParentSnap = await transaction.get(db.collection("forumComments").doc(grandParentId));
          resolvedParentId = grandParentSnap.exists && String(grandParentSnap.get("postId") || "") === postId
            ? grandParentId
            : rawParentCommentId;
        } else {
          resolvedParentId = rawParentCommentId;
        }
        const parentAuthorId = String(parentSnap.get("authorId") || "").trim();
        const parentAuthorName = String(parentSnap.get("authorName") || "").trim().slice(0, 60);
        if (VALID_ID_RE.test(parentAuthorId)) replyToAuthorId = parentAuthorId;
        if (parentAuthorName) replyToAuthorName = parentAuthorName;
      }

      const ownerUid = String(latestPost.get("authorId") || "");
      const replyTargetUid = replyToAuthorId && replyToAuthorId !== uid ? replyToAuthorId : "";
      const notifyPostOwnerUid = ownerUid && ownerUid !== uid && ownerUid !== replyTargetUid ? ownerUid : "";

      const [
        replyTargetUser,
        postOwnerUser,
        replyBlockOut,
        replyBlockIn,
        ownerBlockOut,
        ownerBlockIn,
      ] = await Promise.all([
        replyTargetUid ? transaction.get(db.collection("users").doc(replyTargetUid)) : Promise.resolve(null),
        notifyPostOwnerUid ? transaction.get(db.collection("users").doc(notifyPostOwnerUid)) : Promise.resolve(null),
        replyTargetUid ? transaction.get(db.collection("userBlocks").doc(`${uid}_${replyTargetUid}`)) : Promise.resolve(null),
        replyTargetUid ? transaction.get(db.collection("userBlocks").doc(`${replyTargetUid}_${uid}`)) : Promise.resolve(null),
        notifyPostOwnerUid ? transaction.get(db.collection("userBlocks").doc(`${uid}_${notifyPostOwnerUid}`)) : Promise.resolve(null),
        notifyPostOwnerUid ? transaction.get(db.collection("userBlocks").doc(`${notifyPostOwnerUid}_${uid}`)) : Promise.resolve(null),
      ]);

      const isReplyBlocked = Boolean(replyBlockOut?.exists || replyBlockIn?.exists);
      const isOwnerBlocked = Boolean(ownerBlockOut?.exists || ownerBlockIn?.exists);

      transaction.create(commentRef, {
        postId,
        authorId: uid,
        authorName,
        content,
        createdAt: FieldValue.serverTimestamp(),
        ...(resolvedParentId ? { parentCommentId: resolvedParentId } : {}),
        ...(replyToAuthorId ? { replyToAuthorId } : {}),
        ...(replyToAuthorName ? { replyToAuthorName } : {}),
      });
      transaction.update(postRef, { lastCommentAt: FieldValue.serverTimestamp() });

      const replyTargetPrefs = replyTargetUser?.data()?.preferences as Record<string, unknown> | undefined;
      if (
        !isReplyBlocked
        && replyTargetUser?.exists
        && replyTargetUser.get("status") === "active"
        && replyTargetPrefs?.notifyComments !== false
      ) {
        transaction.create(db.collection("notifications").doc(`reply_${commentRef.id}`), {
          uid: replyTargetUid,
          title: "Có phản hồi mới cho bình luận của bạn",
          body: `${authorName}: ${content.slice(0, 360)}`,
          isRead: false,
          type: "comment",
          actorUid: uid,
          actorName: authorName,
          targetType: "forumComment",
          targetId: rawParentCommentId,
          href: `/forum?post=${postId}`,
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      const ownerPrefs = postOwnerUser?.data()?.preferences as Record<string, unknown> | undefined;
      if (
        !isOwnerBlocked
        && postOwnerUser?.exists
        && postOwnerUser.get("status") === "active"
        && ownerPrefs?.notifyComments !== false
      ) {
        transaction.create(db.collection("notifications").doc(`comment_${commentRef.id}`), {
          uid: notifyPostOwnerUid,
          title: "Có bình luận mới trên bài viết của bạn",
          body: `${authorName}: ${content.slice(0, 360)}`,
          isRead: false,
          type: "comment",
          actorUid: uid,
          actorName: authorName,
          targetType: "forumPost",
          targetId: postId,
          href: `/forum?post=${postId}`,
          createdAt: FieldValue.serverTimestamp(),
        });
      }
    });

    return NextResponse.json(
      {
        id: commentRef.id,
        postId,
        authorId: uid,
        authorName,
        content,
        createdAt: new Date().toISOString(),
        ...(resolvedParentId ? { parentCommentId: resolvedParentId } : {}),
        ...(replyToAuthorId ? { replyToAuthorId } : {}),
        ...(replyToAuthorName ? { replyToAuthorName } : {}),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    if (err instanceof Error && err.message === "POST_NOT_AVAILABLE") {
      return NextResponse.json({ message: "Bài viết không tồn tại hoặc đã bị ẩn." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    if (err instanceof Error && err.message === "PARENT_COMMENT_NOT_AVAILABLE") {
      return NextResponse.json({ message: "Bình luận bạn muốn trả lời không tồn tại hoặc đã bị xóa." }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ message: "Không thể gửi bình luận." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}

export async function PATCH(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Máy chủ chưa cấu hình Firebase Admin." }, { status: 503 });
  try {
    const actor = await authenticateCommentActor(request);
    if ("error" in actor) return actor.error;
    const { uid, db } = actor;

    const rate = await enforceSharedUserRateLimit(db, uid, "forum-comment-edit", { limit: 20, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít giây." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }

    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 8192) {
      return NextResponse.json({ message: "Dữ liệu quá lớn." }, { status: 413, headers: { "Cache-Control": "no-store" } });
    }
    const body = JSON.parse(raw) as { commentId?: unknown; content?: unknown };
    const commentId = typeof body.commentId === "string" ? body.commentId.trim() : "";
    const content = typeof body.content === "string" ? body.content.trim() : "";
    if (!VALID_ID_RE.test(commentId) || content.length < 1 || content.length > 2000) {
      return NextResponse.json({ message: "Nội dung bình luận không hợp lệ." }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }

    const commentRef = db.collection("forumComments").doc(commentId);
    await db.runTransaction(async (transaction) => {
      const commentSnap = await transaction.get(commentRef);
      if (!commentSnap.exists) throw new Error("COMMENT_NOT_FOUND");
      if (String(commentSnap.get("authorId") || "") !== uid) throw new Error("COMMENT_FORBIDDEN");
      const postId = String(commentSnap.get("postId") || "");
      if (!VALID_ID_RE.test(postId)) throw new Error("POST_NOT_AVAILABLE");
      const postSnap = await transaction.get(db.collection("forumPosts").doc(postId));
      if (!postSnap.exists || postSnap.get("status") !== "published") throw new Error("POST_NOT_AVAILABLE");
      transaction.update(commentRef, {
        content,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json(
      { ok: true, id: commentId, content, updatedAt: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    if (err instanceof Error && err.message === "COMMENT_NOT_FOUND") {
      return NextResponse.json({ message: "Bình luận không tồn tại hoặc đã bị xóa." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    if (err instanceof Error && err.message === "COMMENT_FORBIDDEN") {
      return NextResponse.json({ message: "Bạn chỉ có thể chỉnh sửa bình luận của chính mình." }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    if (err instanceof Error && err.message === "POST_NOT_AVAILABLE") {
      return NextResponse.json({ message: "Bài viết không tồn tại hoặc đã bị ẩn." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ message: "Không thể chỉnh sửa bình luận." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}

export async function DELETE(request: Request) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Máy chủ chưa cấu hình Firebase Admin." }, { status: 503 });
  try {
    const actor = await authenticateCommentActor(request);
    if ("error" in actor) return actor.error;
    const { uid, db, isAdmin, adminRole } = actor;

    const rate = await enforceSharedUserRateLimit(db, uid, "forum-comment-delete", { limit: 20, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít giây." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }

    const queryId = new URL(request.url).searchParams.get("id") || "";
    let commentId = queryId.trim();
    if (!commentId) {
      const raw = await request.text();
      if (Buffer.byteLength(raw, "utf8") > 2048) {
        return NextResponse.json({ message: "Dữ liệu quá lớn." }, { status: 413, headers: { "Cache-Control": "no-store" } });
      }
      if (raw.trim()) {
        const body = JSON.parse(raw) as { commentId?: unknown };
        commentId = typeof body.commentId === "string" ? body.commentId.trim() : "";
      }
    }
    if (!VALID_ID_RE.test(commentId)) {
      return NextResponse.json({ message: "Mã bình luận không hợp lệ." }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }

    const commentRef = db.collection("forumComments").doc(commentId);
    const commentSnap = await commentRef.get();
    if (!commentSnap.exists) {
      return NextResponse.json({ message: "Bình luận không tồn tại hoặc đã bị xóa." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    const commentAuthorId = String(commentSnap.get("authorId") || "");
    if (!isAdmin && commentAuthorId !== uid) {
      return NextResponse.json({ message: "Bạn không có quyền xóa bình luận này." }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }

    await commentRef.delete();
    const childReplyIds = await deleteMatchingBySingleField(db, "forumComments", "parentCommentId", commentId);
    const deletedIds = [commentId, ...childReplyIds];

    await Promise.all(
      deletedIds.flatMap((id) => [
        db.collection("notifications").doc(`comment_${id}`).delete().catch(() => undefined),
        db.collection("notifications").doc(`reply_${id}`).delete().catch(() => undefined),
        deleteMatchingBySingleField(db, "notifications", "targetId", id, (data) => data.targetType === "forumComment"),
        deleteMatchingBySingleField(db, "reports", "targetId", id, (data) => data.targetType === "forumComment"),
      ]),
    );

    if (isAdmin && commentAuthorId !== uid) {
      const postId = String(commentSnap.get("postId") || "");
      await db.collection("auditLogs").add({
        actorUid: uid,
        actorRole: adminRole,
        action: "forum_comment.delete",
        entityType: "forumComment",
        entityId: commentId,
        summary: `Deleted forum comment ${commentId} on post ${postId} (${deletedIds.length} items removed)`,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    return NextResponse.json(
      { ok: true, deletedIds, deletedCount: deletedIds.length },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ message: "Không thể xóa bình luận." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
