"use client";

import { useEffect, useMemo, useState } from "react";
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy,
  query, serverTimestamp, setDoc, updateDoc, where,
} from "firebase/firestore";
import { Flag, MessageCircle, MessagesSquare, PencilLine, Plus, Search, Send, ThumbsUp, Trash2 } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { BookmarkButton } from "@/components/layout/bookmark-button";
import { db } from "@/lib/firebase/client";
import { handleFirestoreError, OperationType } from "@/lib/firebase/errors";
import { useApp } from "@/components/providers/app-provider";
import { formatDate } from "@/lib/utils";

type Post = { id: string; title: string; content: string; authorId: string; authorName: string; category: string; createdAt?: unknown; updatedAt?: unknown };
type Comment = { id: string; postId: string; content: string; authorId: string; authorName: string; createdAt?: unknown };

function toMillis(ts: unknown): number {
  if (ts && typeof ts === "object" && "toMillis" in ts && typeof (ts as { toMillis?: unknown }).toMillis === "function") return (ts as { toMillis: () => number }).toMillis();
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
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const initialQuery = new URLSearchParams(window.location.search).get("q");
    if (initialQuery) setQueryText(initialQuery);
  }, []);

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
        if (active) setPosts(rows);
      } catch (err) {
        if (active) setError(isEn ? "Unable to load forum posts." : "Không thể tải bài viết từ Firestore.");
        if (err instanceof Error && /permission|insufficient/i.test(err.message)) handleFirestoreError(err, OperationType.LIST, "forumPosts");
      } finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [isEn]);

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

  async function submitPost() {
    if (!user || !db) return setError(isEn ? "Sign in to publish a post." : "Bạn cần đăng nhập để đăng bài.");
    if (!user.emailVerified) return setError(isEn ? "Verify your email before posting." : "Vui lòng xác minh email trước khi đăng bài.");
    const cleanTitle = title.trim().slice(0, 120);
    const cleanContent = content.trim().slice(0, 6000);
    const cleanCategory = category.trim().slice(0, 60);
    if (cleanTitle.length < 6 || cleanContent.length < 15) return setError(isEn ? "Title must contain at least 6 characters and content at least 15." : "Tiêu đề cần ít nhất 6 ký tự và nội dung ít nhất 15 ký tự.");
    try {
      const userSnap = await getDoc(doc(db, "users", user.uid));
      if (!userSnap.exists() || userSnap.data().status !== "active") return setError(isEn ? "Your member profile is not active." : "Hồ sơ thành viên chưa được kích hoạt.");
      const authorName = String(userSnap.data().fullName || "").trim().slice(0, 60);
      if (!authorName) return setError(isEn ? "Complete your member profile first." : "Vui lòng hoàn thiện hồ sơ thành viên trước.");
      const ref = await addDoc(collection(db, "forumPosts"), { title: cleanTitle, content: cleanContent, category: cleanCategory, authorId: user.uid, authorName, createdAt: serverTimestamp(), status: "published", reactionCount: 0 });
      setPosts((current) => [{ id: ref.id, title: cleanTitle, content: cleanContent, category: cleanCategory, authorId: user.uid, authorName, createdAt: new Date() }, ...current]);
      setTitle(""); setContent(""); setOpen(false); setError("");
    } catch (err) {
      setError(isEn ? "Unable to publish. Check your Firestore permissions." : "Không thể đăng bài. Kiểm tra quyền truy cập Firestore.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) handleFirestoreError(err, OperationType.CREATE, "forumPosts");
    }
  }

  async function loadComments(postId: string) {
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
      const userSnap = await getDoc(doc(db, "users", user.uid));
      if (!userSnap.exists() || userSnap.data().status !== "active") throw new Error("Member profile is not active");
      const authorName = String(userSnap.data().fullName || "").trim().slice(0, 60);
      if (!authorName) throw new Error("Member profile has no name");
      const ref = await addDoc(collection(db, "forumComments"), { postId, authorId: user.uid, authorName, content: clean, createdAt: serverTimestamp() });
      setComments((current) => ({ ...current, [postId]: [...(current[postId] || []), { id: ref.id, postId, authorId: user.uid, authorName, content: clean, createdAt: new Date() }] }));
      setCommentDrafts((current) => ({ ...current, [postId]: "" }));
      setError("");
    } catch (err) {
      setError(isEn ? "Unable to submit comment." : "Không thể gửi bình luận.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) handleFirestoreError(err, OperationType.CREATE, "forumComments");
    } finally { setBusyId(null); }
  }

  async function toggleLike(postId: string) {
    if (!user || !db) return setError(isEn ? "Sign in to react to a post." : "Đăng nhập để thích bài viết.");
    const reactionRef = doc(db, "forumReactions", `${postId}_${user.uid}`);
    setBusyId(postId);
    try {
      if (liked[postId]) {
        await deleteDoc(reactionRef);
        setLiked((current) => ({ ...current, [postId]: false }));
      } else {
        await setDoc(reactionRef, { postId, uid: user.uid, createdAt: serverTimestamp() });
        setLiked((current) => ({ ...current, [postId]: true }));
      }
    } catch (err) {
      setError(isEn ? "Unable to update reaction." : "Không thể cập nhật lượt thích.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) handleFirestoreError(err, OperationType.CREATE, "forumReactions");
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
      setPosts((current) => current.map((row) => row.id === post.id ? { ...row, title: cleanTitle, content: cleanContent } : row));
    } catch { setError(isEn ? "Unable to edit this post." : "Không thể chỉnh sửa bài viết."); }
  }

  async function deletePost(post: Post) {
    if (!db || !window.confirm(isEn ? "Delete this post?" : "Bạn chắc chắn muốn xóa bài viết này?")) return;
    try {
      await deleteDoc(doc(db, "forumPosts", post.id));
      setPosts((current) => current.filter((row) => row.id !== post.id));
    } catch { setError(isEn ? "Unable to delete this post." : "Không thể xóa bài viết."); }
  }

  const filtered = useMemo(() => posts.filter((post) => `${post.title} ${post.content} ${post.category} ${post.authorName}`.toLocaleLowerCase().includes(queryText.toLocaleLowerCase())), [posts, queryText]);

  return <>
    <PageHeading eyebrow="COMMUNITY DISCUSSION" title="Forum" description={isEn ? "A space for STP members to discuss, ask questions and share knowledge." : "Không gian trao đổi, hỏi đáp và chia sẻ kiến thức dành cho thành viên STP."} action={<button className="btn btn-primary" onClick={() => setOpen((value) => !value)}><Plus size={15}/>{isEn ? "Write a post" : "Viết bài"}</button>} />
    {open && <section className="card card-pad" style={{ marginBottom: 18 }}><div className="panel-head"><h2 className="section-title">{isEn ? "Create a post" : "Tạo bài viết mới"}</h2><span className="badge badge-blue">STP</span></div><div className="field"><label>{isEn ? "Title" : "Tiêu đề"}</label><input value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} placeholder={isEn ? "What would you like to share?" : "Bạn muốn chia sẻ điều gì?"}/></div><div className="field"><label>{isEn ? "Category" : "Danh mục"}</label><select value={category} onChange={(event) => setCategory(event.target.value)}><option>Học tập</option><option>Lập trình & công nghệ</option><option>Kinh nghiệm sinh viên</option><option>Hỏi đáp</option><option>Học bổng & cơ hội</option></select></div><div className="field"><label>{isEn ? "Content" : "Nội dung"}</label><textarea rows={5} maxLength={6000} value={content} onChange={(event) => setContent(event.target.value)} placeholder={isEn ? "Write clearly and respectfully..." : "Viết nội dung rõ ràng, tôn trọng cộng đồng..."}/></div><div className="toolbar"><button className="btn btn-primary" onClick={() => void submitPost()}><Send size={14}/>{isEn ? "Publish" : "Đăng bài"}</button><button className="btn btn-outline" onClick={() => setOpen(false)}>{isEn ? "Cancel" : "Hủy"}</button></div></section>}
    {error && <div className="alert">{error}</div>}
    <div className="toolbar" style={{ marginBottom: 17 }}><div className="search-wrap"><Search size={16}/><input className="search-input" value={queryText} onChange={(event) => setQueryText(event.target.value)} placeholder={isEn ? "Search posts..." : "Tìm trong bài viết..."}/></div><span className="badge">{posts.length} {isEn ? "posts" : "bài viết"}</span></div>
    <div className="grid">{loading ? <div className="card card-pad">{isEn ? "Loading posts..." : "Đang tải bài viết..."}</div> : filtered.length === 0 ? <section className="card"><EmptyState icon={MessagesSquare} title={isEn ? "No matching posts" : "Chưa có bài viết phù hợp"} description={isEn ? "Be the first to share something useful." : "Hãy là người đầu tiên chia sẻ kiến thức với cộng đồng STP."}/></section> : filtered.map((post) => <article className="card item-card" key={post.id} id={post.id}><div className="item-meta"><span className="badge badge-blue">{post.category}</span><span>·</span><span>{post.authorName}</span><span>·</span><span>{formatDate(post.createdAt)}</span></div><h3>{post.title}</h3><p style={{ whiteSpace: "pre-wrap" }}>{post.content.length > 1000 ? post.content.slice(0, 1000) + "…" : post.content}</p><div className="toolbar" style={{ marginTop: 12 }}><button type="button" className={`btn ${liked[post.id] ? "btn-primary" : "btn-outline"}`} disabled={busyId === post.id} onClick={() => void toggleLike(post.id)}><ThumbsUp size={14}/>{liked[post.id] ? (isEn ? "Liked" : "Đã thích") : (isEn ? "Like" : "Thích")}</button><button type="button" className="btn btn-outline" onClick={() => void toggleComments(post.id)}><MessageCircle size={14}/>{expanded[post.id] ? (isEn ? "Hide comments" : "Ẩn bình luận") : (isEn ? "Comments" : "Bình luận")}</button><BookmarkButton itemId={post.id} itemType="forumPost" title={post.title} path="/forum" category={post.category}/><button type="button" className="btn btn-outline" onClick={() => void reportPost(post)}><Flag size={14}/>{isEn ? "Report" : "Báo cáo"}</button>{user?.uid === post.authorId && <><button type="button" className="btn btn-outline" onClick={() => void editPost(post)}><PencilLine size={14}/>{isEn ? "Edit" : "Sửa"}</button><button type="button" className="btn btn-danger" onClick={() => void deletePost(post)}><Trash2 size={14}/>{isEn ? "Delete" : "Xóa"}</button></>}</div>{expanded[post.id] && <div className="comment-thread"><h4>{isEn ? "Discussion" : "Thảo luận"}</h4>{!comments[post.id] ? <p className="muted">{isEn ? "Loading comments..." : "Đang tải bình luận..."}</p> : comments[post.id].length === 0 ? <p className="muted">{isEn ? "No comments yet." : "Chưa có bình luận."}</p> : comments[post.id].map((comment) => <div className="comment-row" key={comment.id}><strong>{comment.authorName}</strong><p>{comment.content}</p><span>{formatDate(comment.createdAt)}</span></div>)}{user && <div className="comment-compose"><textarea rows={2} maxLength={2000} value={commentDrafts[post.id] || ""} onChange={(event) => setCommentDrafts((current) => ({ ...current, [post.id]: event.target.value }))} placeholder={isEn ? "Write a comment..." : "Viết bình luận..."}/><button type="button" className="btn btn-primary" disabled={busyId === post.id || !(commentDrafts[post.id] || "").trim()} onClick={() => void submitComment(post.id)}><Send size={14}/>{isEn ? "Send" : "Gửi"}</button></div>}</div>}</article>)}</div>
  </>;
}
