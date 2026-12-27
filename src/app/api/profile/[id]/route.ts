import { NextResponse } from "next/server";
import type { DocumentData } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import { isActivePrivateUserData, isBootstrappedSuperAdminIdentity } from "@/lib/firebase/onboarding-helpers.mjs";
import { resolveEffectiveUserRank } from "@/lib/redeem-code.mjs";
import { isSafeInlineImageDataUrl } from "@/lib/image-optimizer";
import { signStoragePath, storagePathFromValue } from "@/lib/media-server";

export const runtime = "nodejs";

function toIso(value: unknown): string | null {
  if (!value || typeof value !== "object" || !("toDate" in value) || typeof (value as { toDate?: unknown }).toDate !== "function") return null;
  try { return (value as { toDate: () => Date }).toDate().toISOString(); } catch { return null; }
}

async function publicPost(data: DocumentData, id: string) {
  const imagePath = storagePathFromValue(data.imagePath || data.imageUrl);
  const imageUrl = imagePath && imagePath.startsWith(`forum-images/${String(data.authorId || "")}/`) ? await signStoragePath(imagePath) : null;
  return { id, title: String(data.title ?? ""), content: String(data.content ?? "").slice(0, 700), category: String(data.category ?? ""), imageUrl, createdAt: toIso(data.createdAt) };
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!hasAdminCredentials) return NextResponse.json({ message: "Dịch vụ hồ sơ chưa được cấu hình." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return NextResponse.json({ message: "Vui lòng đăng nhập." }, { status: 401 });
  const { id } = await context.params;
  if (!/^\d{6}$/.test(id) || id === "000000") return NextResponse.json({ message: "Mã thành viên không hợp lệ." }, { status: 400 });

  try {
    const decoded = await adminAuth().verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) return NextResponse.json({ message: "Tài khoản chưa đủ điều kiện." }, { status: 403 });
    const account = await adminAuth().getUser(decoded.uid);
    if (account.disabled) return NextResponse.json({ message: "Tài khoản đã bị vô hiệu hóa." }, { status: 403 });

    const db = adminDb();
    const [viewer, privateViewer, adminViewer, profileSnap] = await Promise.all([
      db.collection("users").doc(decoded.uid).get(),
      db.collection("privateUsers").doc(decoded.uid).get(),
      db.collection("admins").doc(decoded.uid).get(),
      db.collection("publicProfiles").doc(id).get(),
    ]);
    const viewerIsAdmin =
      (adminViewer.exists && ["admin", "super_admin"].includes(String(adminViewer.get("role"))))
      || isBootstrappedSuperAdminIdentity(account.email || decoded.email, decoded.email_verified === true);
    if (!viewer.exists || viewer.get("status") !== "active" || (!viewerIsAdmin && !isActivePrivateUserData(privateViewer.data()))) {
      return NextResponse.json({ message: "Hồ sơ người xem chưa được xác minh hoặc đã bị khóa." }, { status: 403 });
    }
    if (!profileSnap.exists) return NextResponse.json({ message: "Không tìm thấy hồ sơ." }, { status: 404 });
    const profile = profileSnap.data()!;
    const own = profile.uid === decoded.uid;
    const memberUid = String(profile.uid || "");
    if (!memberUid) return NextResponse.json({ message: "Hồ sơ không hợp lệ." }, { status: 404 });
    if (!own) {
      const blockedByTarget = await db.collection("userBlocks").doc(`${memberUid}_${decoded.uid}`).get();
      if (blockedByTarget.exists || profile.profileVisibility === "private") return NextResponse.json({ message: "Hồ sơ này không khả dụng với bạn." }, { status: 404 });
      // A viewer may still open a profile they blocked so they can undo that action.
    }

    const postsQuery = db.collection("forumPosts").where("authorId", "==", memberUid).where("status", "==", "published");
    const commentsQuery = db.collection("forumComments").where("authorId", "==", memberUid);
    const materialsQuery = db.collection("materials").where("authorId", "==", memberUid).where("status", "==", "published");
    const memberAccountPromise = db.collection("users").doc(memberUid).get();
    const [memberAccount, followers, following, posts, comments, materials, recentPosts, recentComments, recentMaterials] = await Promise.all([
      memberAccountPromise,
      db.collection("follows").where("followingUid", "==", memberUid).count().get(),
      db.collection("follows").where("followerUid", "==", memberUid).count().get(),
      postsQuery.count().get(), commentsQuery.count().get(), materialsQuery.count().get(),
      postsQuery.orderBy("createdAt", "desc").limit(8).get(),
      commentsQuery.orderBy("createdAt", "desc").limit(8).get(),
      materialsQuery.orderBy("createdAt", "desc").limit(8).get(),
    ]);
    if (!memberAccount.exists || memberAccount.get("status") !== "active") {
      return NextResponse.json({ message: "Không tìm thấy hồ sơ." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }

    const visibleComments: Array<{ id: string; postId: string; content: string; createdAt: string | null }> = [];
    const commentParentIds = [...new Set(recentComments.docs.map(comment => String(comment.get("postId") || "")).filter(Boolean))];
    const commentParents = await Promise.all(commentParentIds.map(postId => db.collection("forumPosts").doc(postId).get()));
    const visibleParentIds = new Set(commentParents.filter(parent => parent.exists && parent.get("status") === "published").map(parent => parent.id));
    for (const comment of recentComments.docs) {
      const postId = String(comment.get("postId") || "");
      if (!visibleParentIds.has(postId)) continue;
      visibleComments.push({ id: comment.id, postId, content: String(comment.get("content") || "").slice(0, 500), createdAt: toIso(comment.get("createdAt")) });
    }

    const rawAvatar = typeof profile.avatarUrl === "string" ? profile.avatarUrl.trim() : "";
    const rawCover = typeof profile.coverUrl === "string" ? profile.coverUrl.trim() : "";
    const avatarPath = storagePathFromValue(rawAvatar);
    const coverPath = storagePathFromValue(rawCover);
    const fallbackAvatar = isSafeInlineImageDataUrl(rawAvatar) || (rawAvatar.startsWith("https://") && !rawAvatar.includes("storage.googleapis.com"))
      ? rawAvatar
      : null;
    const fallbackCover = isSafeInlineImageDataUrl(rawCover) || (rawCover.startsWith("https://") && !rawCover.includes("storage.googleapis.com"))
      ? rawCover
      : null;
    const [avatarUrl, coverUrl, signedPosts] = await Promise.all([
      avatarPath && avatarPath.startsWith(`avatars/${memberUid}/`) ? signStoragePath(avatarPath) : Promise.resolve(fallbackAvatar),
      coverPath && coverPath.startsWith(`profile-covers/${memberUid}/`) ? signStoragePath(coverPath) : Promise.resolve(fallbackCover),
      Promise.all(recentPosts.docs.map(document => publicPost(document.data(), document.id))),
    ]);

    return NextResponse.json({
      profile: {
        memberId: String(profile.memberId || id), uid: memberUid,
        fullName: String(profile.fullName || "STP Member"), username: String(profile.username || "member"),
        bio: String(profile.bio || ""), role: String(profile.role || "member"),
        rank: resolveEffectiveUserRank(memberAccount.get("rank") ?? profile.rank, memberAccount.get("premiumExpiresAt")),
        emailVerified: profile.emailVerified === true,
        studentVerified: profile.studentVerified === true,
        avatarUrl, avatarPath: avatarPath && avatarPath.startsWith(`avatars/${memberUid}/`) ? avatarPath : null,
        coverUrl, coverPath: coverPath && coverPath.startsWith(`profile-covers/${memberUid}/`) ? coverPath : null,
        profileVisibility: profile.profileVisibility === "private" ? "private" : "members",
        createdAt: toIso(profile.createdAt),
      },
      stats: { followers: followers.data().count, following: following.data().count, posts: posts.data().count, comments: comments.data().count, materials: materials.data().count, likes: Number.isFinite(Number(memberAccount.get("receivedLikesCount"))) ? Math.max(0, Math.floor(Number(memberAccount.get("receivedLikesCount") || 0))) : 0 },
      activity: {
        posts: signedPosts,
        comments: visibleComments,
        materials: recentMaterials.docs.map(doc => ({ id: doc.id, title: String(doc.get("title") || ""), summary: String(doc.get("summary") || "").slice(0, 500), category: String(doc.get("category") || ""), createdAt: toIso(doc.get("createdAt")) })),
      },
      own,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Không thể tải dữ liệu hồ sơ." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
