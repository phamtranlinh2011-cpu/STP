import { NextResponse } from "next/server";
import type { DocumentSnapshot } from "firebase-admin/firestore";
import { adminAuth, adminDb, hasAdminCredentials } from "@/lib/firebase/admin";
import {
  isActivePrivateUserData,
  isBootstrappedSuperAdminIdentity,
} from "@/lib/firebase/onboarding-helpers.mjs";
import { resolveEffectiveUserRank } from "@/lib/redeem-code.mjs";
import { isSafeInlineImageDataUrl } from "@/lib/image-optimizer";
import { signStoragePath, storagePathFromValue } from "@/lib/media-server";
import { enforceSharedUserRateLimit, rateLimitHeaders } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

export async function GET(request: Request) {
  if (!hasAdminCredentials) {
    return NextResponse.json(
      { message: "Dịch vụ xem danh sách kết nối chưa được cấu hình." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) {
    return NextResponse.json({ message: "Vui lòng đăng nhập." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const url = new URL(request.url);
  const memberId = (url.searchParams.get("memberId") || "").trim();
  const kind = url.searchParams.get("kind") === "following" ? "following" : url.searchParams.get("kind") === "followers" ? "followers" : null;
  const cursor = (url.searchParams.get("cursor") || "").trim();
  const rawLimit = Number(url.searchParams.get("limit") || "24");
  const pageLimit = Number.isFinite(rawLimit) ? Math.min(40, Math.max(1, Math.floor(rawLimit))) : 24;

  if (!/^\d{6}$/.test(memberId) || memberId === "000000" || !kind) {
    return NextResponse.json({ message: "Tham số truy vấn không hợp lệ." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  if (cursor && !/^[A-Za-z0-9_-]{1,260}$/.test(cursor)) {
    return NextResponse.json({ message: "Con trỏ phân trang không hợp lệ." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const auth = adminAuth();
    const decoded = await auth.verifyIdToken(token, true);
    if (decoded.email_verified !== true || decoded.mustChangePassword === true) {
      return NextResponse.json({ message: "Tài khoản chưa đủ điều kiện." }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    const account = await auth.getUser(decoded.uid);
    if (account.disabled) {
      return NextResponse.json({ message: "Tài khoản đã bị vô hiệu hóa." }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }

    const db = adminDb();
    const rate = await enforceSharedUserRateLimit(db, decoded.uid, "social-connections", {
      limit: 45,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Bạn tải danh sách quá nhanh. Vui lòng thử lại sau ít giây." },
        { status: 429, headers: { ...rateLimitHeaders(rate), "Cache-Control": "no-store" } },
      );
    }

    const [viewerSnap, privateViewerSnap, adminViewerSnap, profileSnap] = await Promise.all([
      db.collection("users").doc(decoded.uid).get(),
      db.collection("privateUsers").doc(decoded.uid).get(),
      db.collection("admins").doc(decoded.uid).get(),
      db.collection("publicProfiles").doc(memberId).get(),
    ]);

    const viewerIsAdmin =
      (adminViewerSnap.exists && ["admin", "super_admin"].includes(String(adminViewerSnap.get("role") || ""))) ||
      isBootstrappedSuperAdminIdentity(account.email || decoded.email, decoded.email_verified === true);
    if (
      !viewerSnap.exists ||
      viewerSnap.get("status") !== "active" ||
      (!viewerIsAdmin && !isActivePrivateUserData(privateViewerSnap.data()))
    ) {
      return NextResponse.json({ message: "Hồ sơ người xem chưa được xác minh hoặc đã bị khóa." }, { status: 403 });
    }
    if (!profileSnap.exists) {
      return NextResponse.json({ message: "Không tìm thấy hồ sơ thành viên." }, { status: 404 });
    }

    const targetUid = String(profileSnap.get("uid") || "");
    if (!targetUid) {
      return NextResponse.json({ message: "Hồ sơ không hợp lệ." }, { status: 404 });
    }
    const isOwn = targetUid === decoded.uid;
    const [targetUserSnap, blockedByTarget] = await Promise.all([
      db.collection("users").doc(targetUid).get(),
      isOwn ? Promise.resolve(null) : db.collection("userBlocks").doc(`${targetUid}_${decoded.uid}`).get(),
    ]);
    if (!targetUserSnap.exists || targetUserSnap.get("status") !== "active") {
      return NextResponse.json({ message: "Không tìm thấy thành viên." }, { status: 404 });
    }
    if (!isOwn && (profileSnap.get("profileVisibility") === "private" || blockedByTarget?.exists)) {
      return NextResponse.json({ message: "Hồ sơ này không khả dụng." }, { status: 404 });
    }

    const field = kind === "followers" ? "followingUid" : "followerUid";
    const peerField = kind === "followers" ? "followerUid" : "followingUid";

    let followDocs: DocumentSnapshot[] = [];
    let hasMore = false;
    let nextCursor: string | null = null;

    try {
      let followsQuery = db
        .collection("follows")
        .where(field, "==", targetUid)
        .orderBy("createdAt", "desc");
      if (cursor) {
        const cursorSnap = await db.collection("follows").doc(cursor).get();
        if (cursorSnap.exists) {
          followsQuery = followsQuery.startAfter(cursorSnap);
        }
      }
      const snap = await followsQuery.limit(pageLimit + 1).get();
      hasMore = snap.docs.length > pageLimit;
      followDocs = hasMore ? snap.docs.slice(0, pageLimit) : snap.docs;
      nextCursor = hasMore && followDocs.length > 0 ? followDocs[followDocs.length - 1].id : null;
    } catch {
      const fallbackSnap = await db.collection("follows").where(field, "==", targetUid).limit(200).get();
      const sorted = [...fallbackSnap.docs].sort((a, b) => {
        const aMs = a.get("createdAt")?.toMillis?.() ?? 0;
        const bMs = b.get("createdAt")?.toMillis?.() ?? 0;
        return bMs - aMs;
      });
      const startIdx = cursor ? Math.max(0, sorted.findIndex((d) => d.id === cursor) + 1) : 0;
      const sliced = sorted.slice(startIdx, startIdx + pageLimit + 1);
      hasMore = sliced.length > pageLimit;
      followDocs = hasMore ? sliced.slice(0, pageLimit) : sliced;
      nextCursor = hasMore && followDocs.length > 0 ? followDocs[followDocs.length - 1].id : null;
    }

    const peerUids = [
      ...new Set(
        followDocs
          .map((d) => String(d.get(peerField) || ""))
          .filter((uid) => /^[A-Za-z0-9_-]{1,128}$/.test(uid)),
      ),
    ];

    if (peerUids.length === 0) {
      return NextResponse.json(
        { members: [], hasMore: false, nextCursor: null },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const userRefs = peerUids.map((uid) => db.collection("users").doc(uid));
    const blockRefs = peerUids.map((uid) => db.collection("userBlocks").doc(`${uid}_${decoded.uid}`));
    const [userSnaps, blockSnaps] = await Promise.all([
      db.getAll(...userRefs),
      db.getAll(...blockRefs),
    ]);

    const blockedSet = new Set(
      blockSnaps
        .map((snap, idx) => (snap.exists ? peerUids[idx] : ""))
        .filter(Boolean),
    );
    const activeUsersByUid = new Map<string, DocumentSnapshot>();
    const memberIdsToFetch: string[] = [];
    for (const userSnap of userSnaps) {
      if (!userSnap.exists || userSnap.get("status") !== "active") continue;
      if (userSnap.id !== decoded.uid && blockedSet.has(userSnap.id)) continue;
      const mid = String(userSnap.get("memberId") || "");
      if (!/^\d{6}$/.test(mid) || mid === "000000") continue;
      activeUsersByUid.set(userSnap.id, userSnap);
      memberIdsToFetch.push(mid);
    }

    const uniqueMemberIds = [...new Set(memberIdsToFetch)];
    const publicSnaps =
      uniqueMemberIds.length > 0
        ? await db.getAll(...uniqueMemberIds.map((mid) => db.collection("publicProfiles").doc(mid)))
        : [];
    const publicByMemberId = new Map<string, DocumentSnapshot>();
    for (const snap of publicSnaps) {
      if (snap.exists) publicByMemberId.set(snap.id, snap);
    }

    const resolvedMembers = await Promise.all(
      peerUids.map(async (uid) => {
        const userSnap = activeUsersByUid.get(uid);
        if (!userSnap) return null;
        const mid = String(userSnap.get("memberId") || "");
        const pub = publicByMemberId.get(mid);
        if (!pub) return null;
        if (uid !== decoded.uid && pub.get("profileVisibility") === "private") return null;

        const rawAvatar = typeof pub.get("avatarUrl") === "string" ? String(pub.get("avatarUrl")).trim() : "";
        const avatarPath = storagePathFromValue(rawAvatar);
        const fallbackAvatar =
          isSafeInlineImageDataUrl(rawAvatar) || (rawAvatar.startsWith("https://") && !rawAvatar.includes("storage.googleapis.com"))
            ? rawAvatar
            : null;
        const avatarUrl =
          avatarPath && avatarPath.startsWith(`avatars/${uid}/`)
            ? await signStoragePath(avatarPath)
            : fallbackAvatar;

        return {
          uid,
          memberId: mid,
          fullName: String(pub.get("fullName") || userSnap.get("fullName") || "STP Member"),
          username: String(pub.get("username") || userSnap.get("username") || "member"),
          rank: resolveEffectiveUserRank(userSnap.get("rank") ?? pub.get("rank"), userSnap.get("premiumExpiresAt")),
          studentVerified: pub.get("studentVerified") === true,
          avatarUrl,
        };
      }),
    );

    return NextResponse.json(
      {
        members: resolvedMembers.filter(Boolean),
        hasMore,
        nextCursor,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { message: "Không thể tải danh sách kết nối." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
}
