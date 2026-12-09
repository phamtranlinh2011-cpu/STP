"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ChangeEvent } from "react";
import Image from "next/image";
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy,
  query, serverTimestamp, updateDoc, where,
} from "firebase/firestore";
import {
  Flag, ImagePlus, MessageCircle, MessagesSquare, PencilLine, Plus, Search,
  Send, ThumbsUp, Trash2, X,
} from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { BookmarkButton } from "@/components/layout/bookmark-button";
import { db } from "@/lib/firebase/client";
import { handleFirestoreError, OperationType } from "@/lib/firebase/errors";
import { syncSearchIndex } from "@/lib/search-client";
import { useApp } from "@/components/providers/app-provider";
import { formatDate } from "@/lib/utils";
import { optimizeImageFile } from "@/lib/image-optimizer";

type Post = {
  id: string;
  title: string;
  content: string;
  authorId: string;
  authorName: string;
  category: string;
  imageUrl?: string;
  imagePath?: string;
  reactionCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
};
type Comment = { id: string; postId: string; content: string; authorId: string; authorName: string; createdAt?: unknown };

function localizedCategory(category: string, isEn: boolean) {
  if (!isEn) return category;
  const labels: Record<string, string> = { "Học tập": "Study", "Lập trình & công nghệ": "Programming & technology", "Kinh nghiệm sinh viên": "Student experience", "Hỏi đáp": "Q&A", "Học bổng & cơ hội": "Scholarships & opportunities" };
  return labels[category] || category;
}

function toMillis(ts: unknown): number {
  if (ts && typeof ts === "object" && "toMillis" in ts && typeof (ts as { toMillis?: unknown }).toMillis === "function") return (ts as { toMillis: () => number }).toMillis();
  if (typeof ts === "string") return Date.parse(ts) || 0;
  return 0;
}

export default function ForumPage() {
  const { user, locale } = useApp();
  const isEn = locale === "en";
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [category, setCategory] = useState("Học tập");
  const [open, setOpen] = useState(false);
  const [queryText, setQueryText] = useState("");
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [comments, setComments] = useState<Record<string, Comment[]>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const [likeCounts, setLikeCounts] = useState<Record<string, number>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("");
  const handledPostRef = useRef<string | null>(null);

  const signPostMedia = useCallback(async (rows: Post[]) => {
    const ids = rows.filter(post => post.imagePath || post.imageUrl).map(post => post.id).slice(0, 30);
    if (!user || ids.length === 0) return rows;
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/media/sign", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ postIds: ids }), cache: "no-store" });
      if (!response.ok) return rows.map(post => ({ ...post, imageUrl: undefined }));
      const payload = await response.json() as { signed?: Array<{ postId: string; signedUrl: string }> };
      const signed = new Map((payload.signed || []).map(item => [item.postId, item.signedUrl]));
      return rows.map(post => ({ ...post, imageUrl: signed.get(post.id) }));
    } catch {
      return rows.map(post => ({ ...post, imageUrl: undefined }));
    }
  }, [user]);

  const loadComments = useCallback(async (postId: string) => {
    if (!db || comments[postId]) return;
    try {
      let rows: Comment[] = [];
      try {
        const snap = await getDocs(query(collection(db, "forumComments"), where("postId", "==", postId), orderBy("createdAt", "asc"), limit(50)));
        rows = snap.docs.map((item) => ({ id: item.id, ...item.data() } as Comment));
      } catch {
        const snap = await getDocs(query(collection(db, "forumComments"), where("postId", "==", postId), limit(50)));
        rows = snap.docs.map((item) => ({ id: item.id, ...item.data() } as Comment)).sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
      }
      setComments((current) => ({ ...current, [postId]: rows }));
    } catch { setError(isEn ? "Unable to load comments." : "Không thể tải bình luận."); }
  }, [comments, isEn]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialQuery = params.get("q");
    if (initialQuery) setQueryText(initialQuery);
  }, []);

  useEffect(() => {
    const postId = new URLSearchParams(window.location.search).get("post");
    if (!postId || !db || handledPostRef.current === postId) return;
    const target = posts.find(post => post.id === postId);
    if (target) {
      handledPostRef.current = postId;
      setExpanded(current => current[postId] ? current : ({ ...current, [postId]: true }));
      void loadComments(postId);
      return;
    }
    if (!posts.length) return;
    handledPostRef.current = postId;
    void getDoc(doc(db, "forumPosts", postId)).then(async snap => {
      if (!snap.exists() || snap.data().status !== "published") return;
      const data = snap.data() as Omit<Post, "id">;
      const [signedPost] = await signPostMedia([{ id: postId, ...data }]);
      setPosts(current => current.some(post => post.id === postId) ? current : [signedPost, ...current]);
      setExpanded(current => ({ ...current, [postId]: true }));
      void loadComments(postId);
    }).catch(() => setError(isEn ? "Unable to open the requested post." : "Không thể mở bài viết được yêu cầu."));
  }, [posts, loadComments, isEn, signPostMedia]);

  useEffect(() => {
    if (!imageFile) { setImagePreview(""); return; }
    const url = URL.createObjectURL(imageFile);
    setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape" && !publishing) setOpen(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, publishing]);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!db) { setLoading(false); return; }
      try {
        let rows: Post[] = [];
        try {
          const snap = await getDocs(query(collection(db, "forumPosts"), where("status", "==", "published"), orderBy("createdAt", "desc"), limit(50)));
          rows = snap.docs.map((item) => ({ id: item.id, ...item.data() } as Post));
        } catch (indexErr) {
          const code = typeof indexErr === "object" && indexErr && "code" in indexErr ? String((indexErr as { code?: unknown }).code) : "";
          if (code === "failed-precondition" || (indexErr instanceof Error && /index/i.test(indexErr.message))) {
            const snap = await getDocs(query(collection(db, "forumPosts"), where("status", "==", "published"), limit(50)));
            rows = snap.docs.map((item) => ({ id: item.id, ...item.data() } as Post)).sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          } else throw indexErr;
        }
        const signedRows = await signPostMedia(rows);
        if (active) {
          setPosts(signedRows);
          setLikeCounts(Object.fromEntries(rows.map(post => [post.id, Math.max(0, Number(post.reactionCount) || 0)])));
        }
      } catch (err) {
        if (active) setError(isEn ? "Unable to load forum posts." : "Không thể tải bài viết từ Firestore.");
        if (err instanceof Error && /permission|insufficient/i.test(err.message)) handleFirestoreError(err, OperationType.LIST, "forumPosts");
      } finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [isEn, signPostMedia]);

  useEffect(() => {
    let active = true;
    async function loadLikes() {
      if (!user || !db || posts.length === 0) { setLiked({}); return; }
      const pairs = await Promise.all(posts.map(async (post) => {
        try {
          const snap = await getDoc(doc(db!, "forumReactions", `${post.id}_${user.uid}`));
          return [post.id, snap.exists()] as const;
        } catch { return [post.id, false] as const; }
      }));
      if (active) setLiked(Object.fromEntries(pairs));
    }
    void loadLikes();
    return () => { active = false; };
  }, [posts, user]);

  function resetComposer() {
    setTitle(""); setContent(""); setCategory("Học tập"); setImageFile(null); setError(""); setOpen(false);
  }

  function onChooseImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] || null;
    event.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError(isEn ? "Only JPG, PNG or WebP images are supported." : "Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.");
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setError(isEn ? "Image size must not exceed 4 MB." : "Ảnh không được vượt quá 4 MB.");
      return;
    }
    setError("");
    void optimizeImageFile(file, 1600, 0.82).then(setImageFile).catch(() => setImageFile(file));
  }

  async function submitPost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !db) return setError(isEn ? "Sign in to publish a post." : "Bạn cần đăng nhập để đăng bài.");
    if (!user.emailVerified) return setError(isEn ? "Verify your email before posting." : "Vui lòng xác minh email trước khi đăng bài.");
    const cleanTitle = title.trim().slice(0, 120);
    const cleanContent = content.trim().slice(0, 6000);
    const cleanCategory = category.trim().slice(0, 60);
    if (cleanTitle.length < 6 || cleanContent.length < 15) return setError(isEn ? "Title must contain at least 6 characters and content at least 15." : "Tiêu đề cần ít nhất 6 ký tự và nội dung ít nhất 15 ký tự.");
    setPublishing(true); setError("");
    let uploadedPath: string | null = null;
    try {
      const userSnap = await getDoc(doc(db, "users", user.uid));
      if (!userSnap.exists() || userSnap.data().status !== "active") throw new Error("Member profile is not active");
      const authorName = String(userSnap.data().fullName || "").trim().slice(0, 60);
      if (!authorName) throw new Error("Member profile has no name");
      let imageUrl: string | undefined;
      if (imageFile) {
        const token = await user.getIdToken();
        const form = new FormData(); form.append("purpose", "forum"); form.append("file", imageFile);
        const uploadResponse = await fetch("/api/media/upload", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form, cache: "no-store" });
        const uploaded = await uploadResponse.json() as { path?: string; signedUrl?: string; message?: string };
        if (!uploadResponse.ok || !uploaded.path || !uploaded.signedUrl) throw new Error(uploaded.message || "Image upload failed");
        uploadedPath = uploaded.path; imageUrl = uploaded.signedUrl;
      }
      const ref = await addDoc(collection(db, "forumPosts"), {
        title: cleanTitle, content: cleanContent, category: cleanCategory,
        authorId: user.uid, authorName, createdAt: serverTimestamp(), status: "published", reactionCount: 0,
        ...(uploadedPath ? { imagePath: uploadedPath } : {}),
      });
      void syncSearchIndex(user, "forumPosts", ref.id).catch(() => setError(isEn ? "Post published, but search indexing is delayed. Please retry later." : "Bài viết đã đăng nhưng chỉ mục tìm kiếm chưa cập nhật. Vui lòng thử lại sau."));
      setPosts((current) => [{ id: ref.id, title: cleanTitle, content: cleanContent, category: cleanCategory, authorId: user.uid, authorName, createdAt: new Date(), ...(uploadedPath ? { imagePath: uploadedPath } : {}), ...(imageUrl ? { imageUrl } : {}), reactionCount: 0 }, ...current]);
      setLikeCounts(current => ({ ...current, [ref.id]: 0 }));
      resetComposer();
    } catch (err) {
      if (uploadedPath && user) { try { const token = await user.getIdToken(); await fetch("/api/media/upload", { method: "DELETE", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ path: uploadedPath }), cache: "no-store" }); } catch { /* best-effort cleanup */ } }
      setError(err instanceof Error && /image|upload|tải ảnh/i.test(err.message)
        ? (err.message || (isEn ? "Image upload failed." : "Không tải được ảnh."))
        : (isEn ? "Unable to publish. Check your Firestore permissions." : "Không thể đăng bài. Kiểm tra quyền truy cập Firestore."));
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) handleFirestoreError(err, OperationType.CREATE, "forumPosts");
    } finally { setPublishing(false); }
  }

  async function toggleComments(postId: string) {
    const next = !expanded[postId];
    setExpanded((current) => ({ ...current, [postId]: next }));
    if (next) await loadComments(postId);
  }

  async function submitComment(postId: string) {
    const clean = (commentDrafts[postId] || "").trim().slice(0, 2000);
    if (!user || !db) return setError(isEn ? "Sign in to comment." : "Đăng nhập để bình luận.");
    if (!clean) return;
    setBusyId(postId);
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/forum/comment", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ postId, content: clean }),
        cache: "no-store",
      });
      const result = await response.json() as Comment & { message?: string };
      if (!response.ok || !result.id) throw new Error(result.message || "Unable to submit comment");
      setComments((current) => ({ ...current, [postId]: [...(current[postId] || []), { id: result.id, postId, authorId: user.uid, authorName: result.authorName, content: clean, createdAt: new Date() }] }));
      setCommentDrafts((current) => ({ ...current, [postId]: "" }));
      setError("");
    } catch (err) {
      setError(isEn ? "Unable to submit comment." : "Không thể gửi bình luận.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) handleFirestoreError(err, OperationType.CREATE, "forumComments");
    } finally { setBusyId(null); }
  }

  async function toggleLike(postId: string) {
    if (!user) return setError(isEn ? "Sign in to react to a post." : "Đăng nhập để thích bài viết.");
    if (busyId === postId) return;
    setBusyId(postId);
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/forum/reaction", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ postId }),
        cache: "no-store",
      });
      const payload = await response.json() as { liked?: boolean; count?: number; message?: string };
      if (!response.ok || typeof payload.count !== "number" || typeof payload.liked !== "boolean") throw new Error(payload.message || "Unable to update reaction");
      setLiked(current => ({ ...current, [postId]: payload.liked! }));
      setLikeCounts(current => ({ ...current, [postId]: payload.count! }));
      setPosts(current => current.map(post => post.id === postId ? { ...post, reactionCount: payload.count } : post));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : (isEn ? "Unable to update reaction." : "Không thể cập nhật lượt thích."));
    } finally { setBusyId(null); }
  }

  async function reportPost(post: Post) {
    if (!user || !db) return setError(isEn ? "Sign in to report a post." : "Đăng nhập để báo cáo bài viết.");
    const reason = window.prompt(isEn ? "Describe the issue (at least 5 characters):" : "Mô tả lý do báo cáo (ít nhất 5 ký tự):");
    if (reason === null) return;
    const clean = reason.trim().slice(0, 1000);
    if (clean.length < 5) return setError(isEn ? "The report reason is too short." : "Lý do báo cáo quá ngắn.");
    try {
      await addDoc(collection(db, "reports"), { reporterId: user.uid, targetId: post.id, targetType: "forumPost", reason: clean, createdAt: serverTimestamp(), status: "open" });
      setError(isEn ? "Report submitted for admin review." : "Đã gửi báo cáo để quản trị viên xem xét.");
    } catch { setError(isEn ? "Unable to submit report." : "Không thể gửi báo cáo."); }
  }

  async function editPost(post: Post) {
    if (!db) return;
    const nextTitle = window.prompt(isEn ? "Edit title:" : "Sửa tiêu đề bài viết:", post.title);
    if (nextTitle === null) return;
    const nextContent = window.prompt(isEn ? "Edit content:" : "Sửa nội dung bài viết:", post.content);
    if (nextContent === null) return;
    const cleanTitle = nextTitle.trim().slice(0, 120);
    const cleanContent = nextContent.trim().slice(0, 6000);
    if (cleanTitle.length < 6 || cleanContent.length < 15) return setError(isEn ? "Title or content is too short." : "Tiêu đề hoặc nội dung quá ngắn.");
    try {
      await updateDoc(doc(db, "forumPosts", post.id), { title: cleanTitle, content: cleanContent, updatedAt: serverTimestamp() });
      if (user) void syncSearchIndex(user, "forumPosts", post.id).catch(() => setError(isEn ? "Post updated, but search indexing is delayed." : "Bài viết đã sửa nhưng chỉ mục tìm kiếm chưa cập nhật."));
      setPosts((current) => current.map((row) => row.id === post.id ? { ...row, title: cleanTitle, content: cleanContent } : row));
    } catch { setError(isEn ? "Unable to edit this post." : "Không thể chỉnh sửa bài viết."); }
  }

  async function deletePost(post: Post) {
    if (!db || !window.confirm(isEn ? "Delete this post?" : "Bạn chắc chắn muốn xóa bài viết này?")) return;
    try {
      await deleteDoc(doc(db, "forumPosts", post.id));
      setPosts((current) => current.filter((row) => row.id !== post.id));
      setLikeCounts(current => { const next = { ...current }; delete next[post.id]; return next; });
    } catch { setError(isEn ? "Unable to delete this post." : "Không thể xóa bài viết."); }
  }

  const filtered = useMemo(() => posts.filter((post) => `${post.title} ${post.content} ${post.category} ${post.authorName}`.toLocaleLowerCase().includes(queryText.toLocaleLowerCase())), [posts, queryText]);

  return <>
    <PageHeading eyebrow="COMMUNITY DISCUSSION" title="Forum" description={isEn ? "A space for STP members to discuss, ask questions and share knowledge." : "Không gian trao đổi, hỏi đáp và chia sẻ kiến thức dành cho thành viên STP."} action={<button className="btn btn-primary" onClick={() => { setError(""); setOpen(true); }}><Plus size={15}/>{isEn ? "Write a post" : "Viết bài"}</button>} />
    {error && <div className="alert" role="status">{error}</div>}
    <div className="toolbar" style={{ marginBottom: 17 }}><div className="search-wrap"><Search size={16}/><input className="search-input" value={queryText} onChange={(event) => setQueryText(event.target.value)} placeholder={isEn ? "Search posts..." : "Tìm trong bài viết..."}/></div><span className="badge">{posts.length} {isEn ? "posts" : "bài viết"}</span></div>
    <div className="grid forum-post-list">{loading ? <LoadingSkeleton rows={5} label={isEn ? "Loading forum posts" : "Đang tải bài viết Forum"}/> : error && posts.length === 0 ? <ErrorState title={isEn ? "Forum could not be loaded" : "Không thể tải Forum"} description={error} retry={() => { setError(""); setLoading(true); window.location.reload(); }} retryLabel={isEn ? "Try again" : "Thử lại"}/> : filtered.length === 0 ? <section className="card"><EmptyState icon={MessagesSquare} title={isEn ? "No matching posts" : "Chưa có bài viết phù hợp"} description={isEn ? "Be the first to share something useful." : "Hãy là người đầu tiên chia sẻ kiến thức với cộng đồng STP."}/></section> : filtered.map((post) => <article className="card item-card forum-post-card" key={post.id} id={post.id}>
      {user?.uid === post.authorId && <div className="forum-post-actions"><button type="button" className="forum-icon-action" aria-label={isEn ? "Edit post" : "Sửa bài viết"} title={isEn ? "Edit" : "Sửa"} onClick={() => void editPost(post)}><PencilLine size={16}/></button><button type="button" className="forum-icon-action is-danger" aria-label={isEn ? "Delete post" : "Xóa bài viết"} title={isEn ? "Delete" : "Xóa"} onClick={() => void deletePost(post)}><Trash2 size={16}/></button></div>}
      <div className="item-meta forum-post-meta"><span className="badge badge-blue">{localizedCategory(post.category, isEn)}</span><span>·</span><span>{post.authorName}</span><span>·</span><span>{formatDate(post.createdAt)}</span>{post.updatedAt && <span className="forum-edited">· {isEn ? "Edited" : "Đã chỉnh sửa"}</span>}</div>
      <h3 className="forum-post-title">{post.title}</h3>
      <p className="forum-post-content">{post.content.length > 1000 ? post.content.slice(0, 1000) + "…" : post.content}</p>
      {post.imageUrl && <a href={post.imageUrl} target="_blank" rel="noreferrer" className="forum-attachment-link"><Image className="forum-attachment-image" src={post.imageUrl} alt={isEn ? "Post attachment" : "Ảnh đính kèm bài viết"} width={1200} height={900} sizes="(max-width: 760px) 100vw, 640px" loading="lazy" unoptimized/></a>}
      <div className="forum-post-footer"><div className="forum-post-actions-row">
        <button type="button" className={`btn forum-state-btn ${liked[post.id] ? "is-active" : "btn-outline"}`} disabled={busyId === post.id} aria-pressed={Boolean(liked[post.id])} onClick={() => void toggleLike(post.id)}><ThumbsUp size={15} fill={liked[post.id] ? "currentColor" : "none"}/><span>{liked[post.id] ? (isEn ? "Liked" : "Đã thích") : (isEn ? "Like" : "Thích")}</span><span className="forum-count">{likeCounts[post.id] ?? post.reactionCount ?? 0}</span></button>
        <button type="button" className={`btn btn-outline forum-state-btn ${expanded[post.id] ? "is-open" : ""}`} onClick={() => void toggleComments(post.id)}><MessageCircle size={15}/>{expanded[post.id] ? (isEn ? "Hide comments" : "Ẩn bình luận") : (isEn ? "Comments" : "Bình luận")}</button>
        <BookmarkButton itemId={post.id} itemType="forumPost" title={post.title} path="/forum" category={post.category}/>
        <button type="button" className="btn btn-outline forum-state-btn" onClick={() => void reportPost(post)}><Flag size={14}/>{isEn ? "Report" : "Báo cáo"}</button>
      </div></div>
      {expanded[post.id] && <div className="comment-thread"><h4>{isEn ? "Discussion" : "Thảo luận"}</h4>{!comments[post.id] ? <p className="muted">{isEn ? "Loading comments..." : "Đang tải bình luận..."}</p> : comments[post.id].length === 0 ? <p className="muted">{isEn ? "No comments yet." : "Chưa có bình luận."}</p> : comments[post.id].map((comment) => <div className="comment-row" key={comment.id}><strong>{comment.authorName}</strong><p>{comment.content}</p><span>{formatDate(comment.createdAt)}</span></div>)}{user && <div className="comment-compose"><textarea rows={2} maxLength={2000} value={commentDrafts[post.id] || ""} onChange={(event) => setCommentDrafts((current) => ({ ...current, [post.id]: event.target.value }))} placeholder={isEn ? "Write a comment..." : "Viết bình luận..."}/><button type="button" className="btn btn-primary" disabled={busyId === post.id || !(commentDrafts[post.id] || "").trim()} onClick={() => void submitComment(post.id)}><Send size={14}/>{isEn ? "Send" : "Gửi"}</button></div>}</div>}
    </article>)}</div>

    {open && <div className="forum-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !publishing) resetComposer(); }}>
      <section className="forum-composer-modal" role="dialog" aria-modal="true" aria-labelledby="forum-composer-title">
        <div className="forum-composer-head"><div><span className="eyebrow">STP COMMUNITY</span><h2 id="forum-composer-title">{isEn ? "Create a new post" : "Tạo bài viết mới"}</h2><p>{isEn ? "Share something useful with the community." : "Chia sẻ kiến thức và kinh nghiệm với cộng đồng."}</p></div><button type="button" className="forum-modal-close" onClick={resetComposer} disabled={publishing} aria-label={isEn ? "Close" : "Đóng"}><X size={19}/></button></div>
        <form onSubmit={(event) => void submitPost(event)} className="forum-composer-form">
          <div className="field"><label htmlFor="forum-title">{isEn ? "Title" : "Tiêu đề"}</label><input id="forum-title" value={title} maxLength={120} minLength={6} onChange={(event) => setTitle(event.target.value)} placeholder={isEn ? "What would you like to share?" : "Bạn muốn chia sẻ điều gì?"} required/></div>
          <div className="field"><label htmlFor="forum-category">{isEn ? "Category" : "Danh mục"}</label><select id="forum-category" value={category} onChange={(event) => setCategory(event.target.value)}><option value="Học tập">{isEn ? "Study" : "Học tập"}</option><option value="Lập trình & công nghệ">{isEn ? "Programming & technology" : "Lập trình & công nghệ"}</option><option value="Kinh nghiệm sinh viên">{isEn ? "Student experience" : "Kinh nghiệm sinh viên"}</option><option value="Hỏi đáp">{isEn ? "Q&A" : "Hỏi đáp"}</option><option value="Học bổng & cơ hội">{isEn ? "Scholarships & opportunities" : "Học bổng & cơ hội"}</option></select></div>
          <div className="field"><label htmlFor="forum-content">{isEn ? "Content" : "Nội dung"}</label><textarea id="forum-content" rows={6} maxLength={6000} minLength={15} value={content} onChange={(event) => setContent(event.target.value)} placeholder={isEn ? "Write clearly and respectfully..." : "Viết nội dung rõ ràng, tôn trọng cộng đồng STP..."} required/></div>
          <div className="forum-attachment-picker"><label className="btn btn-outline forum-attach-btn"><ImagePlus size={16}/>{isEn ? "Attach image" : "Đính kèm ảnh"}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={onChooseImage} hidden/></label><span>{isEn ? "JPG, PNG or WebP · up to 4 MB" : "JPG, PNG hoặc WebP · tối đa 4 MB"}</span></div>
          {imagePreview && <div className="forum-image-preview"><Image src={imagePreview} alt={isEn ? "Selected attachment preview" : "Xem trước ảnh đính kèm"} width={600} height={400} sizes="(max-width: 760px) 100vw, 560px" unoptimized/><button type="button" className="forum-preview-remove" onClick={() => setImageFile(null)} aria-label={isEn ? "Remove image" : "Bỏ ảnh"}><X size={15}/></button></div>}
          {error && <div className="alert" role="status">{error}</div>}
          <div className="forum-composer-actions"><button type="button" className="btn btn-outline" onClick={resetComposer} disabled={publishing}>{isEn ? "Cancel" : "Hủy"}</button><button type="submit" className="btn btn-primary" disabled={publishing || title.trim().length < 6 || content.trim().length < 15}>{publishing ? (isEn ? "Publishing..." : "Đang đăng...") : <><Send size={14}/>{isEn ? "Publish post" : "Đăng bài"}</>}</button></div>
        </form>
      </section>
    </div>}
  </>;
}
