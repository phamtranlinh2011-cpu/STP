"use client";

import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  collection, deleteDoc, doc, getCountFromServer, getDoc, getDocs,
  limit, orderBy, query, serverTimestamp, setDoc, where, writeBatch,
  type DocumentData, type Query,
} from "firebase/firestore";
import {
  Award, Ban, CalendarDays, Check, ChevronRight, Clipboard, Crown, Eye, FileText, Flag, Hash, Heart, ImagePlus,
  Mail, MessageCircle, PencilLine, ShieldCheck, ThumbsUp, UserRound, Users, X,
} from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { PremiumTick } from "@/components/ui/rank-badge";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
import {
  ClientClaimConflictError,
  MemberAccountGateError,
  ensureClientMemberOnboarding,
  ensureVerifiedMemberActor,
} from "@/lib/firebase/onboarding";
import { isPermissionDeniedError, normalizeUserRank, type UserRank } from "@/lib/firebase/onboarding-helpers.mjs";
import { resolveEffectiveUserRank } from "@/lib/redeem-code.mjs";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";
import { formatDate, formatDateTime, initials } from "@/lib/utils";
import {
  encodeInlineProfileImage,
  isSafeInlineImageDataUrl,
  optimizeImageFile,
} from "@/lib/image-optimizer";

type Profile = {
  memberId: string; uid: string; fullName: string; username: string; bio: string; role: string; rank?: UserRank;
  emailVerified: boolean; studentVerified?: boolean; avatarUrl: string | null; coverUrl: string | null; avatarPath?: string | null; coverPath?: string | null;
  profileVisibility: "members" | "private"; createdAt: string | null;
};
type Stats = { followers: number; following: number; posts: number; comments: number; materials: number; likes: number };
type PostActivity = { id: string; title: string; content: string; category: string; imageUrl: string | null; createdAt: string | null };
type CommentActivity = { id: string; postId: string; content: string; createdAt: string | null };
type MaterialActivity = { id: string; title: string; summary: string; category: string; createdAt: string | null };
type Activity = { posts: PostActivity[]; comments: CommentActivity[]; materials: MaterialActivity[] };
type Tab = "overview" | "posts" | "comments" | "materials";
type ConnectionKind = "followers" | "following";
type ConnectionMember = {
  uid: string;
  memberId: string;
  fullName: string;
  username: string;
  rank: UserRank;
  studentVerified: boolean;
  avatarUrl: string | null;
};
const EMPTY_STATS: Stats = { followers: 0, following: 0, posts: 0, comments: 0, materials: 0, likes: 0 };
const EMPTY_ACTIVITY: Activity = { posts: [], comments: [], materials: [] };

export default function MemberProfilePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, accountReady, memberId: ownMemberId, locale, setAvatarUrl } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const rawId = typeof params?.id === "string" ? params.id.trim() : "";
  const isValidFormat = /^\d{6}$/.test(rawId) && rawId !== "000000";

  const [profile, setProfile] = useState<Profile | null>(null);
  const [stats, setStats] = useState<Stats>(EMPTY_STATS);
  const [activity, setActivity] = useState<Activity>(EMPTY_ACTIVITY);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [editing, setEditing] = useState(false);
  const [editFullName, setEditFullName] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editUsername, setEditUsername] = useState("");
  const [canEditUsername, setCanEditUsername] = useState(true);
  const [lookupId, setLookupId] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<"avatar" | "cover" | null>(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [blockConfirmOpen, setBlockConfirmOpen] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [copyDone, setCopyDone] = useState(false);
  const [connectionsOpen, setConnectionsOpen] = useState<ConnectionKind | null>(null);
  const [connections, setConnections] = useState<ConnectionMember[]>([]);
  const [connectionsLoading, setConnectionsLoading] = useState(false);
  const [connectionsLoadingMore, setConnectionsLoadingMore] = useState(false);
  const [connectionsError, setConnectionsError] = useState("");
  const [connectionsHasMore, setConnectionsHasMore] = useState(false);
  const [connectionsCursor, setConnectionsCursor] = useState<string | null>(null);
  const connectionsCloseRef = useRef<HTMLButtonElement | null>(null);

  const isSignedGcsUrl = (url: string) =>
    url.includes("storage.googleapis.com") && /[?&](X-Goog-Signature|GoogleAccessId)=/.test(url);

  const resolveFallbackMediaUrl = useCallback(async (raw: unknown, fallbackPath?: unknown): Promise<{ url: string | null; path: string | null }> => {
    const rawStr = typeof raw === "string" ? raw.trim() : "";
    if (isSafeInlineImageDataUrl(rawStr)) {
      return { url: rawStr, path: null };
    }
    const pathStr = typeof fallbackPath === "string" && fallbackPath.trim()
      ? fallbackPath.trim()
      : rawStr && !rawStr.startsWith("https://")
        ? rawStr
        : "";
    if (rawStr.startsWith("https://") && !isSignedGcsUrl(rawStr)) {
      return { url: rawStr, path: pathStr || null };
    }
    return { url: null, path: pathStr || null };
  }, []);

  const toIso = (val: unknown): string | null => {
    if (val && typeof val === "object" && "toDate" in val && typeof (val as { toDate?: unknown }).toDate === "function") {
      return (val as { toDate: () => Date }).toDate().toISOString();
    }
    return typeof val === "string" ? val : null;
  };

  const loadProfile = useCallback(async () => {
    await Promise.resolve();
    if (!accountReady) return;
    if (!isValidFormat || !user || !user.emailVerified) { setNotFound(!isValidFormat); setLoading(false); return; }
    setLoading(true); setNotFound(false); setLoadError(""); setFeedback(null);
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      setCanEditUsername(useServerApi);
      let response: Response | null = null;
      if (useServerApi) {
        const token = await user.getIdToken();
        response = await fetch(`/api/profile/${rawId}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      }
      if (response?.ok) {
        const data = await response.json() as { profile: Profile; stats: Stats; activity: Activity };
        setProfile(data.profile); setStats(data.stats); setActivity(data.activity);
        if (data.profile.uid === user.uid) {
          setAvatarUrl(data.profile.avatarUrl, data.profile.avatarPath || data.profile.avatarUrl);
        }
        setEditFullName(data.profile.fullName); setEditBio(data.profile.bio || ""); setEditUsername(data.profile.username || "");
      } else if (response?.status === 404) {
        setProfile(null); setNotFound(true);
      } else {
        if (!db) throw new Error("Profile service unavailable");
        const database = db;
        let snap = await getDoc(doc(database, "publicProfiles", rawId));
        if (!snap.exists() && rawId === ownMemberId) {
          await ensureClientMemberOnboarding(database, user).catch(() => null);
          snap = await getDoc(doc(database, "publicProfiles", rawId));
        }
        if (!snap.exists()) { setProfile(null); setNotFound(true); return; }
        const data = snap.data();
        const targetUid = String(data.uid || "");
        if (data.profileVisibility === "private" && targetUid !== user.uid) { setProfile(null); setNotFound(true); return; }

        const isOwn = targetUid === user.uid;
        const getOrderedDocs = async (orderedQuery: Query<DocumentData>, fallbackQuery: Query<DocumentData>) => {
          try {
            return await getDocs(orderedQuery);
          } catch {
            return await getDocs(fallbackQuery).catch(() => null);
          }
        };

        const [avatarResolved, coverResolved, ownUserSnap, postsSnap, materialsSnap, followersCount, followingCount, commentsSnap] = await Promise.all([
          resolveFallbackMediaUrl(data.avatarUrl),
          resolveFallbackMediaUrl(data.coverUrl),
          isOwn ? getDoc(doc(database, "users", user.uid)).catch(() => null) : Promise.resolve(null),
          getOrderedDocs(
            query(collection(database, "forumPosts"), where("authorId", "==", targetUid), where("status", "==", "published"), orderBy("createdAt", "desc"), limit(30)),
            query(collection(database, "forumPosts"), where("authorId", "==", targetUid), where("status", "==", "published"), limit(30)),
          ),
          getOrderedDocs(
            query(collection(database, "materials"), where("authorId", "==", targetUid), where("status", "==", "published"), orderBy("createdAt", "desc"), limit(30)),
            query(collection(database, "materials"), where("authorId", "==", targetUid), where("status", "==", "published"), limit(30)),
          ),
          getCountFromServer(query(collection(database, "follows"), where("followingUid", "==", targetUid))).then(s => s.data().count).catch(() => 0),
          getCountFromServer(query(collection(database, "follows"), where("followerUid", "==", targetUid))).then(s => s.data().count).catch(() => 0),
          getOrderedDocs(
            query(collection(database, "forumComments"), where("authorId", "==", targetUid), orderBy("createdAt", "desc"), limit(30)),
            query(collection(database, "forumComments"), where("authorId", "==", targetUid), limit(30)),
          ),
        ]);

        const postsList: Array<PostActivity & { reactionCount: number }> = (await Promise.all(
          (postsSnap?.docs || []).map(async (d) => {
            const pdata = d.data();
            const media = await resolveFallbackMediaUrl(pdata.imageUrl, pdata.imagePath);
            return {
              id: d.id,
              title: String(pdata.title || ""),
              content: String(pdata.content || ""),
              category: String(pdata.category || ""),
              imageUrl: media.url,
              createdAt: toIso(pdata.createdAt),
              reactionCount: Math.max(0, Number(pdata.reactionCount) || 0),
            };
          }),
        )).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));

        const commentsList: CommentActivity[] = (commentsSnap?.docs || [])
          .map(d => ({
            id: d.id,
            postId: String(d.data().postId || ""),
            content: String(d.data().content || ""),
            createdAt: toIso(d.data().createdAt),
          }))
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));

        const materialsList: MaterialActivity[] = (materialsSnap?.docs || [])
          .map(d => ({
            id: d.id,
            title: String(d.data().title || ""),
            summary: String(d.data().summary || ""),
            category: String(d.data().category || ""),
            createdAt: toIso(d.data().createdAt),
          }))
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));

        const postLikes = postsList.reduce((acc, item) => acc + item.reactionCount, 0);
        const ownLikes = ownUserSnap?.exists() ? Math.max(0, Number(ownUserSnap.data().receivedLikesCount) || 0) : 0;

        const fallback: Profile = {
          memberId: rawId,
          uid: targetUid,
          fullName: String(data.fullName || "STP Member"),
          username: String(data.username || "member"),
          bio: String(data.bio || ""),
          role: String(data.role || "member"),
          rank: ownUserSnap?.exists()
            ? resolveEffectiveUserRank(ownUserSnap.data().rank, ownUserSnap.data().premiumExpiresAt)
            : normalizeUserRank(data.rank),
          emailVerified: data.emailVerified === true,
          studentVerified: data.studentVerified === true,
          avatarUrl: avatarResolved.url,
          coverUrl: coverResolved.url,
          avatarPath: avatarResolved.path,
          coverPath: coverResolved.path,
          profileVisibility: data.profileVisibility === "private" ? "private" : "members",
          createdAt: toIso(data.createdAt),
        };
        setProfile(fallback);
        if (fallback.uid === user.uid) {
          setAvatarUrl(fallback.avatarUrl, fallback.avatarPath || fallback.avatarUrl);
        }
        setStats({
          followers: followersCount,
          following: followingCount,
          posts: postsList.length,
          comments: commentsList.length,
          materials: materialsList.length,
          likes: Math.max(postLikes, ownLikes),
        });
        setActivity({
          posts: postsList.map(({ id, title, content, category, imageUrl, createdAt }) => ({
            id,
            title,
            content,
            category,
            imageUrl,
            createdAt,
          })),
          comments: commentsList,
          materials: materialsList,
        });
        setEditFullName(fallback.fullName);
        setEditBio(fallback.bio);
        setEditUsername(fallback.username);
      }
    } catch {
      setProfile(null);
      setNotFound(false);
      setLoadError(isEnRef.current ? "Unable to load this profile. Check your connection and try again." : "Không thể tải hồ sơ thành viên. Hãy kiểm tra kết nối và thử lại.");
    } finally { setLoading(false); }
  }, [accountReady, isValidFormat, ownMemberId, rawId, user, resolveFallbackMediaUrl, setAvatarUrl]);

  useEffect(() => { Promise.resolve().then(() => { void loadProfile(); }); }, [loadProfile]);

  const isOwnProfile = Boolean(user && profile && profile.uid === user.uid);

  useEffect(() => {
    let active = true;
    async function loadFollowState() {
      if (!db || !user || !profile || user.uid === profile.uid) { if (active) { setIsFollowing(false); setBlockedByMe(false); } return; }
      try {
        const [followSnap, blockSnap] = await Promise.all([
          getDoc(doc(db, "follows", `${user.uid}_${profile.uid}`)),
          getDoc(doc(db, "userBlocks", `${user.uid}_${profile.uid}`)),
        ]);
        if (active) { setIsFollowing(followSnap.exists()); setBlockedByMe(blockSnap.exists()); }
      } catch { if (active) { setIsFollowing(false); setBlockedByMe(false); } }
    }
    void loadFollowState();
    return () => { active = false; };
  }, [user, profile]);

  async function toggleFollow() {
    if (!user || !profile || isOwnProfile || profile.uid === user.uid || followBusy) return;
    if (blockedByMe) {
      setFeedback({
        type: "error",
        text: isEn ? "Unblock this member before following." : "Bạn đang chặn thành viên này. Hãy bỏ chặn trước khi theo dõi.",
      });
      return;
    }
    setFollowBusy(true);
    setFeedback(null);
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      if (useServerApi) {
        const token = await user.getIdToken();
        response = await fetch("/api/social/follow", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ targetUid: profile.uid }),
          cache: "no-store",
        });
      }
      let nextFollowing: boolean;
      if ((!response || response.status === 503) && db) {
        const followRef = doc(db, "follows", `${user.uid}_${profile.uid}`);
        const existingSnap = await getDoc(followRef);
        if (existingSnap.exists()) {
          await deleteDoc(followRef);
          nextFollowing = false;
        } else {
          await setDoc(followRef, {
            followerUid: user.uid,
            followingUid: profile.uid,
            createdAt: serverTimestamp(),
          });
          nextFollowing = true;
        }
      } else if (response) {
        const result = await response.json() as { following?: boolean; message?: string };
        if (!response.ok || typeof result.following !== "boolean") throw new Error(result.message || "Follow failed");
        nextFollowing = result.following;
      } else {
        throw new Error(isEn ? "Unable to update follow status." : "Không thể cập nhật trạng thái theo dõi.");
      }
      setIsFollowing(nextFollowing);
      setStats(current => ({ ...current, followers: Math.max(0, current.followers + (nextFollowing ? 1 : -1)) }));
    } catch (error) {
      const message = error instanceof Error && error.message && error.message !== "Follow failed"
        ? error.message
        : (isEn ? "Unable to update follow status." : "Không thể cập nhật trạng thái theo dõi.");
      setFeedback({ type: "error", text: message });
    }
    finally { setFollowBusy(false); }
  }

  function requestToggleBlock() {
    if (!user || !profile || isOwnProfile || profile.uid === user.uid || blockBusy) return;
    setBlockConfirmOpen(true);
  }

  async function executeToggleBlock() {
    if (!user || !profile || isOwnProfile || profile.uid === user.uid || blockBusy) return;
    const nextBlocked = !blockedByMe;
    setBlockBusy(true);
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      if (useServerApi) {
        const token = await user.getIdToken();
        response = await fetch("/api/social/block", {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ targetUid: profile.uid, blocked: nextBlocked }), cache: "no-store",
        });
      }
      let resolvedBlocked: boolean;
      if ((!response || response.status === 503) && db) {
        const blockRef = doc(db, "userBlocks", `${user.uid}_${profile.uid}`);
        const followRef = doc(db, "follows", `${user.uid}_${profile.uid}`);
        if (nextBlocked) {
          const followSnap = await getDoc(followRef).catch(() => null);
          const batch = writeBatch(db);
          batch.set(blockRef, {
            blockerUid: user.uid,
            blockedUid: profile.uid,
            createdAt: serverTimestamp(),
          });
          if (followSnap?.exists()) {
            batch.delete(followRef);
          }
          await batch.commit();
        } else {
          await deleteDoc(blockRef);
        }
        resolvedBlocked = nextBlocked;
      } else if (response) {
        const result = await response.json() as { blocked?: boolean; message?: string };
        if (!response.ok || typeof result.blocked !== "boolean") throw new Error(result.message || "Block update failed");
        resolvedBlocked = result.blocked;
      } else {
        throw new Error(isEn ? "Unable to update block status." : "Không thể cập nhật trạng thái chặn.");
      }
      setBlockedByMe(resolvedBlocked);
      if (resolvedBlocked) setIsFollowing(false);
      setBlockConfirmOpen(false);
      await loadProfile();
      setFeedback({ type: "success", text: resolvedBlocked ? (isEn ? "Member blocked." : "Đã chặn thành viên.") : (isEn ? "Member unblocked." : "Đã bỏ chặn thành viên.") });
    } catch (error) {
      setBlockConfirmOpen(false);
      setFeedback({ type: "error", text: error instanceof Error && error.message ? error.message : (isEn ? "Unable to update block status." : "Không thể cập nhật trạng thái chặn.") });
    } finally { setBlockBusy(false); }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOwnProfile || !user || !profile) return;
    const cleanName = editFullName.trim().replace(/\s+/g, " ").slice(0, 60);
    const cleanBio = editBio.trim().slice(0, 500);
    const cleanUsername = editUsername.trim().toLowerCase();
    if (cleanName.length < 2) { setFeedback({ type: "error", text: isEn ? "Name must contain at least 2 characters." : "Tên hiển thị cần ít nhất 2 ký tự." }); return; }
    if (!/^[a-z0-9_.]{3,20}$/.test(cleanUsername)) { setFeedback({ type: "error", text: isEn ? "Username must use 3–20 lowercase letters, numbers, dots or underscores." : "Username cần 3–20 ký tự chữ thường, số, dấu chấm hoặc gạch dưới." }); return; }
    setSaving(true); setFeedback(null);
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      if (useServerApi) {
        const token = await user.getIdToken();
        response = await fetch("/api/profile/update", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ fullName: cleanName, username: cleanUsername, bio: cleanBio }),
          cache: "no-store",
        });
      }
      if ((!response || response.status === 503) && db) {
        if (cleanUsername !== profile.username) {
          throw new Error(
            isEn
              ? "Changing username requires server Admin configuration. You can still update your display name and bio."
              : "Đổi username cần dịch vụ máy chủ để kiểm tra trùng lặp. Bạn hãy giữ nguyên username để lưu tên hiển thị và giới thiệu.",
          );
        }
        const actor = await ensureVerifiedMemberActor(db, user, isEn, { requireMemberId: false });
        const targetMemberId = actor.memberId || profile.memberId;
        const batch = writeBatch(db);
        batch.update(doc(db, "users", user.uid), {
          fullName: cleanName,
          bio: cleanBio,
          updatedAt: serverTimestamp(),
        });
        if (/^[0-9]{6}$/.test(targetMemberId) && targetMemberId !== "000000") {
          const publicSnap = await getDoc(doc(db, "publicProfiles", targetMemberId)).catch(() => null);
          if (publicSnap?.exists() && publicSnap.data()?.uid === user.uid) {
            batch.update(doc(db, "publicProfiles", targetMemberId), {
              fullName: cleanName,
              bio: cleanBio,
              updatedAt: serverTimestamp(),
            });
          }
        }
        await batch.commit();
        setProfile(current => current ? { ...current, fullName: cleanName, bio: cleanBio } : current);
        setEditing(false);
        setFeedback({ type: "success", text: isEn ? "Profile updated." : "Đã cập nhật hồ sơ thành công." });
        return;
      }
      if (!response) throw new Error(isEn ? "Could not save profile changes." : "Không thể lưu thay đổi hồ sơ.");
      const result = await response.json() as { message?: string; fullName?: string; username?: string; bio?: string };
      if (!response.ok) throw new Error(result.message || "Profile update failed");
      setProfile(current => current ? { ...current, fullName: cleanName, username: cleanUsername, bio: cleanBio } : current);
      setEditing(false);
      setFeedback({ type: "success", text: isEn ? "Profile updated." : "Đã cập nhật hồ sơ thành công." });
    } catch (error) {
      setFeedback({ type: "error", text: error instanceof Error && error.message ? error.message : (isEn ? "Could not save profile changes." : "Không thể lưu thay đổi hồ sơ.") });
    } finally { setSaving(false); }
  }

  async function uploadProfileImage(kind: "avatar" | "cover", event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] || null;
    event.target.value = "";
    if (!file || !user || !db || !profile || !isOwnProfile) return;
    const normalizedType = file.type.toLowerCase();
    if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(normalizedType)) {
      setFeedback({ type: "error", text: isEn ? "Use JPG, PNG or WebP." : "Chỉ hỗ trợ JPG, PNG hoặc WebP." });
      return;
    }
    const maxSize = kind === "avatar" ? 3 * 1024 * 1024 : 4 * 1024 * 1024;
    if (file.size > maxSize) {
      setFeedback({
        type: "error",
        text: kind === "avatar"
          ? (isEn ? "Avatar must be 3 MB or smaller." : "Ảnh đại diện tối đa 3 MB.")
          : (isEn ? "Cover must be 4 MB or smaller." : "Ảnh bìa tối đa 4 MB."),
      });
      return;
    }
    setUploading(kind);
    setFeedback(null);
    try {
      const actor = await ensureVerifiedMemberActor(db, user, isEn);
      const targetMemberId = actor.memberId || profile.memberId;
      const useServerApi = await isFirebaseAdminAvailable();
      const optimizedFile = await optimizeImageFile(file, kind === "avatar" ? 1024 : 1920, 0.84);
      const token = useServerApi ? await user.getIdToken() : "";
      let uploadResponse: Response | null = null;
      if (useServerApi) {
        const form = new FormData();
        form.append("purpose", kind);
        form.append("file", optimizedFile);
        uploadResponse = await fetch("/api/media/upload", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: form,
          cache: "no-store",
        });
      }
      const field = kind === "avatar" ? "avatarUrl" : "coverUrl";
      const pathField = kind === "avatar" ? "avatarPath" : "coverPath";
      const previousPath = profile[pathField] || null;

      if (!uploadResponse || uploadResponse.status === 503) {
        const finalUrl = await encodeInlineProfileImage(file, kind);
        const batch = writeBatch(db);
        batch.update(doc(db, "users", user.uid), { [field]: finalUrl, updatedAt: serverTimestamp() });
        batch.update(doc(db, "publicProfiles", targetMemberId), { [field]: finalUrl, updatedAt: serverTimestamp() });
        await batch.commit();

        setProfile(current => current ? { ...current, [field]: finalUrl, [pathField]: null } : current);
        if (kind === "avatar") {
          setAvatarUrl(finalUrl, finalUrl);
        }
        setFeedback({
          type: "success",
          text: kind === "avatar"
            ? (isEn ? "Avatar updated." : "Đã cập nhật ảnh đại diện.")
            : (isEn ? "Cover image updated." : "Đã cập nhật ảnh bìa."),
        });
        return;
      }

      const uploadResult = await uploadResponse.json() as { path?: string; signedUrl?: string; message?: string };
      if (!uploadResponse.ok || !uploadResult.path || !uploadResult.signedUrl) {
        throw new Error(uploadResult.message || (isEn ? "Image upload failed." : "Không thể tải ảnh lên."));
      }
      const batch = writeBatch(db);
      batch.update(doc(db, "users", user.uid), { [field]: uploadResult.path, updatedAt: serverTimestamp() });
      batch.update(doc(db, "publicProfiles", targetMemberId), { [field]: uploadResult.path, updatedAt: serverTimestamp() });
      await batch.commit();
      if (previousPath && previousPath !== uploadResult.path && !isSafeInlineImageDataUrl(previousPath)) {
        try {
          await fetch("/api/media/upload", {
            method: "DELETE",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ path: previousPath }),
            cache: "no-store",
          });
        } catch { /* old media cleanup is best effort */ }
      }
      setProfile(current => current ? { ...current, [field]: uploadResult.signedUrl!, [pathField]: uploadResult.path! } : current);
      if (kind === "avatar") {
        setAvatarUrl(uploadResult.signedUrl!, uploadResult.path!);
      }
      setFeedback({
        type: "success",
        text: kind === "avatar"
          ? (isEn ? "Avatar updated." : "Đã cập nhật ảnh đại diện.")
          : (isEn ? "Cover image updated." : "Đã cập nhật ảnh bìa."),
      });
    } catch (err) {
      if (err instanceof MemberAccountGateError || err instanceof ClientClaimConflictError) {
        setFeedback({ type: "error", text: err.message });
      } else if (isPermissionDeniedError(err)) {
        logFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
        setFeedback({
          type: "error",
          text: isEn
            ? "Permission denied saving profile image. Ensure your email is verified and profile activation succeeded."
            : "Firestore từ chối quyền lưu ảnh hồ sơ. Hãy đảm bảo tài khoản đã xác minh email và kích hoạt thành công.",
        });
      } else {
        setFeedback({
          type: "error",
          text: err instanceof Error && err.message
            ? err.message
            : (isEn ? "Could not update profile image. Please try another image." : "Không thể cập nhật ảnh hồ sơ. Vui lòng thử lại với ảnh khác."),
        });
      }
    } finally {
      setUploading(null);
    }
  }

  async function reportProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !user || !profile || isOwnProfile || profile.uid === user.uid) return;
    const reason = reportReason.trim().slice(0, 1000);
    if (reason.length < 5) return;
    setReportBusy(true);
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      if (!useServerApi) {
        throw new Error(
          isEn
            ? "The server reporting service is not configured yet. Please contact an administrator."
            : "Dịch vụ gửi báo cáo qua máy chủ chưa được cấu hình. Vui lòng liên hệ quản trị viên.",
        );
      }
      const token = await user.getIdToken();
      const response = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ targetId: profile.uid, targetType: "profile", reason }),
        cache: "no-store",
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new Error(payload?.message || (isEn ? "Unable to submit report." : "Không thể gửi báo cáo."));
      }
      setReportOpen(false); setReportReason("");
      setFeedback({ type: "success", text: isEn ? "Profile report submitted." : "Đã gửi báo cáo hồ sơ." });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof MemberAccountGateError || err instanceof ClientClaimConflictError
          ? err.message
          : (err instanceof Error && err.message ? err.message : (isEn ? "Unable to submit report." : "Không thể gửi báo cáo.")),
      });
    }
    finally { setReportBusy(false); }
  }

  async function copyProfileLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/profile/${rawId}`);
      setCopyDone(true); window.setTimeout(() => setCopyDone(false), 1800);
    } catch { setFeedback({ type: "error", text: isEn ? "Could not copy the link." : "Không thể sao chép liên kết." }); }
  }

  function handleLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = lookupId.replace(/\D/g, "").slice(0, 6);
    if (!cleaned) return;
    const padded = cleaned.padStart(6, "0");
    if (padded !== "000000") router.push(`/profile/${padded}`);
    setLookupId("");
  }

  const achievements = useMemo(() => [
    { id: "first-post", title: isEn ? "First post" : "Bài viết đầu tiên", description: isEn ? "Published a Forum post" : "Đã đăng bài viết trên Forum", unlocked: stats.posts >= 1 },
    { id: "five-posts", title: isEn ? "Community voice" : "Tiếng nói cộng đồng", description: isEn ? "Published 5 Forum posts" : "Đã đăng 5 bài viết Forum", unlocked: stats.posts >= 5 },
    { id: "five-comments", title: isEn ? "Active discussion" : "Thảo luận tích cực", description: isEn ? "Added 5 comments" : "Đã viết 5 bình luận", unlocked: stats.comments >= 5 },
    { id: "five-followers", title: isEn ? "Known member" : "Thành viên được quan tâm", description: isEn ? "Reached 5 followers" : "Đạt 5 người theo dõi", unlocked: stats.followers >= 5 },
  ], [stats, isEn]);

  const fetchConnections = useCallback(async (kind: ConnectionKind, cursor?: string | null) => {
    if (!user || !profile) return;
    const isMore = Boolean(cursor);
    if (isMore) setConnectionsLoadingMore(true);
    else {
      setConnectionsLoading(true);
      setConnections([]);
      setConnectionsHasMore(false);
      setConnectionsCursor(null);
    }
    setConnectionsError("");
    try {
      const hasServer = await isFirebaseAdminAvailable();
      if (!hasServer) {
        throw new Error(
          isEnRef.current
            ? "Follower and following lists require server Admin configuration."
            : "Danh sách chi tiết người theo dõi/đang theo dõi yêu cầu dịch vụ máy chủ hoạt động.",
        );
      }
      const token = await user.getIdToken();
      const qs = new URLSearchParams({ memberId: profile.memberId, kind, limit: "24" });
      if (cursor) qs.set("cursor", cursor);
      const response = await fetch(`/api/social/connections?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const payload = await response.json().catch(() => ({})) as {
        members?: ConnectionMember[];
        hasMore?: boolean;
        nextCursor?: string | null;
        message?: string;
      };
      if (!response.ok) {
        throw new Error(payload.message || (isEnRef.current ? "Unable to load member list." : "Không thể tải danh sách thành viên."));
      }
      const nextRows = Array.isArray(payload.members) ? payload.members : [];
      setConnections(current => {
        if (!isMore) return nextRows;
        const seen = new Set(current.map(entry => entry.uid));
        return [...current, ...nextRows.filter(entry => !seen.has(entry.uid))];
      });
      setConnectionsHasMore(Boolean(payload.hasMore && payload.nextCursor));
      setConnectionsCursor(typeof payload.nextCursor === "string" ? payload.nextCursor : null);
    } catch (err) {
      setConnectionsError(
        err instanceof Error && err.message
          ? err.message
          : (isEnRef.current ? "Unable to load member list." : "Không thể tải danh sách thành viên."),
      );
    } finally {
      setConnectionsLoading(false);
      setConnectionsLoadingMore(false);
    }
  }, [user, profile]);

  const openConnections = useCallback((kind: ConnectionKind) => {
    setConnectionsOpen(kind);
    void fetchConnections(kind, null);
  }, [fetchConnections]);

  useEffect(() => {
    if (!connectionsOpen) return;
    const frame = window.requestAnimationFrame(() => connectionsCloseRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConnectionsOpen(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [connectionsOpen]);

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "overview", label: isEn ? "Overview" : "Tổng quan" },
    { key: "posts", label: isEn ? "Posts" : "Bài viết", count: stats.posts },
    { key: "comments", label: isEn ? "Comments" : "Bình luận", count: stats.comments },
    { key: "materials", label: isEn ? "Materials" : "Tài liệu", count: stats.materials },
  ];

  return <>
    <PageHeading eyebrow={isOwnProfile ? "YOUR SPACE" : "MEMBER PROFILE"} title={isOwnProfile ? (isEn ? "My profile" : "Trang cá nhân") : `${isEn ? "Member profile" : "Hồ sơ thành viên"} #${rawId}`} description={isOwnProfile ? (isEn ? "Your public profile and community activity." : "Hồ sơ công khai và hoạt động cộng đồng của bạn.") : (isEn ? "Public information shared by this STP member." : "Thông tin công khai do thành viên STP chia sẻ.")} action={<form onSubmit={handleLookup} className="profile-lookup" role="search"><input className="search-input" value={lookupId} onChange={e => setLookupId(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder={isEn ? "Member ID" : "Tìm mã thành viên"} aria-label={isEn ? "Find member by 6-digit ID" : "Tìm mã thành viên 6 chữ số"} inputMode="numeric" maxLength={6}/><button type="submit" className="btn btn-outline">{isEn ? "View" : "Xem"}</button></form>}/>

    {loading ? <LoadingSkeleton rows={6} label={isEn ? "Loading member profile" : "Đang tải hồ sơ thành viên"}/> : loadError ? <ErrorState title={isEn ? "Profile could not be loaded" : "Không thể tải hồ sơ"} description={loadError} retry={() => void loadProfile()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : notFound || !profile ? <section className="card"><EmptyState icon={UserRound} title={isEn ? "Profile not found" : "Không tìm thấy hồ sơ thành viên"} description={isEn ? "The profile may not exist or is private." : "Hồ sơ không tồn tại hoặc đang ở chế độ riêng tư."}/>{ownMemberId && <div className="profile-center-action"><Link href={`/profile/${ownMemberId}`} className="btn btn-primary">{isEn ? "View my profile" : "Về hồ sơ của tôi"}</Link></div>}</section> : <>
      {feedback && <div className={`alert ${feedback.type === "success" ? "success" : ""}`} role="status">{feedback.text}</div>}
      <section className="card profile-hero-card">
        <div className="profile-cover" style={profile.coverUrl ? { backgroundImage: `linear-gradient(180deg,rgba(7,20,42,.06),rgba(7,20,42,.35)),url("${profile.coverUrl}")` } : undefined}>
          {isOwnProfile && <label className="profile-cover-edit"><ImagePlus size={14} aria-hidden="true"/>{uploading === "cover" ? (isEn ? "Uploading..." : "Đang tải...") : (isEn ? "Change cover" : "Đổi ảnh bìa")}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" aria-label={isEn ? "Upload cover image" : "Tải ảnh bìa"} disabled={Boolean(uploading)} onChange={event => void uploadProfileImage("cover", event)}/></label>}
        </div>
        <div className="profile-hero-body">
          <div className="profile-avatar-wrap">
            {profile.avatarUrl ? <Image src={profile.avatarUrl} alt={profile.fullName} width={112} height={112} sizes="112px" loading="eager" decoding="async" unoptimized className="profile-avatar-image"/> : <div className="profile-avatar">{initials(profile.fullName)}</div>}
            {isOwnProfile && <label className="profile-avatar-edit" title={isEn ? "Change avatar" : "Đổi ảnh đại diện"}><ImagePlus size={15} aria-hidden="true"/><input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" aria-label={isEn ? "Upload avatar image" : "Tải ảnh đại diện"} disabled={Boolean(uploading)} onChange={event => void uploadProfileImage("avatar", event)}/></label>}
          </div>
          <div className="profile-identity"><div className="profile-name-line"><h2>{profile.fullName}</h2>{profile.rank === "premium" && <PremiumTick isEn={isEn} size={18} />}<span className="badge badge-blue"><Hash size={11} aria-hidden="true"/>{profile.memberId}</span>{profile.studentVerified ? <span className="badge badge-green" title={isEn ? "Student ID verified by STP administration" : "Mã sinh viên đã được đối chiếu xác minh"}><ShieldCheck size={12} aria-hidden="true"/>{isEn ? "Verified student" : "Đã xác minh sinh viên"}</span> : profile.emailVerified ? <span className="badge" title={isEn ? "Email verified; student ID is self-declared unless verified by an admin" : "Email đã xác minh; mã sinh viên do thành viên tự khai báo"}><Mail size={12} aria-hidden="true"/>{isEn ? "Email verified" : "Đã xác minh email"}</span> : null}</div><p>@{profile.username}</p><span className="profile-role-label">{profile.role === "admin" || profile.role === "super_admin" ? (isEn ? "Administrator" : "Quản trị viên") : (isEn ? "STP member" : "Thành viên STP")}</span></div>
          <div className="profile-hero-actions">
            {!isOwnProfile && user && profile.uid !== user.uid && <button type="button" className={`btn ${isFollowing ? "btn-outline" : "btn-primary"}`} disabled={followBusy || blockedByMe} title={blockedByMe ? (isEn ? "Unblock this member before following." : "Hãy bỏ chặn trước khi theo dõi.") : undefined} aria-pressed={isFollowing} onClick={() => void toggleFollow()}>{followBusy ? (isEn ? "Updating..." : "Đang cập nhật...") : isFollowing ? (isEn ? "Following" : "Đang theo dõi") : (isEn ? "Follow" : "Theo dõi")}</button>}
            {isOwnProfile && <button type="button" className="btn btn-outline" aria-expanded={editing} onClick={() => { setEditFullName(profile.fullName); setEditBio(profile.bio); setEditUsername(profile.username); setEditing(value => !value); }}><PencilLine size={14} aria-hidden="true"/>{isEn ? "Edit profile" : "Chỉnh sửa hồ sơ"}</button>}
            <button type="button" className="btn btn-outline" onClick={() => void copyProfileLink()}><Clipboard size={14} aria-hidden="true"/>{copyDone ? (isEn ? "Copied" : "Đã sao chép") : (isEn ? "Share" : "Chia sẻ")}</button>
            {!isOwnProfile && user && profile.uid !== user.uid && <><button type="button" className="profile-more-btn" title={isEn ? "Report profile" : "Báo cáo hồ sơ"} aria-label={isEn ? "Report profile" : "Báo cáo hồ sơ"} aria-expanded={reportOpen} onClick={() => setReportOpen(value => !value)}><Flag size={16} aria-hidden="true"/></button><button type="button" className="profile-more-btn" title={blockedByMe ? (isEn ? "Unblock member" : "Bỏ chặn thành viên") : (isEn ? "Block member" : "Chặn thành viên")} aria-label={blockedByMe ? (isEn ? "Unblock member" : "Bỏ chặn thành viên") : (isEn ? "Block member" : "Chặn thành viên")} aria-pressed={blockedByMe} disabled={blockBusy} onClick={requestToggleBlock}><Ban size={16} aria-hidden="true"/></button></>}
          </div>
        </div>
        {isOwnProfile && editing && <form className="profile-edit-form" onSubmit={event => void saveProfile(event)}><div className="field"><label htmlFor="profile-edit-name">{isEn ? "Display name" : "Tên hiển thị"}</label><input id="profile-edit-name" value={editFullName} onChange={event => setEditFullName(event.target.value)} required maxLength={60}/></div><div className="field"><label htmlFor="profile-edit-username">{isEn ? "Username" : "Tên người dùng"}</label><input id="profile-edit-username" value={editUsername} disabled={!canEditUsername} onChange={event => setEditUsername(event.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, "").slice(0, 20))} minLength={3} maxLength={20} required/><small className="settings-hint">{!canEditUsername ? (isEn ? "Changing username requires server Admin uniqueness checks. Display name and bio can be saved directly." : "Đổi username cần máy chủ Admin để kiểm tra trùng lặp. Bạn vẫn có thể lưu tên hiển thị và giới thiệu bình thường.") : (isEn ? "3–20 lowercase letters, numbers, dots or underscores. Must be unique." : "3–20 ký tự chữ thường, số, dấu chấm hoặc gạch dưới. Username phải duy nhất.")}</small></div><div className="field"><label htmlFor="profile-edit-bio">{isEn ? "About you" : "Giới thiệu"}</label><textarea id="profile-edit-bio" rows={3} maxLength={500} value={editBio} onChange={event => setEditBio(event.target.value)} placeholder={isEn ? "Tell the community about yourself..." : "Viết vài dòng giới thiệu về bạn..."}/></div><div className="toolbar"><button type="submit" className="btn btn-primary" disabled={saving}><Check size={14} aria-hidden="true"/>{saving ? (isEn ? "Saving..." : "Đang lưu...") : (isEn ? "Save" : "Lưu thay đổi")}</button><button type="button" className="btn btn-outline" onClick={() => setEditing(false)}><X size={14} aria-hidden="true"/>{isEn ? "Cancel" : "Hủy"}</button></div></form>}
        {reportOpen && !isOwnProfile && profile.uid !== user?.uid && <form className="profile-report-form" onSubmit={event => void reportProfile(event)}><label htmlFor="profile-report-reason">{isEn ? "Why are you reporting this profile?" : "Lý do báo cáo hồ sơ"}</label><textarea id="profile-report-reason" rows={3} minLength={5} maxLength={1000} value={reportReason} onChange={event => setReportReason(event.target.value)} required/><div className="toolbar"><button className="btn btn-danger" type="submit" disabled={reportBusy || reportReason.trim().length < 5}>{reportBusy ? (isEn ? "Sending..." : "Đang gửi...") : (isEn ? "Submit report" : "Gửi báo cáo")}</button><button className="btn btn-outline" type="button" onClick={() => setReportOpen(false)}>{isEn ? "Cancel" : "Hủy"}</button></div></form>}
      </section>

      <section className="profile-stats-grid">
        <button
          type="button"
          className="card profile-stat-card profile-stat-trigger"
          onClick={() => openConnections("followers")}
        >
          <span>
            <span className="profile-stat-trigger-label"><Users size={18} aria-hidden="true"/>{isEn ? "Followers" : "Người theo dõi"}</span>
            <ChevronRight size={14} aria-hidden="true" />
          </span>
          <strong>{stats.followers.toLocaleString(isEn ? "en-US" : "vi-VN")}</strong>
        </button>
        <button
          type="button"
          className="card profile-stat-card profile-stat-trigger"
          onClick={() => openConnections("following")}
        >
          <span>
            <span className="profile-stat-trigger-label"><UserRound size={18} aria-hidden="true"/>{isEn ? "Following" : "Đang theo dõi"}</span>
            <ChevronRight size={14} aria-hidden="true" />
          </span>
          <strong>{stats.following.toLocaleString(isEn ? "en-US" : "vi-VN")}</strong>
        </button>
        {[{label:isEn?"Forum posts":"Bài viết Forum",value:stats.posts,icon:<ThumbsUp size={18} aria-hidden="true"/>},{label:isEn?"Likes received":"Lượt thích nhận được",value:stats.likes,icon:<Heart size={18} aria-hidden="true"/>},{label:isEn?"Comments":"Bình luận",value:stats.comments,icon:<MessageCircle size={18} aria-hidden="true"/>},{label:isEn?"Materials":"Tài liệu",value:stats.materials,icon:<FileText size={18} aria-hidden="true"/>}].map(item => <div className="card profile-stat-card" key={item.label}><span>{item.icon}{item.label}</span><strong>{item.value.toLocaleString(isEn ? "en-US" : "vi-VN")}</strong></div>)}
      </section>

      <div className="profile-tabs" role="tablist" aria-label={isEn ? "Profile sections" : "Các mục hồ sơ"}>{tabs.map(tab => <button type="button" role="tab" aria-selected={activeTab === tab.key} key={tab.key} className={activeTab === tab.key ? "active" : ""} onClick={() => setActiveTab(tab.key)}>{tab.label}{tab.count !== undefined && <span>{tab.count}</span>}</button>)}</div>

      {activeTab === "overview" && <div className="grid two-col profile-lower-grid"><section className="card card-pad"><div className="panel-head"><h2 className="section-title">{isEn ? "About" : "Giới thiệu"}</h2><UserRound size={18} aria-hidden="true"/></div><p className="profile-bio">{profile.bio || (isOwnProfile ? (isEn ? "Add a short introduction to help other members know you." : "Bạn chưa thêm phần giới thiệu. Hãy chia sẻ đôi điều về bản thân.") : (isEn ? "No introduction yet." : "Thành viên chưa thêm phần giới thiệu."))}</p><div className="profile-detail-list"><div><Hash size={15} aria-hidden="true"/><span>{isEn ? "Member ID" : "Mã thành viên"}</span><strong>#{profile.memberId}</strong></div><div><Crown size={15} aria-hidden="true"/><span>{isEn ? "Account" : "Tài khoản"}</span><strong className={profile.rank === "premium" ? "profile-rank-premium" : undefined}>{profile.rank === "premium" ? "Premium" : "Free"}</strong></div><div><CalendarDays size={15} aria-hidden="true"/><span>{isEn ? "Joined" : "Ngày tham gia"}</span><strong>{profile.createdAt ? formatDate(profile.createdAt) : "—"}</strong></div><div><Eye size={15} aria-hidden="true"/><span>{isEn ? "Visibility" : "Hiển thị"}</span><strong>{isOwnProfile && profile.profileVisibility === "private" ? (isEn ? "Only me" : "Chỉ mình tôi") : (isEn ? "STP members" : "Thành viên STP")}</strong></div>{isOwnProfile && <div><Mail size={15} aria-hidden="true"/><span>Email</span><strong>{user?.email || "—"}</strong></div>}</div>{isOwnProfile && <div className="profile-about-links"><Link href="/settings" className="text-link">{isEn ? "Privacy and account settings" : "Cài đặt tài khoản và quyền riêng tư"}</Link>{profile.rank !== "premium" && <Link href="/upgrade" className="text-link">{isEn ? "Upgrade to Premium" : "Nâng cấp Premium"}</Link>}</div>}</section>
        <section className="card card-pad"><div className="panel-head"><h2 className="section-title">{isEn ? "Achievements" : "Thành tích"}</h2><Award size={18} aria-hidden="true"/></div><div className="profile-achievement-grid">{achievements.map(item => <div key={item.id} className={`profile-achievement ${item.unlocked ? "unlocked" : "locked"}`}><span aria-hidden="true"><Award size={18}/></span><div><strong>{item.title}</strong><p>{item.description}</p></div><small>{item.unlocked ? (isEn ? "Unlocked" : "Đã đạt") : (isEn ? "In progress" : "Chưa đạt")}</small></div>)}</div><p className="settings-hint">{isEn ? "Achievements are based on published activity and community contributions, not official university training points." : "Thành tích dựa trên hoạt động đã công khai và đóng góp cộng đồng, không phải điểm rèn luyện chính thức của trường."}</p></section></div>}

      {activeTab === "posts" && <ActivityList emptyTitle={isEn ? "No published posts" : "Chưa có bài viết công khai"} items={activity.posts} render={item => <Link href={`/forum?post=${item.id}`} className="profile-activity-card" key={item.id}><div className="profile-activity-meta"><span>{item.category || "Forum"}</span><time>{item.createdAt ? formatDateTime(item.createdAt, isEn ? "en-US" : "vi-VN") : ""}</time></div><strong>{item.title}</strong><p>{item.content}</p>{item.imageUrl && <span className="profile-activity-image-label">{isEn ? "Includes an image" : "Có ảnh đính kèm"}</span>}</Link>}/>}
      {activeTab === "comments" && <ActivityList emptyTitle={isEn ? "No comments yet" : "Chưa có bình luận"} items={activity.comments} render={item => <Link href={`/forum?post=${item.postId}`} className="profile-activity-card" key={item.id}><div className="profile-activity-meta"><span>{isEn ? "Forum comment" : "Bình luận Forum"}</span><time>{item.createdAt ? formatDateTime(item.createdAt, isEn ? "en-US" : "vi-VN") : ""}</time></div><p>{item.content}</p></Link>}/>}
      {activeTab === "materials" && <ActivityList emptyTitle={isEn ? "No public materials" : "Chưa có tài liệu được duyệt"} items={activity.materials} render={item => <Link href={`/materials?q=${encodeURIComponent(item.title)}`} className="profile-activity-card" key={item.id}><div className="profile-activity-meta"><span>{item.category}</span><time>{item.createdAt ? formatDateTime(item.createdAt, isEn ? "en-US" : "vi-VN") : ""}</time></div><strong>{item.title}</strong><p>{item.summary}</p></Link>}/>}
    </>}
    <ConfirmModal
      open={blockConfirmOpen}
      eyebrow={isEn ? "MEMBER SAFETY" : "AN TOÀN THÀNH VIÊN"}
      title={!blockedByMe ? (isEn ? "Block this member?" : "Chặn thành viên này?") : (isEn ? "Unblock this member?" : "Bỏ chặn thành viên này?")}
      description={!blockedByMe
        ? (isEn ? "Block this member? You will both lose the ability to follow each other." : "Chặn thành viên này? Hai bên sẽ bị hủy theo dõi lẫn nhau.")
        : (isEn ? "Unblock this member? They will be able to interact normally again." : "Bỏ chặn thành viên này? Hai bên có thể tương tác bình thường trở lại.")}
      confirmLabel={blockBusy
        ? (isEn ? "Updating..." : "Đang cập nhật...")
        : (!blockedByMe ? (isEn ? "Block member" : "Chặn thành viên") : (isEn ? "Unblock" : "Bỏ chặn"))}
      cancelLabel={isEn ? "Cancel" : "Hủy"}
      tone={!blockedByMe ? "danger" : "primary"}
      busy={blockBusy}
      onConfirm={() => void executeToggleBlock()}
      onClose={() => { if (!blockBusy) setBlockConfirmOpen(false); }}
    />
    {connectionsOpen && profile && (
      <div
        className="forum-modal-backdrop"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) setConnectionsOpen(null);
        }}
      >
        <section
          className="forum-composer-modal connections-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-connections-title"
        >
          <div className="forum-composer-head">
            <div>
              <span className="eyebrow">#{profile.memberId}</span>
              <h2 id="profile-connections-title">
                {connectionsOpen === "followers"
                  ? (isEn ? "Followers" : "Người theo dõi")
                  : (isEn ? "Following" : "Đang theo dõi")}
              </h2>
              <p>{profile.fullName}</p>
            </div>
            <button
              ref={connectionsCloseRef}
              type="button"
              className="forum-modal-close"
              onClick={() => setConnectionsOpen(null)}
              aria-label={isEn ? "Close" : "Đóng"}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="connections-tabs" role="tablist" aria-label={isEn ? "Connection type" : "Loại kết nối"}>
            <button
              type="button"
              role="tab"
              aria-selected={connectionsOpen === "followers"}
              className={`btn ${connectionsOpen === "followers" ? "btn-primary" : "btn-outline"}`}
              style={{ minHeight: 34, padding: "0 13px" }}
              onClick={() => openConnections("followers")}
            >
              {isEn ? `Followers (${stats.followers})` : `Người theo dõi (${stats.followers})`}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={connectionsOpen === "following"}
              className={`btn ${connectionsOpen === "following" ? "btn-primary" : "btn-outline"}`}
              style={{ minHeight: 34, padding: "0 13px" }}
              onClick={() => openConnections("following")}
            >
              {isEn ? `Following (${stats.following})` : `Đang theo dõi (${stats.following})`}
            </button>
          </div>
          <div className="connections-body">
            {connectionsLoading ? (
              <LoadingSkeleton rows={4} label={isEn ? "Loading members" : "Đang tải danh sách"} />
            ) : connectionsError ? (
              <ErrorState
                title={isEn ? "Unable to load list" : "Không thể tải danh sách"}
                description={connectionsError}
                retry={() => void fetchConnections(connectionsOpen, null)}
                retryLabel={isEn ? "Try again" : "Thử lại"}
              />
            ) : connections.length === 0 ? (
              <EmptyState
                icon={Users}
                title={connectionsOpen === "followers"
                  ? (isEn ? "No followers yet" : "Chưa có người theo dõi")
                  : (isEn ? "Not following anyone yet" : "Chưa theo dõi thành viên nào")}
                description={isEn
                  ? "Connections from active public profiles will appear here."
                  : "Các kết nối từ hồ sơ đang hoạt động sẽ hiển thị tại đây."}
              />
            ) : (
              <div className="connections-list">
                {connections.map((member) => (
                  <Link
                    key={member.uid}
                    href={`/profile/${member.memberId}`}
                    className="connection-row"
                    onClick={() => setConnectionsOpen(null)}
                  >
                    <span className="connection-avatar">
                      {member.avatarUrl ? (
                        <Image
                          src={member.avatarUrl}
                          alt={member.fullName}
                          width={42}
                          height={42}
                          sizes="42px"
                          unoptimized
                        />
                      ) : (
                        initials(member.fullName)
                      )}
                    </span>
                    <span className="connection-meta">
                      <strong className="inline-author-name">
                        {member.fullName}
                        {member.rank === "premium" && <PremiumTick isEn={isEn} size={14} />}
                      </strong>
                      <small>@{member.username} · #{member.memberId}</small>
                    </span>
                    {member.studentVerified && (
                      <span className="badge badge-green" title={isEn ? "Verified student" : "Đã xác minh SV"}>
                        <ShieldCheck size={11} aria-hidden="true" />
                      </span>
                    )}
                    <ChevronRight size={15} className="muted" aria-hidden="true" />
                  </Link>
                ))}
                {connectionsHasMore && (
                  <div className="admin-load-more-row">
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={connectionsLoadingMore}
                      onClick={() => void fetchConnections(connectionsOpen, connectionsCursor)}
                    >
                      {connectionsLoadingMore
                        ? (isEn ? "Loading more..." : "Đang tải thêm...")
                        : (isEn ? "Load more" : "Tải thêm")}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    )}
  </>;
}

function ActivityList<T>({ items, render, emptyTitle }: { items: T[]; render: (item: T) => React.ReactNode; emptyTitle: string }) {
  if (!items.length) return <section className="card"><EmptyState icon={FileText} title={emptyTitle} description=""/></section>;
  return <div className="profile-activity-list">{items.map(render)}</div>;
}
