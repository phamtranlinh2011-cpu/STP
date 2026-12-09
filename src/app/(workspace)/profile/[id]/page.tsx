"use client";

import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { addDoc, collection, doc, getDoc, serverTimestamp, writeBatch } from "firebase/firestore";
import {
  Award, Ban, CalendarDays, Check, Clipboard, Eye, FileText, Flag, Hash, Heart, ImagePlus,
  Mail, MessageCircle, PencilLine, ShieldCheck, ThumbsUp, UserRound, Users, X,
} from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { formatDate, initials } from "@/lib/utils";
import { optimizeImageFile } from "@/lib/image-optimizer";

type Profile = {
  memberId: string; uid: string; fullName: string; username: string; bio: string; role: string;
  emailVerified: boolean; avatarUrl: string | null; coverUrl: string | null; avatarPath?: string | null; coverPath?: string | null;
  profileVisibility: "members" | "private"; createdAt: string | null;
};
type Stats = { followers: number; following: number; posts: number; comments: number; materials: number; likes: number };
type PostActivity = { id: string; title: string; content: string; category: string; imageUrl: string | null; createdAt: string | null };
type CommentActivity = { id: string; postId: string; content: string; createdAt: string | null };
type MaterialActivity = { id: string; title: string; summary: string; category: string; createdAt: string | null };
type Activity = { posts: PostActivity[]; comments: CommentActivity[]; materials: MaterialActivity[] };
type Tab = "overview" | "posts" | "comments" | "materials";
const EMPTY_STATS: Stats = { followers: 0, following: 0, posts: 0, comments: 0, materials: 0, likes: 0 };
const EMPTY_ACTIVITY: Activity = { posts: [], comments: [], materials: [] };

export default function MemberProfilePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, memberId: ownMemberId, locale } = useApp();
  const isEn = locale === "en";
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
  const [lookupId, setLookupId] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<"avatar" | "cover" | null>(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [copyDone, setCopyDone] = useState(false);

  const loadProfile = useCallback(async () => {
    if (!isValidFormat || !user || !user.emailVerified) { setNotFound(!isValidFormat); setLoading(false); return; }
    setLoading(true); setNotFound(false); setLoadError(""); setFeedback(null);
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/profile/${rawId}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      if (response.ok) {
        const data = await response.json() as { profile: Profile; stats: Stats; activity: Activity };
        setProfile(data.profile); setStats(data.stats); setActivity(data.activity);
        setEditFullName(data.profile.fullName); setEditBio(data.profile.bio || ""); setEditUsername(data.profile.username || "");
      } else if (response.status === 404) {
        setProfile(null); setNotFound(true);
      } else {
        // Read-only fallback keeps public profiles available when the server SDK is not configured.
        if (!db) throw new Error("Profile service unavailable");
        const snap = await getDoc(doc(db, "publicProfiles", rawId));
        if (!snap.exists()) { setProfile(null); setNotFound(true); }
        else {
          const data = snap.data();
          if (data.profileVisibility === "private" && data.uid !== user.uid) { setProfile(null); setNotFound(true); }
          else {
            const fallback: Profile = {
              memberId: rawId, uid: String(data.uid || ""), fullName: String(data.fullName || "STP Member"),
              username: String(data.username || "member"), bio: String(data.bio || ""), role: String(data.role || "member"),
              emailVerified: data.emailVerified === true, avatarUrl: null,
              coverUrl: null,
              profileVisibility: data.profileVisibility === "private" ? "private" : "members", createdAt: null,
            };
            setProfile(fallback); setEditFullName(fallback.fullName); setEditBio(fallback.bio); setEditUsername(fallback.username);
          }
        }
        setFeedback({ type: "error", text: isEn ? "Some profile statistics are temporarily unavailable." : "Một số thống kê hồ sơ hiện chưa tải được." });
      }
    } catch {
      setProfile(null);
      setNotFound(false);
      setLoadError(isEn ? "Unable to load this profile. Check your connection and try again." : "Không thể tải hồ sơ thành viên. Hãy kiểm tra kết nối và thử lại.");
    } finally { setLoading(false); }
  }, [isValidFormat, rawId, user, isEn]);

  useEffect(() => { void loadProfile(); }, [loadProfile]);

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
    if (!user || !profile || isOwnProfile || followBusy) return;
    setFollowBusy(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/social/follow", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ targetUid: profile.uid }), cache: "no-store" });
      const result = await response.json() as { following?: boolean; message?: string };
      if (!response.ok || typeof result.following !== "boolean") throw new Error(result.message || "Follow failed");
      setIsFollowing(result.following);
      setStats(current => ({ ...current, followers: Math.max(0, current.followers + (result.following ? 1 : -1)) }));
    } catch { setFeedback({ type: "error", text: isEn ? "Unable to update follow status." : "Không thể cập nhật trạng thái theo dõi." }); }
    finally { setFollowBusy(false); }
  }

  async function toggleBlock() {
    if (!user || !profile || isOwnProfile || blockBusy) return;
    const nextBlocked = !blockedByMe;
    const prompt = nextBlocked
      ? (isEn ? "Block this member? You will both lose the ability to follow each other." : "Chặn thành viên này? Hai bên sẽ bị hủy theo dõi lẫn nhau.")
      : (isEn ? "Unblock this member?" : "Bỏ chặn thành viên này?");
    if (!window.confirm(prompt)) return;
    setBlockBusy(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/social/block", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ targetUid: profile.uid, blocked: nextBlocked }), cache: "no-store",
      });
      const result = await response.json() as { blocked?: boolean; message?: string };
      if (!response.ok || typeof result.blocked !== "boolean") throw new Error(result.message || "Block update failed");
      setBlockedByMe(result.blocked);
      setIsFollowing(false);
      await loadProfile();
      setFeedback({ type: "success", text: result.blocked ? (isEn ? "Member blocked." : "Đã chặn thành viên.") : (isEn ? "Member unblocked." : "Đã bỏ chặn thành viên.") });
    } catch (error) {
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
      const token = await user.getIdToken();
      const response = await fetch("/api/profile/update", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ fullName: cleanName, username: cleanUsername, bio: cleanBio }),
        cache: "no-store",
      });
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
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { setFeedback({ type: "error", text: isEn ? "Use JPG, PNG or WebP." : "Chỉ hỗ trợ JPG, PNG hoặc WebP." }); return; }
    const maxSize = kind === "avatar" ? 3 * 1024 * 1024 : 4 * 1024 * 1024;
    if (file.size > maxSize) { setFeedback({ type: "error", text: kind === "avatar" ? (isEn ? "Avatar must be 3 MB or smaller." : "Ảnh đại diện tối đa 3 MB.") : (isEn ? "Cover must be 4 MB or smaller." : "Ảnh bìa tối đa 4 MB.") }); return; }
    setUploading(kind); setFeedback(null);
    try {
      const token = await user.getIdToken();
      const optimizedFile = await optimizeImageFile(file, kind === "avatar" ? 1024 : 1920, 0.84);
      const form = new FormData();
      form.append("purpose", kind);
      form.append("file", optimizedFile);
      const uploadResponse = await fetch("/api/media/upload", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form, cache: "no-store" });
      const uploadResult = await uploadResponse.json() as { path?: string; signedUrl?: string; message?: string };
      if (!uploadResponse.ok || !uploadResult.path || !uploadResult.signedUrl) throw new Error(uploadResult.message || "Image upload failed");
      const field = kind === "avatar" ? "avatarUrl" : "coverUrl";
      const pathField = kind === "avatar" ? "avatarPath" : "coverPath";
      const previousPath = profile[pathField] || null;
      const batch = writeBatch(db);
      batch.update(doc(db, "users", user.uid), { [field]: uploadResult.path, updatedAt: serverTimestamp() });
      batch.update(doc(db, "publicProfiles", profile.memberId), { [field]: uploadResult.path, updatedAt: serverTimestamp() });
      await batch.commit();
      if (previousPath && previousPath !== uploadResult.path) {
        try { await fetch("/api/media/upload", { method: "DELETE", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ path: previousPath }), cache: "no-store" }); } catch { /* old media cleanup is best effort */ }
      }
      setProfile(current => current ? { ...current, [field]: uploadResult.signedUrl!, [pathField]: uploadResult.path! } : current);
      setFeedback({ type: "success", text: kind === "avatar" ? (isEn ? "Avatar updated." : "Đã cập nhật ảnh đại diện.") : (isEn ? "Cover image updated." : "Đã cập nhật ảnh bìa.") });
    } catch {
      setFeedback({ type: "error", text: isEn ? "Could not upload image. Check Firebase Storage rules." : "Không thể tải ảnh lên. Hãy kiểm tra Firebase Storage Rules." });
    } finally { setUploading(null); }
  }

  async function reportProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !user || !profile || isOwnProfile) return;
    const reason = reportReason.trim().slice(0, 1000);
    if (reason.length < 5) return;
    setReportBusy(true);
    try {
      await addDoc(collection(db, "reports"), { reporterId: user.uid, targetId: profile.uid, targetType: "profile", reason, status: "open", createdAt: serverTimestamp() });
      setReportOpen(false); setReportReason("");
      setFeedback({ type: "success", text: isEn ? "Profile report submitted." : "Đã gửi báo cáo hồ sơ." });
    } catch { setFeedback({ type: "error", text: isEn ? "Unable to submit report." : "Không thể gửi báo cáo." }); }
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

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "overview", label: isEn ? "Overview" : "Tổng quan" },
    { key: "posts", label: isEn ? "Posts" : "Bài viết", count: stats.posts },
    { key: "comments", label: isEn ? "Comments" : "Bình luận", count: stats.comments },
    { key: "materials", label: isEn ? "Materials" : "Tài liệu", count: stats.materials },
  ];

  return <>
    <PageHeading eyebrow={isOwnProfile ? "YOUR SPACE" : "MEMBER PROFILE"} title={isOwnProfile ? (isEn ? "My profile" : "Trang cá nhân") : `${isEn ? "Member profile" : "Hồ sơ thành viên"} #${rawId}`} description={isOwnProfile ? (isEn ? "Your public profile and community activity." : "Hồ sơ công khai và hoạt động cộng đồng của bạn.") : (isEn ? "Public information shared by this STP member." : "Thông tin công khai do thành viên STP chia sẻ.")} action={<form onSubmit={handleLookup} className="profile-lookup"><input className="search-input" value={lookupId} onChange={e => setLookupId(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder={isEn ? "Member ID" : "Tìm mã thành viên"} inputMode="numeric" maxLength={6}/><button type="submit" className="btn btn-outline">{isEn ? "View" : "Xem"}</button></form>}/>

    {loading ? <LoadingSkeleton rows={6} label={isEn ? "Loading member profile" : "Đang tải hồ sơ thành viên"}/> : loadError ? <ErrorState title={isEn ? "Profile could not be loaded" : "Không thể tải hồ sơ"} description={loadError} retry={() => void loadProfile()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : notFound || !profile ? <section className="card"><EmptyState icon={UserRound} title={isEn ? "Profile not found" : "Không tìm thấy hồ sơ thành viên"} description={isEn ? "The profile may not exist or is private." : "Hồ sơ không tồn tại hoặc đang ở chế độ riêng tư."}/>{ownMemberId && <div className="profile-center-action"><Link href={`/profile/${ownMemberId}`} className="btn btn-primary">{isEn ? "View my profile" : "Về hồ sơ của tôi"}</Link></div>}</section> : <>
      {feedback && <div className={`alert ${feedback.type === "success" ? "success" : ""}`} role="status">{feedback.text}</div>}
      <section className="card profile-hero-card">
        <div className="profile-cover" style={profile.coverUrl ? { backgroundImage: `linear-gradient(180deg,rgba(7,20,42,.06),rgba(7,20,42,.35)),url("${profile.coverUrl}")` } : undefined}>
          {isOwnProfile && <label className="profile-cover-edit"><ImagePlus size={14}/>{uploading === "cover" ? (isEn ? "Uploading..." : "Đang tải...") : (isEn ? "Change cover" : "Đổi ảnh bìa")}<input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={Boolean(uploading)} onChange={event => void uploadProfileImage("cover", event)}/></label>}
        </div>
        <div className="profile-hero-body">
          <div className="profile-avatar-wrap">
            {profile.avatarUrl ? <Image src={profile.avatarUrl} alt={profile.fullName} width={112} height={112} sizes="112px" loading="eager" unoptimized className="profile-avatar-image"/> : <div className="profile-avatar">{initials(profile.fullName)}</div>}
            {isOwnProfile && <label className="profile-avatar-edit" title={isEn ? "Change avatar" : "Đổi ảnh đại diện"}><ImagePlus size={15}/><input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={Boolean(uploading)} onChange={event => void uploadProfileImage("avatar", event)}/></label>}
          </div>
          <div className="profile-identity"><div className="profile-name-line"><h2>{profile.fullName}</h2><span className="badge badge-blue"><Hash size={11}/>{profile.memberId}</span>{profile.emailVerified && <span className="badge badge-green"><ShieldCheck size={12}/>{isEn ? "Verified" : "Đã xác minh"}</span>}</div><p>@{profile.username}</p><span className="profile-role-label">{profile.role === "admin" || profile.role === "super_admin" ? (isEn ? "Administrator" : "Quản trị viên") : (isEn ? "STP member" : "Thành viên STP")}</span></div>
          <div className="profile-hero-actions">
            {!isOwnProfile && user && <button type="button" className={`btn ${isFollowing ? "btn-outline" : "btn-primary"}`} disabled={followBusy} onClick={() => void toggleFollow()}>{followBusy ? (isEn ? "Updating..." : "Đang cập nhật...") : isFollowing ? (isEn ? "Following" : "Đang theo dõi") : (isEn ? "Follow" : "Theo dõi")}</button>}
            {isOwnProfile && <button type="button" className="btn btn-outline" onClick={() => { setEditFullName(profile.fullName); setEditBio(profile.bio); setEditUsername(profile.username); setEditing(value => !value); }}><PencilLine size={14}/>{isEn ? "Edit profile" : "Chỉnh sửa hồ sơ"}</button>}
            <button type="button" className="btn btn-outline" onClick={() => void copyProfileLink()}><Clipboard size={14}/>{copyDone ? (isEn ? "Copied" : "Đã sao chép") : (isEn ? "Share" : "Chia sẻ")}</button>
            {!isOwnProfile && <><button type="button" className="profile-more-btn" title={isEn ? "Report profile" : "Báo cáo hồ sơ"} aria-label={isEn ? "Report profile" : "Báo cáo hồ sơ"} onClick={() => setReportOpen(value => !value)}><Flag size={16}/></button><button type="button" className="profile-more-btn" title={blockedByMe ? (isEn ? "Unblock member" : "Bỏ chặn thành viên") : (isEn ? "Block member" : "Chặn thành viên")} aria-label={blockedByMe ? (isEn ? "Unblock member" : "Bỏ chặn thành viên") : (isEn ? "Block member" : "Chặn thành viên")} disabled={blockBusy} onClick={() => void toggleBlock()}><Ban size={16}/></button></>}
          </div>
        </div>
        {isOwnProfile && editing && <form className="profile-edit-form" onSubmit={event => void saveProfile(event)}><div className="field"><label>{isEn ? "Display name" : "Tên hiển thị"}</label><input value={editFullName} onChange={event => setEditFullName(event.target.value)} required maxLength={60}/></div><div className="field"><label>{isEn ? "Username" : "Tên người dùng"}</label><input value={editUsername} onChange={event => setEditUsername(event.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, "").slice(0, 20))} minLength={3} maxLength={20} required/><small className="settings-hint">{isEn ? "3–20 lowercase letters, numbers, dots or underscores. Must be unique." : "3–20 ký tự chữ thường, số, dấu chấm hoặc gạch dưới. Username phải duy nhất."}</small></div><div className="field"><label>{isEn ? "About you" : "Giới thiệu"}</label><textarea rows={3} maxLength={500} value={editBio} onChange={event => setEditBio(event.target.value)} placeholder={isEn ? "Tell the community about yourself..." : "Viết vài dòng giới thiệu về bạn..."}/></div><div className="toolbar"><button type="submit" className="btn btn-primary" disabled={saving}><Check size={14}/>{saving ? (isEn ? "Saving..." : "Đang lưu...") : (isEn ? "Save" : "Lưu thay đổi")}</button><button type="button" className="btn btn-outline" onClick={() => setEditing(false)}><X size={14}/>{isEn ? "Cancel" : "Hủy"}</button></div></form>}
        {reportOpen && <form className="profile-report-form" onSubmit={event => void reportProfile(event)}><label htmlFor="profile-report-reason">{isEn ? "Why are you reporting this profile?" : "Lý do báo cáo hồ sơ"}</label><textarea id="profile-report-reason" rows={3} minLength={5} maxLength={1000} value={reportReason} onChange={event => setReportReason(event.target.value)} required/><div className="toolbar"><button className="btn btn-danger" type="submit" disabled={reportBusy || reportReason.trim().length < 5}>{reportBusy ? (isEn ? "Sending..." : "Đang gửi...") : (isEn ? "Submit report" : "Gửi báo cáo")}</button><button className="btn btn-outline" type="button" onClick={() => setReportOpen(false)}>{isEn ? "Cancel" : "Hủy"}</button></div></form>}
      </section>

      <section className="profile-stats-grid">
        {[{label:isEn?"Followers":"Người theo dõi",value:stats.followers,icon:<Users size={18}/>},{label:isEn?"Following":"Đang theo dõi",value:stats.following,icon:<UserRound size={18}/>},{label:isEn?"Forum posts":"Bài viết Forum",value:stats.posts,icon:<ThumbsUp size={18}/>},{label:isEn?"Likes received":"Lượt thích nhận được",value:stats.likes,icon:<Heart size={18}/>},{label:isEn?"Comments":"Bình luận",value:stats.comments,icon:<MessageCircle size={18}/>},{label:isEn?"Materials":"Tài liệu",value:stats.materials,icon:<FileText size={18}/>}].map(item => <div className="card profile-stat-card" key={item.label}><span>{item.icon}{item.label}</span><strong>{item.value.toLocaleString("vi-VN")}</strong></div>)}
      </section>

      <nav className="profile-tabs" aria-label={isEn ? "Profile sections" : "Các mục hồ sơ"}>{tabs.map(tab => <button type="button" key={tab.key} className={activeTab === tab.key ? "active" : ""} onClick={() => setActiveTab(tab.key)}>{tab.label}{tab.count !== undefined && <span>{tab.count}</span>}</button>)}</nav>

      {activeTab === "overview" && <div className="grid two-col profile-lower-grid"><section className="card card-pad"><div className="panel-head"><h2 className="section-title">{isEn ? "About" : "Giới thiệu"}</h2><UserRound size={18}/></div><p className="profile-bio">{profile.bio || (isOwnProfile ? (isEn ? "Add a short introduction to help other members know you." : "Bạn chưa thêm phần giới thiệu. Hãy chia sẻ đôi điều về bản thân.") : (isEn ? "No introduction yet." : "Thành viên chưa thêm phần giới thiệu."))}</p><div className="profile-detail-list"><div><Hash size={15}/><span>{isEn ? "Member ID" : "Mã thành viên"}</span><strong>#{profile.memberId}</strong></div><div><CalendarDays size={15}/><span>{isEn ? "Joined" : "Ngày tham gia"}</span><strong>{profile.createdAt ? formatDate(profile.createdAt) : "—"}</strong></div><div><Eye size={15}/><span>{isEn ? "Visibility" : "Hiển thị"}</span><strong>{isOwnProfile && profile.profileVisibility === "private" ? (isEn ? "Only me" : "Chỉ mình tôi") : (isEn ? "STP members" : "Thành viên STP")}</strong></div>{isOwnProfile && <div><Mail size={15}/><span>Email</span><strong>{user?.email || "—"}</strong></div>}</div>{isOwnProfile && <Link href="/settings" className="text-link">{isEn ? "Privacy and account settings" : "Cài đặt tài khoản và quyền riêng tư"}</Link>}</section>
        <section className="card card-pad"><div className="panel-head"><h2 className="section-title">{isEn ? "Achievements" : "Thành tích"}</h2><Award size={18}/></div><div className="profile-achievement-grid">{achievements.map(item => <div key={item.id} className={`profile-achievement ${item.unlocked ? "unlocked" : "locked"}`}><span><Award size={18}/></span><div><strong>{item.title}</strong><p>{item.description}</p></div><small>{item.unlocked ? (isEn ? "Unlocked" : "Đã đạt") : (isEn ? "In progress" : "Chưa đạt")}</small></div>)}</div><p className="settings-hint">{isEn ? "Achievements are based on published activity and community contributions, not official university training points." : "Thành tích dựa trên hoạt động đã công khai và đóng góp cộng đồng, không phải điểm rèn luyện chính thức của trường."}</p></section></div>}

      {activeTab === "posts" && <ActivityList emptyTitle={isEn ? "No published posts" : "Chưa có bài viết công khai"} items={activity.posts} render={item => <Link href={`/forum?post=${item.id}`} className="profile-activity-card" key={item.id}><div className="profile-activity-meta"><span>{item.category || "Forum"}</span><time>{item.createdAt ? formatDate(item.createdAt) : ""}</time></div><strong>{item.title}</strong><p>{item.content}</p>{item.imageUrl && <span className="profile-activity-image-label">{isEn ? "Includes an image" : "Có ảnh đính kèm"}</span>}</Link>}/>}
      {activeTab === "comments" && <ActivityList emptyTitle={isEn ? "No comments yet" : "Chưa có bình luận"} items={activity.comments} render={item => <Link href={`/forum?post=${item.postId}`} className="profile-activity-card" key={item.id}><div className="profile-activity-meta"><span>{isEn ? "Forum comment" : "Bình luận Forum"}</span><time>{item.createdAt ? formatDate(item.createdAt) : ""}</time></div><p>{item.content}</p></Link>}/>}
      {activeTab === "materials" && <ActivityList emptyTitle={isEn ? "No public materials" : "Chưa có tài liệu được duyệt"} items={activity.materials} render={item => <Link href={`/materials?q=${encodeURIComponent(item.title)}`} className="profile-activity-card" key={item.id}><div className="profile-activity-meta"><span>{item.category}</span><time>{item.createdAt ? formatDate(item.createdAt) : ""}</time></div><strong>{item.title}</strong><p>{item.summary}</p></Link>}/>}
    </>}
  </>;
}

function ActivityList<T>({ items, render, emptyTitle }: { items: T[]; render: (item: T) => React.ReactNode; emptyTitle: string }) {
  if (!items.length) return <section className="card"><EmptyState icon={FileText} title={emptyTitle} description=""/></section>;
  return <div className="profile-activity-list">{items.map(render)}</div>;
}
