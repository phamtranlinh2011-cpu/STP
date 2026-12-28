import { NextResponse } from "next/server";
import { FieldPath, FieldValue, type Firestore } from "firebase-admin/firestore";
import { adminAuth, adminDb, adminStorageBucket, hasAdminCredentials } from "@/lib/firebase/admin";
import { applyContributionDeltaInTransaction } from "@/lib/firebase/contribution-stats";
import { isActivePrivateUserData, isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

const STORAGE_PATH_PATTERN = /^forum-images\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9._-]{1,160}$/;

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
      }
    }
  }
  throw lastError;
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
      await withRetry(() => batch.commit());
    }
    if (snap.size < 200) break;
  }
  return deletedIds;
}

const VALID_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

function sanitizeHttpsImageUrl(raw: unknown): string | null | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 2048 || !trimmed.startsWith("https://")) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

async function authenticateForumPostActor(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) {
    return { error: NextResponse.json({ message: "Vui lòng đăng nhập." }, { status: 401, headers: { "Cache-Control": "no-store" } }) } as const;
  }

  const auth = adminAuth();
  const decoded = await auth.verifyIdToken(token, true);
  if (decoded.email_verified !== true || decoded.mustChangePassword === true) {
    return { error: NextResponse.json({ message: "Tài khoản chưa đủ điều kiện." }, { status: 403, headers: { "Cache-Control": "no-store" } }) } as const;
  }

  const db = adminDb();
  const account = await auth.getUser(decoded.uid);
  if (account.disabled) {
    return { error: NextResponse.json({ message: "Tài khoản đã bị vô hiệu hóa." }, { status: 403, headers: { "Cache-Control": "no-store" } }) } as const;
  }

  const [actorSnap, privateSnap, adminSnap] = await Promise.all([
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
    ? (!actorSnap.exists || actorSnap.get("status") !== "suspended")
    : (actorSnap.exists && actorSnap.get("status") === "active" && (isAdmin || isActivePrivateUserData(privateSnap.data())));

  if (!actorAllowed) {
    return { error: NextResponse.json({ message: "Hồ sơ thành viên chưa được xác minh hoặc đã bị khóa." }, { status: 403, headers: { "Cache-Control": "no-store" } }) } as const;
  }

  const authorName = String(actorSnap.get("fullName") || account.displayName || "Thành viên").trim().slice(0, 60) || "Thành viên";
  return { uid: decoded.uid, db, isAdmin, adminRole, authorName } as const;
}

export async function POST(request: Request) {
  if (!hasAdminCredentials) {
    return NextResponse.json({ message: "Máy chủ chưa cấu hình Firebase Admin." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const actor = await authenticateForumPostActor(request);
    if ("error" in actor) return actor.error;
    const { uid, db, authorName } = actor;

    const rate = await enforceSharedUserRateLimit(db, uid, "forum-post-create", {
      limit: 5,
      windowMs: 60_000,
      penaltyThreshold: 3,
      penaltyMs: 5 * 60_000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn đăng bài quá nhanh. Vui lòng thử lại sau ít phút." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 32_768) {
      return NextResponse.json({ message: "Nội dung bài viết vượt quá giới hạn." }, { status: 413, headers: { "Cache-Control": "no-store" } });
    }
    const body = JSON.parse(rawBody) as {
      title?: unknown;
      content?: unknown;
      category?: unknown;
      imagePath?: unknown;
      imageUrl?: unknown;
    };
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
    const content = typeof body.content === "string" ? body.content.trim().slice(0, 6000) : "";
    const category = typeof body.category === "string" ? body.category.trim().slice(0, 60) : "";

    if (title.length < 6 || content.length < 15 || category.length < 1) {
      return NextResponse.json(
        { message: "Tiêu đề cần ít nhất 6 ký tự, nội dung ít nhất 15 ký tự và danh mục hợp lệ." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const rawImagePath = typeof body.imagePath === "string" ? body.imagePath.trim() : "";
    const safeImagePath = rawImagePath
      ? (STORAGE_PATH_PATTERN.test(rawImagePath) && rawImagePath.startsWith(`forum-images/${uid}/`) ? rawImagePath : null)
      : undefined;
    if (safeImagePath === null) {
      return NextResponse.json({ message: "Đường dẫn ảnh đính kèm không hợp lệ." }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }

    const safeImageUrl = safeImagePath ? undefined : sanitizeHttpsImageUrl(body.imageUrl);
    if (safeImageUrl === null) {
      return NextResponse.json({ message: "Liên kết ảnh phải bắt đầu bằng https:// và hợp lệ." }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }

    const postRef = db.collection("forumPosts").doc();
    await db.runTransaction(async (tx) => {
      await applyContributionDeltaInTransaction(tx, db, uid, { posts: 1 }, authorName);
      tx.create(postRef, {
        title,
        content,
        category,
        authorId: uid,
        authorName,
        status: "published",
        reactionCount: 0,
        createdAt: FieldValue.serverTimestamp(),
        ...(safeImagePath ? { imagePath: safeImagePath } : {}),
        ...(safeImageUrl ? { imageUrl: safeImageUrl } : {}),
      });
    });

    return NextResponse.json(
      {
        id: postRef.id,
        title,
        content,
        category,
        authorId: uid,
        authorName,
        status: "published",
        reactionCount: 0,
        createdAt: new Date().toISOString(),
        ...(safeImagePath ? { imagePath: safeImagePath } : {}),
        ...(safeImageUrl ? { imageUrl: safeImageUrl } : {}),
      },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ message: "Không thể đăng bài viết lúc này." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}

export async function PATCH(request: Request) {
  if (!hasAdminCredentials) {
    return NextResponse.json({ message: "Máy chủ chưa cấu hình Firebase Admin." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const actor = await authenticateForumPostActor(request);
    if ("error" in actor) return actor.error;
    const { uid, db } = actor;

    const rate = await enforceSharedUserRateLimit(db, uid, "forum-post-edit", { limit: 15, windowMs: 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn chỉnh sửa bài viết quá nhanh. Vui lòng thử lại sau ít giây." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > 32_768) {
      return NextResponse.json({ message: "Nội dung bài viết vượt quá giới hạn." }, { status: 413, headers: { "Cache-Control": "no-store" } });
    }
    const body = JSON.parse(rawBody) as {
      postId?: unknown;
      title?: unknown;
      content?: unknown;
      category?: unknown;
    };
    const postId = typeof body.postId === "string" ? body.postId.trim() : "";
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
    const content = typeof body.content === "string" ? body.content.trim().slice(0, 6000) : "";
    const category = typeof body.category === "string" ? body.category.trim().slice(0, 60) : "";

    if (!VALID_ID_RE.test(postId) || title.length < 6 || content.length < 15 || category.length < 1) {
      return NextResponse.json(
        { message: "Thông tin bài viết không hợp lệ." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const postRef = db.collection("forumPosts").doc(postId);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(postRef);
      if (!snap.exists) throw new Error("POST_NOT_FOUND");
      if (String(snap.get("authorId") || "") !== uid) throw new Error("POST_FORBIDDEN");
      if (String(snap.get("status") || "") === "archived") throw new Error("POST_ARCHIVED");
      tx.update(postRef, {
        title,
        content,
        category,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json(
      { ok: true, id: postId, title, content, category, updatedAt: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    if (err instanceof Error && err.message === "POST_NOT_FOUND") {
      return NextResponse.json({ message: "Bài viết không tồn tại hoặc đã bị xóa." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    if (err instanceof Error && err.message === "POST_FORBIDDEN") {
      return NextResponse.json({ message: "Bạn chỉ có thể chỉnh sửa bài viết của chính mình." }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    if (err instanceof Error && err.message === "POST_ARCHIVED") {
      return NextResponse.json({ message: "Bài viết đã lưu trữ không thể chỉnh sửa." }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ message: "Không thể cập nhật bài viết lúc này." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}

export async function DELETE(request: Request) {
  if (!hasAdminCredentials) {
    return NextResponse.json({ message: "Máy chủ chưa cấu hình Firebase Admin." }, { status: 503 });
  }

  try {
    const actor = await authenticateForumPostActor(request);
    if ("error" in actor) return actor.error;
    const { uid, db, isAdmin, adminRole } = actor;

    const rate = await enforceSharedUserRateLimit(db, uid, "forum-post-delete", { limit: 20, windowMs: 60_000 });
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
    if (!VALID_ID_RE.test(postId)) {
      return NextResponse.json({ message: "Mã bài viết không hợp lệ." }, { status: 400 });
    }

    const postRef = db.collection("forumPosts").doc(postId);
    const meta = await db.runTransaction(async (tx) => {
      const snap = await tx.get(postRef);
      if (!snap.exists) throw new Error("POST_NOT_FOUND");
      const postAuthorId = typeof snap.get("authorId") === "string" ? String(snap.get("authorId")) : "";
      if (!isAdmin && postAuthorId !== uid) throw new Error("POST_FORBIDDEN");
      const postTitle = typeof snap.get("title") === "string" ? String(snap.get("title")).slice(0, 120) : postId;
      const imagePath = typeof snap.get("imagePath") === "string" ? String(snap.get("imagePath")).trim() : "";
      const authorName = typeof snap.get("authorName") === "string" ? String(snap.get("authorName")).trim() : "";
      const prevStatus = String(snap.get("status") || "");
      const cleanupLikesDone = snap.get("cleanupLikesDone") === true;
      const cleanupStatsDone = snap.get("cleanupStatsDone") === true;

      if (prevStatus !== "deleting") {
        tx.update(postRef, {
          status: "deleting",
          previousStatus: prevStatus,
          deletedAt: FieldValue.serverTimestamp(),
          deletedBy: uid,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      const effectivePrevStatus = prevStatus === "deleting"
        ? String(snap.get("previousStatus") || "")
        : prevStatus;

      return {
        postAuthorId,
        postTitle,
        imagePath,
        authorName,
        wasPublished: effectivePrevStatus === "published",
        cleanupLikesDone,
        cleanupStatsDone,
      };
    });

    try {
      const deletedCommentIds = await deleteMatchingBySingleField(db, "forumComments", "postId", postId);
      for (let i = 0; i < deletedCommentIds.length; i += 20) {
        const chunk = deletedCommentIds.slice(i, i + 20);
        await Promise.all(
          chunk.flatMap((commentId) => [
            deleteMatchingBySingleField(
              db,
              "reports",
              "targetId",
              commentId,
              (data) => data.targetType === "forumComment",
            ),
            deleteMatchingBySingleField(
              db,
              "notifications",
              "targetId",
              commentId,
              (data) => data.targetType === "forumComment",
            ),
          ]),
        );
      }

      const [deletedReactions, deletedBookmarks, deletedReports, deletedNotifications] = await Promise.all([
        deleteMatchingBySingleField(db, "forumReactions", "postId", postId),
        deleteMatchingBySingleField(db, "bookmarks", "itemId", postId, (data) => data.itemType === "forumPost"),
        deleteMatchingBySingleField(db, "reports", "targetId", postId, (data) => data.targetType === "forumPost"),
        deleteMatchingBySingleField(db, "notifications", "targetId", postId, (data) => data.targetType === "forumPost"),
      ]);

      if (!meta.cleanupLikesDone && deletedReactions.length > 0 && meta.postAuthorId) {
        const authorRef = db.collection("users").doc(meta.postAuthorId);
        await withRetry(() =>
          db.runTransaction(async (transaction) => {
            const latestPost = await transaction.get(postRef);
            if (!latestPost.exists || latestPost.get("cleanupLikesDone") === true) return;
            const latestAuthor = await transaction.get(authorRef);
            if (latestAuthor.exists) {
              const previousLikes = Math.max(0, Number(latestAuthor.get("receivedLikesCount") || 0));
              transaction.update(authorRef, {
                receivedLikesCount: Math.max(0, previousLikes - deletedReactions.length),
                updatedAt: FieldValue.serverTimestamp(),
              });
            }
            transaction.update(postRef, { cleanupLikesDone: true });
          }),
        );
      }

      if (!meta.cleanupStatsDone && meta.wasPublished && meta.postAuthorId) {
        await withRetry(() =>
          db.runTransaction(async (transaction) => {
            const latestPost = await transaction.get(postRef);
            if (!latestPost.exists || latestPost.get("cleanupStatsDone") === true) return;
            await applyContributionDeltaInTransaction(
              transaction,
              db,
              meta.postAuthorId,
              { posts: -1 },
              meta.authorName,
            );
            transaction.update(postRef, { cleanupStatsDone: true });
          }),
        );
      }

      if (meta.imagePath && STORAGE_PATH_PATTERN.test(meta.imagePath)) {
        await adminStorageBucket().file(meta.imagePath).delete({ ignoreNotFound: true }).catch(() => undefined);
      }

      if (isAdmin && meta.postAuthorId !== uid) {
        await db.collection("auditLogs").add({
          actorUid: uid,
          actorRole: adminRole,
          action: "forum_post.delete",
          entityType: "forumPost",
          entityId: postId,
          summary: `Deleted forum post "${meta.postTitle}" with cascade cleanup`,
          createdAt: FieldValue.serverTimestamp(),
        }).catch(() => undefined);
      }

      await withRetry(() => postRef.delete());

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
      return NextResponse.json(
        { message: "Bài viết đã được ẩn để dọn dẹp dữ liệu liên quan. Vui lòng thử xóa lại sau ít giây.", retryable: true },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  } catch (err) {
    if (err instanceof Error && err.message === "POST_NOT_FOUND") {
      return NextResponse.json({ message: "Bài viết không tồn tại hoặc đã bị xóa." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    if (err instanceof Error && err.message === "POST_FORBIDDEN") {
      return NextResponse.json({ message: "Bạn không có quyền xóa bài viết này." }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ message: "Không thể xóa bài viết lúc này." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
