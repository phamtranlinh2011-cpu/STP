"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ChangeEvent } from "react";
import Image from "next/image";
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy,
  query, runTransaction, serverTimestamp, startAfter, updateDoc, where,
  type DocumentData, type QueryDocumentSnapshot,
} from "firebase/firestore";
import { deleteObject, getDownloadURL, ref as storageRef, uploadBytes } from "firebase/storage";
import {
  Flag, ImagePlus, MessageCircle, MessagesSquare, PencilLine, Plus, Search,
  Send, ThumbsUp, Trash2, X,
} from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { Pagination, scrollToListAnchor } from "@/components/ui/pagination";
import { SortDropdown, type SortOption } from "@/components/ui/sort-dropdown";
import { BookmarkButton } from "@/components/layout/bookmark-button";
import { db, storage } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
import { ensureClientMemberOnboarding } from "@/lib/firebase/onboarding";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";
import { syncSearchIndex } from "@/lib/search-client";
import { sortContentItems, toTimestampMs } from "@/lib/sort-items.mjs";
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
  const labels: Record<string, string> = {
    "Học tập": "Study",
    "Lập trình & công nghệ": "Programming & technology",
    "Kinh nghiệm sinh viên": "Student experience",
    "Hỏi đáp": "Q&A",
    "Học bổng & cơ hội": "Scholarships & opportunities",
    "Bóc phốt": "Callout & Expose",
    Review: "Review",
    "Khác": "Other",
  };
  return labels[category] || category;
}

const FORUM_PAGE_SIZE = 8;
const FORUM_BATCH_SIZE = 40;

export default function ForumPage() {
  const { user, locale } = useApp();
  const isEn = locale === "en";
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [category, setCategory] = useState("Học tập");
  const [open, setOpen] = useState(false);
  const [queryText, setQueryText] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("newest");
  const [latestCommentAt, setLatestCommentAt] = useState<Record<string, number>>({});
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
  const lastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const fetchedCommentPostsRef = useRef<Set<string>>(new Set());
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const writeBtnRef = useRef<HTMLButtonElement | null>(null);
  const modalRef = useRef<HTMLElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);

  const imagePreviewRef = useRef("");

  const signPostMedia = useCallback(async (rows: Post[]) => {
    const resolveFallback = async (list: Post[]) => {
      return Promise.all(list.map(async (post) => {
        if (post.imageUrl && post.imageUrl.startsWith("https://")) return post;
        if (post.imagePath && storage) {
          try {
            const url = await getDownloadURL(storageRef(storage, post.imagePath));
            return { ...post, imageUrl: url };
          } catch {
            return { ...post, imageUrl: undefined };
          }
        }
        return { ...post, imageUrl: undefined };
      }));
    };
    const ids = rows.filter(post => post.imagePath || post.imageUrl).map(post => post.id).slice(0, 30);
    if (!user || ids.length === 0) return rows;
    try {
      if (!(await isFirebaseAdminAvailable())) return resolveFallback(rows);
      const token = await user.getIdToken();
      const response = await fetch("/api/media/sign", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ postIds: ids }), cache: "no-store" });
      if (!response.ok) return resolveFallback(rows);
      const payload = await response.json() as { signed?: Array<{ postId: string; signedUrl: string }> };
      const signed = new Map((payload.signed || []).map(item => [item.postId, item.signedUrl]));
      return Promise.all(rows.map(async (post) => {
        const signedUrl = signed.get(post.id);
        if (signedUrl) return { ...post, imageUrl: signedUrl };
        if (post.imageUrl && post.imageUrl.startsWith("https://")) return post;
        if (post.imagePath && storage) {
          try {
            const url = await getDownloadURL(storageRef(storage, post.imagePath));
            return { ...post, imageUrl: url };
          } catch {
            return { ...post, imageUrl: undefined };
          }
        }
        return { ...post, imageUrl: undefined };
      }));
    } catch {
      return resolveFallback(rows);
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
        rows = snap.docs.map((item) => ({ id: item.id, ...item.data() } as Comment)).sort((a, b) => toTimestampMs(a.createdAt) - toTimestampMs(b.createdAt));
      }
      const latestMs = rows.reduce((max, item) => Math.max(max, toTimestampMs(item.createdAt)), 0);
      fetchedCommentPostsRef.current.add(postId);
      setLatestCommentAt((current) => ({ ...current, [postId]: Math.max(current[postId] ?? 0, latestMs) }));
      setComments((current) => ({ ...current, [postId]: rows }));
    } catch { setError(isEnRef.current ? "Unable to load comments." : "Không thể tải bình luận."); }
  }, [comments]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialQuery = params.get("q");
    if (initialQuery) {
      Promise.resolve().then(() => setQueryText(initialQuery));
    }
  }, []);

  useEffect(() => {
    const postId = new URLSearchParams(window.location.search).get("post");
    if (!postId || !db || handledPostRef.current === postId) return;
    const targetIndex = posts.findIndex(post => post.id === postId);
    if (targetIndex >= 0) {
      handledPostRef.current = postId;
      const targetPage = Math.floor(targetIndex / FORUM_PAGE_SIZE) + 1;
      Promise.resolve().then(() => {
        setPage(targetPage);
        setExpanded(current => current[postId] ? current : ({ ...current, [postId]: true }));
        void loadComments(postId);
      });
      return;
    }
    if (!posts.length) return;
    handledPostRef.current = postId;
    void getDoc(doc(db, "forumPosts", postId)).then(async snap => {
      if (!snap.exists() || snap.data().status !== "published") return;
      const data = snap.data() as Omit<Post, "id">;
      const [signedPost] = await signPostMedia([{ id: postId, ...data }]);
      setPosts(current => current.some(post => post.id === postId) ? current : [signedPost, ...current]);
      setPage(1);
      setExpanded(current => ({ ...current, [postId]: true }));
      void loadComments(postId);
    }).catch(() => setError(isEnRef.current ? "Unable to open the requested post." : "Không thể mở bài viết được yêu cầu."));
  }, [posts, loadComments, signPostMedia]);

  useEffect(() => {
    return () => {
      if (imagePreviewRef.current) URL.revokeObjectURL(imagePreviewRef.current);
    };
  }, []);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      const frame = window.requestAnimationFrame(() => titleInputRef.current?.focus());
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape" && !publishing) {
          setOpen(false);
          return;
        }
        if (event.key === "Tab" && modalRef.current) {
          const focusables = modalRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          );
          if (focusables.length === 0) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
      };
      window.addEventListener("keydown", onKeyDown);
      return () => {
        window.cancelAnimationFrame(frame);
        window.removeEventListener("keydown", onKeyDown);
      };
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      window.requestAnimationFrame(() => writeBtnRef.current?.focus());
    }
  }, [open, publishing]);

  const loadPosts = useCallback(async () => {
    await Promise.resolve();
    if (!db) { setLoading(false); return; }
    setLoading(true);
    setError("");
    lastDocRef.current = null;
    fetchedCommentPostsRef.current.clear();
    setLatestCommentAt({});
    setHasMore(false);
    try {
      let rows: Post[] = [];
      try {
        const snap = await getDocs(query(collection(db, "forumPosts"), where("status", "==", "published"), orderBy("createdAt", "desc"), limit(FORUM_BATCH_SIZE)));
        rows = snap.docs.map((item) => ({ id: item.id, ...item.data() } as Post));
        lastDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
        setHasMore(snap.docs.length === FORUM_BATCH_SIZE);
      } catch (indexErr) {
        const code = typeof indexErr === "object" && indexErr && "code" in indexErr ? String((indexErr as { code?: unknown }).code) : "";
        if (code === "failed-precondition" || (indexErr instanceof Error && /index/i.test(indexErr.message))) {
          const snap = await getDocs(query(collection(db, "forumPosts"), where("status", "==", "published"), limit(FORUM_BATCH_SIZE)));
          rows = snap.docs.map((item) => ({ id: item.id, ...item.data() } as Post)).sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
        } else throw indexErr;
      }
      const signedRows = await signPostMedia(rows);
      setPosts(signedRows);
      setLikeCounts(Object.fromEntries(rows.map(post => [post.id, Math.max(0, Number(post.reactionCount) || 0)])));
    } catch (err) {
      setError(isEnRef.current ? "Unable to load forum posts." : "Không thể tải bài viết từ Firestore.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) logFirestoreError(err, OperationType.LIST, "forumPosts");
    } finally { setLoading(false); }
  }, [signPostMedia]);

  const loadMorePosts = useCallback(async () => {
    if (!db || !lastDocRef.current || loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const snap = await getDocs(
        query(
          collection(db, "forumPosts"),
          where("status", "==", "published"),
          orderBy("createdAt", "desc"),
          startAfter(lastDocRef.current),
          limit(FORUM_BATCH_SIZE),
        ),
      );
      lastDocRef.current = snap.docs[snap.docs.length - 1] ?? lastDocRef.current;
      setHasMore(snap.docs.length === FORUM_BATCH_SIZE);
      const rawRows = snap.docs.map((item) => ({ id: item.id, ...item.data() } as Post));
      if (rawRows.length === 0) return;
      const signedRows = await signPostMedia(rawRows);
      setPosts((current) => {
        const seen = new Set(current.map((item) => item.id));
        const appended = signedRows.filter((item) => !seen.has(item.id));
        return appended.length > 0 ? [...current, ...appended] : current;
      });
      setLikeCounts((current) => ({
        ...current,
        ...Object.fromEntries(rawRows.map((post) => [post.id, Math.max(0, Number(post.reactionCount) || 0)])),
      }));
    } catch (err) {
      setError(isEnRef.current ? "Unable to load older posts." : "Không thể tải thêm bài viết cũ hơn.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) logFirestoreError(err, OperationType.LIST, "forumPosts");
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, signPostMedia]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadPosts();
    });
    return () => { active = false; };
  }, [loadPosts]);

  useEffect(() => {
    if (sortBy !== "recent" || !db || !user?.emailVerified || posts.length === 0) return;
    const database = db;
    const pendingIds = posts
      .map((post) => post.id)
      .filter((id) => !fetchedCommentPostsRef.current.has(id));
    if (pendingIds.length === 0) return;
    pendingIds.forEach((id) => fetchedCommentPostsRef.current.add(id));

    let active = true;
    const fetchLatestForPost = async (postId: string): Promise<[string, number]> => {
      try {
        const snap = await getDocs(
          query(collection(database, "forumComments"), where("postId", "==", postId), orderBy("createdAt", "desc"), limit(1)),
        );
        const latest = snap.docs.reduce((max, item) => Math.max(max, toTimestampMs(item.data()?.createdAt)), 0);
        return [postId, latest];
      } catch {
        try {
          const fallback = await getDocs(
            query(collection(database, "forumComments"), where("postId", "==", postId), limit(50)),
          );
          const latest = fallback.docs.reduce((max, item) => Math.max(max, toTimestampMs(item.data()?.createdAt)), 0);
          return [postId, latest];
        } catch {
          return [postId, 0];
        }
      }
    };

    void (async () => {
      const updates: Record<string, number> = {};
      for (let i = 0; i < pendingIds.length; i += 6) {
        const chunk = pendingIds.slice(i, i + 6);
        const pairs = await Promise.all(chunk.map((id) => fetchLatestForPost(id)));
        if (!active) return;
        for (const [id, ts] of pairs) {
          updates[id] = ts;
        }
      }
      if (!active || Object.keys(updates).length === 0) return;
      setLatestCommentAt((current) => {
        const next = { ...current };
        for (const [id, ts] of Object.entries(updates)) {
          next[id] = Math.max(current[id] ?? 0, ts);
        }
        return next;
      });
    })();

    return () => { active = false; };
  }, [sortBy, user, posts]);

  useEffect(() => {
    let active = true;
    async function loadLikes() {
      await Promise.resolve();
      if (!user || !db) { if (active) setLiked({}); return; }
      try {
        const snap = await getDocs(query(collection(db, "forumReactions"), where("uid", "==", user.uid), limit(100)));
        const nextLiked: Record<string, boolean> = {};
        snap.docs.forEach((entry) => {
          const postId = String(entry.data()?.postId || "");
          if (postId) nextLiked[postId] = true;
        });
        if (active) setLiked(nextLiked);
      } catch {
        if (active) setLiked({});
      }
    }
    void loadLikes();
    return () => { active = false; };
  }, [user]);

  function clearPreviewUrl() {
    if (imagePreviewRef.current) {
      URL.revokeObjectURL(imagePreviewRef.current);
      imagePreviewRef.current = "";
    }
    setImagePreview("");
  }

  function resetComposer() {
    clearPreviewUrl();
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
    void optimizeImageFile(file, 1600, 0.82)
      .catch(() => file)
      .then((chosen) => {
        clearPreviewUrl();
        const url = URL.createObjectURL(chosen);
        imagePreviewRef.current = url;
        setImageFile(chosen);
        setImagePreview(url);
      });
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
    let uploadedViaClient = false;
    try {
      let userSnap = await getDoc(doc(db, "users", user.uid));
      if (!userSnap.exists()) {
        await ensureClientMemberOnboarding(db, user);
        userSnap = await getDoc(doc(db, "users", user.uid));
      }
      if (!userSnap.exists() || userSnap.data().status !== "active") throw new Error("Member profile is not active");
      const authorName = String(userSnap.data().fullName || "").trim().slice(0, 60);
      if (!authorName) throw new Error("Member profile has no name");
      let imageUrl: string | undefined;
      if (imageFile) {
        const useServerApi = await isFirebaseAdminAvailable();
        let uploadResponse: Response | null = null;
        if (useServerApi) {
          const token = await user.getIdToken();
          const form = new FormData(); form.append("purpose", "forum"); form.append("file", imageFile);
          uploadResponse = await fetch("/api/media/upload", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form, cache: "no-store" });
        }
        if ((!uploadResponse || uploadResponse.status === 503) && storage) {
          const ext = imageFile.type === "image/png" ? "png" : imageFile.type === "image/webp" ? "webp" : "jpg";
          const safeFileName = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}.${ext}`;
          const clientPath = `forum-images/${user.uid}/${safeFileName}`;
          const fileRef = storageRef(storage, clientPath);
          await uploadBytes(fileRef, imageFile, { contentType: imageFile.type });
          imageUrl = await getDownloadURL(fileRef);
          uploadedPath = clientPath;
          uploadedViaClient = true;
        } else if (uploadResponse) {
          const uploaded = await uploadResponse.json() as { path?: string; signedUrl?: string; message?: string };
          if (!uploadResponse.ok || !uploaded.path || !uploaded.signedUrl) throw new Error(uploaded.message || "Image upload failed");
          uploadedPath = uploaded.path; imageUrl = uploaded.signedUrl;
        } else {
          throw new Error("Image upload failed");
        }
      }
      const ref = await addDoc(collection(db, "forumPosts"), {
        title: cleanTitle, content: cleanContent, category: cleanCategory,
        authorId: user.uid, authorName, createdAt: serverTimestamp(), status: "published", reactionCount: 0,
        ...(uploadedPath ? { imagePath: uploadedPath } : {}),
        ...(uploadedViaClient && imageUrl ? { imageUrl } : {}),
      });
      void syncSearchIndex(user, "forumPosts", ref.id).catch(() => setError(isEn ? "Post published, but search indexing is delayed. Please retry later." : "Bài viết đã đăng nhưng chỉ mục tìm kiếm chưa cập nhật. Vui lòng thử lại sau."));
      setPosts((current) => [{ id: ref.id, title: cleanTitle, content: cleanContent, category: cleanCategory, authorId: user.uid, authorName, createdAt: new Date(), ...(uploadedPath ? { imagePath: uploadedPath } : {}), ...(imageUrl ? { imageUrl } : {}), reactionCount: 0 }, ...current]);
      setLikeCounts(current => ({ ...current, [ref.id]: 0 }));
      setPage(1);
      resetComposer();
    } catch (err) {
      if (uploadedPath && user) {
        if (uploadedViaClient && storage) {
          try { await deleteObject(storageRef(storage, uploadedPath)); } catch { /* best-effort cleanup */ }
        } else {
          try { const token = await user.getIdToken(); await fetch("/api/media/upload", { method: "DELETE", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ path: uploadedPath }), cache: "no-store" }); } catch { /* best-effort cleanup */ }
        }
      }
      setError(err instanceof Error && /image|upload|tải ảnh/i.test(err.message)
        ? (err.message || (isEn ? "Image upload failed." : "Không tải được ảnh."))
        : (isEn ? "Unable to publish. Check your Firestore permissions." : "Không thể đăng bài. Kiểm tra quyền truy cập Firestore."));
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) logFirestoreError(err, OperationType.CREATE, "forumPosts");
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
      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      if (useServerApi) {
        const token = await user.getIdToken();
        response = await fetch("/api/forum/comment", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ postId, content: clean }),
          cache: "no-store",
        });
      }
      if (!response || response.status === 503) {
        let userSnap = await getDoc(doc(db, "users", user.uid));
        if (!userSnap.exists()) {
          await ensureClientMemberOnboarding(db, user);
          userSnap = await getDoc(doc(db, "users", user.uid));
        }
        const authorName = String(userSnap.data()?.fullName || user.displayName || "STP Member").trim().slice(0, 60);
        const commentRef = await addDoc(collection(db, "forumComments"), {
          postId,
          authorId: user.uid,
          authorName,
          content: clean,
          createdAt: serverTimestamp(),
        });
        const targetPost = posts.find(post => post.id === postId);
        if (targetPost && targetPost.authorId && targetPost.authorId !== user.uid) {
          void addDoc(collection(db, "notifications"), {
            uid: targetPost.authorId,
            title: "New comment",
            body: `${authorName}: ${clean}`.slice(0, 500),
            isRead: false,
            type: "comment",
            actorUid: user.uid,
            actorName: authorName,
            targetType: "forumPost",
            targetId: postId,
            href: `/forum?post=${postId}`,
            createdAt: serverTimestamp(),
          }).catch(() => {});
        }
        const nowMs = Date.now();
        fetchedCommentPostsRef.current.add(postId);
        setLatestCommentAt((current) => ({ ...current, [postId]: Math.max(current[postId] ?? 0, nowMs) }));
        setComments((current) => ({ ...current, [postId]: [...(current[postId] || []), { id: commentRef.id, postId, authorId: user.uid, authorName, content: clean, createdAt: new Date() }] }));
        setCommentDrafts((current) => ({ ...current, [postId]: "" }));
        setError("");
        return;
      }
      const result = await response.json() as Comment & { message?: string };
      if (!response.ok || !result.id) throw new Error(result.message || "Unable to submit comment");
      const nowMs = Date.now();
      fetchedCommentPostsRef.current.add(postId);
      setLatestCommentAt((current) => ({ ...current, [postId]: Math.max(current[postId] ?? 0, nowMs) }));
      setComments((current) => ({ ...current, [postId]: [...(current[postId] || []), { id: result.id, postId, authorId: user.uid, authorName: result.authorName, content: clean, createdAt: new Date() }] }));
      setCommentDrafts((current) => ({ ...current, [postId]: "" }));
      setError("");
    } catch (err) {
      setError(isEn ? "Unable to submit comment." : "Không thể gửi bình luận.");
      if (err instanceof Error && /permission|insufficient/i.test(err.message)) logFirestoreError(err, OperationType.CREATE, "forumComments");
    } finally { setBusyId(null); }
  }

  async function toggleLike(postId: string) {
    if (!user || !db) return setError(isEn ? "Sign in to react to a post." : "Đăng nhập để thích bài viết.");
    if (busyId === postId) return;
    setBusyId(postId);
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      if (useServerApi) {
        const token = await user.getIdToken();
        response = await fetch("/api/forum/reaction", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ postId }),
          cache: "no-store",
        });
      }
      if (!response || response.status === 503) {
        const database = db;
        const postRef = doc(database, "forumPosts", postId);
        const reactionRef = doc(database, "forumReactions", `${postId}_${user.uid}`);
        const outcome = await runTransaction(database, async (tx) => {
          const [postSnap, reactionSnap] = await Promise.all([tx.get(postRef), tx.get(reactionRef)]);
          if (!postSnap.exists() || postSnap.data()?.status !== "published") {
            throw new Error(isEn ? "Post not found." : "Không tìm thấy bài viết.");
          }
          const currentCount = Math.max(0, Number(postSnap.data()?.reactionCount) || 0);
          if (reactionSnap.exists()) {
            const nextCount = Math.max(0, currentCount - 1);
            tx.delete(reactionRef);
            tx.update(postRef, { reactionCount: nextCount });
            return { liked: false, count: nextCount };
          }
          const nextCount = currentCount + 1;
          tx.set(reactionRef, { postId, uid: user.uid, createdAt: serverTimestamp() });
          tx.update(postRef, { reactionCount: nextCount });
          return { liked: true, count: nextCount };
        });
        if (outcome.liked) {
          const targetPost = posts.find(post => post.id === postId);
          if (targetPost && targetPost.authorId && targetPost.authorId !== user.uid) {
            void getDoc(doc(database, "users", user.uid)).then(userSnap => {
              const actorName = String(userSnap.data()?.fullName || user.displayName || "STP Member").trim().slice(0, 60);
              return addDoc(collection(database, "notifications"), {
                uid: targetPost.authorId,
                title: "New like",
                body: `${actorName} liked your post.`,
                isRead: false,
                type: "like",
                actorUid: user.uid,
                actorName,
                targetType: "forumPost",
                targetId: postId,
                href: `/forum?post=${postId}`,
                createdAt: serverTimestamp(),
              });
            }).catch(() => {});
          }
        }
        setLiked(current => ({ ...current, [postId]: outcome.liked }));
        setLikeCounts(current => ({ ...current, [postId]: outcome.count }));
        setPosts(current => current.map(post => post.id === postId ? { ...post, reactionCount: outcome.count } : post));
        setError("");
        return;
      }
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

  const filtered = useMemo(() => {
    const matched = posts.filter((post) =>
      `${post.title} ${post.content} ${post.category} ${post.authorName}`
        .toLocaleLowerCase()
        .includes(queryText.toLocaleLowerCase()),
    );
    return sortContentItems(matched, sortBy, {
      getCreatedAt: (post) => post.createdAt,
      getInteractionAt: (post, createdMs) => {
        const loadedCommentMs = (comments[post.id] || []).reduce(
          (max, item) => Math.max(max, toTimestampMs(item.createdAt)),
          0,
        );
        return Math.max(
          latestCommentAt[post.id] ?? 0,
          loadedCommentMs,
          toTimestampMs(post.updatedAt),
          createdMs,
        );
      },
      getSecondaryScore: (post) => likeCounts[post.id] ?? Number(post.reactionCount) ?? 0,
    });
  }, [posts, queryText, sortBy, latestCommentAt, comments, likeCounts]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / FORUM_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedPosts = useMemo(
    () => filtered.slice((currentPage - 1) * FORUM_PAGE_SIZE, currentPage * FORUM_PAGE_SIZE),
    [filtered, currentPage],
  );

  function handlePageChange(nextPage: number) {
    setPage(nextPage);
    scrollToListAnchor(listTopRef.current);
  }

  function handleSortChange(nextSort: SortOption) {
    setSortBy(nextSort);
    setPage(1);
  }

  return <>
    <PageHeading eyebrow="COMMUNITY DISCUSSION" title="Forum" description={isEn ? "A space for STP members to discuss, ask questions and share knowledge." : "Không gian trao đổi, hỏi đáp và chia sẻ kiến thức dành cho thành viên STP."} action={<button ref={writeBtnRef} type="button" className="btn btn-primary" onClick={() => { setError(""); setOpen(true); }}><Plus size={15} aria-hidden="true"/>{isEn ? "Write a post" : "Viết bài"}</button>} />
    {error && !(!loading && posts.length === 0) && <div className="alert" role="status">{error}</div>}
    <div ref={listTopRef} className="toolbar search-sort-row pagination-anchor" style={{ marginBottom: 17 }} role="search"><div className="search-wrap"><Search size={16} aria-hidden="true"/><input className="search-input" value={queryText} onChange={(event) => { setQueryText(event.target.value); setPage(1); }} placeholder={isEn ? "Search posts..." : "Tìm trong bài viết..."} aria-label={isEn ? "Search forum posts" : "Tìm kiếm bài viết Forum"}/></div><SortDropdown value={sortBy} onChange={handleSortChange} isEn={isEn}/></div>
    <div className="grid forum-post-list">{loading ? <LoadingSkeleton rows={5} label={isEn ? "Loading forum posts" : "Đang tải bài viết Forum"}/> : error && posts.length === 0 ? <ErrorState title={isEn ? "Forum could not be loaded" : "Không thể tải Forum"} description={error} retry={() => void loadPosts()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : filtered.length === 0 ? <section className="card"><EmptyState icon={MessagesSquare} title={isEn ? "No matching posts" : "Chưa có bài viết phù hợp"} description={isEn ? "Be the first to share something useful." : "Hãy là người đầu tiên chia sẻ kiến thức với cộng đồng STP."}/></section> : pagedPosts.map((post) => <article className="card item-card forum-post-card" key={post.id} id={post.id}>
      {user?.uid === post.authorId && <div className="forum-post-actions"><button type="button" className="forum-icon-action" aria-label={isEn ? "Edit post" : "Sửa bài viết"} title={isEn ? "Edit" : "Sửa"} onClick={() => void editPost(post)}><PencilLine size={16} aria-hidden="true"/></button><button type="button" className="forum-icon-action is-danger" aria-label={isEn ? "Delete post" : "Xóa bài viết"} title={isEn ? "Delete" : "Xóa"} onClick={() => void deletePost(post)}><Trash2 size={16} aria-hidden="true"/></button></div>}
      <div className="item-meta forum-post-meta"><span className="badge badge-blue">{localizedCategory(post.category, isEn)}</span><span aria-hidden="true">·</span><span>{post.authorName}</span><span aria-hidden="true">·</span><span>{formatDate(post.createdAt)}</span>{Boolean(post.updatedAt) && <span className="forum-edited">· {isEn ? "Edited" : "Đã chỉnh sửa"}</span>}</div>
      <h3 className="forum-post-title">{post.title}</h3>
      <p className="forum-post-content">{post.content.length > 1000 ? post.content.slice(0, 1000) + "…" : post.content}</p>
      {post.imageUrl && <a href={post.imageUrl} target="_blank" rel="noreferrer" className="forum-attachment-link"><Image className="forum-attachment-image" src={post.imageUrl} alt={isEn ? "Post attachment" : "Ảnh đính kèm bài viết"} width={1200} height={900} sizes="(max-width: 760px) 100vw, 640px" loading="lazy" decoding="async" unoptimized/></a>}
      <div className="forum-post-footer"><div className="forum-post-actions-row">
        <button type="button" className={`btn forum-state-btn ${liked[post.id] ? "is-active" : "btn-outline"}`} disabled={busyId === post.id} aria-pressed={Boolean(liked[post.id])} onClick={() => void toggleLike(post.id)}><ThumbsUp size={15} fill={liked[post.id] ? "currentColor" : "none"} aria-hidden="true"/><span>{liked[post.id] ? (isEn ? "Liked" : "Đã thích") : (isEn ? "Like" : "Thích")}</span><span className="forum-count">{likeCounts[post.id] ?? post.reactionCount ?? 0}</span></button>
        <button type="button" className={`btn btn-outline forum-state-btn ${expanded[post.id] ? "is-open" : ""}`} aria-expanded={Boolean(expanded[post.id])} onClick={() => void toggleComments(post.id)}><MessageCircle size={15} aria-hidden="true"/>{expanded[post.id] ? (isEn ? "Hide comments" : "Ẩn bình luận") : (isEn ? "Comments" : "Bình luận")}</button>
        <BookmarkButton itemId={post.id} itemType="forumPost" title={post.title} path="/forum" category={post.category}/>
        <button type="button" className="btn btn-outline forum-state-btn" onClick={() => void reportPost(post)}><Flag size={14} aria-hidden="true"/>{isEn ? "Report" : "Báo cáo"}</button>
      </div></div>
      {expanded[post.id] && <div className="comment-thread"><h4>{isEn ? "Discussion" : "Thảo luận"}</h4>{!comments[post.id] ? <LoadingSkeleton rows={2} label={isEn ? "Loading comments" : "Đang tải bình luận"}/> : comments[post.id].length === 0 ? <p className="muted">{isEn ? "No comments yet." : "Chưa có bình luận."}</p> : comments[post.id].map((comment) => <div className="comment-row" key={comment.id}><strong>{comment.authorName}</strong><p>{comment.content}</p><span>{formatDate(comment.createdAt)}</span></div>)}{user && <div className="comment-compose"><textarea rows={2} maxLength={2000} value={commentDrafts[post.id] || ""} onChange={(event) => setCommentDrafts((current) => ({ ...current, [post.id]: event.target.value }))} placeholder={isEn ? "Write a comment..." : "Viết bình luận..."} aria-label={isEn ? "Write a comment" : "Viết bình luận"}/><button type="button" className="btn btn-primary" disabled={busyId === post.id || !(commentDrafts[post.id] || "").trim()} onClick={() => void submitComment(post.id)}><Send size={14} aria-hidden="true"/>{isEn ? "Send" : "Gửi"}</button></div>}</div>}
    </article>)}</div>
    {!loading && !(error && posts.length === 0) && (
      <Pagination
        currentPage={currentPage}
        totalPages={totalPages}
        totalItems={filtered.length}
        pageSize={FORUM_PAGE_SIZE}
        onPageChange={handlePageChange}
        isEn={isEn}
        itemLabel={isEn ? "posts" : "bài viết"}
        hasMore={hasMore}
        loadingMore={loadingMore}
        onLoadMore={() => void loadMorePosts()}
      />
    )}

    {open && <div className="forum-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !publishing) resetComposer(); }}>
      <section ref={modalRef} className="forum-composer-modal" role="dialog" aria-modal="true" aria-labelledby="forum-composer-title">
        <div className="forum-composer-head"><div><span className="eyebrow">STP COMMUNITY</span><h2 id="forum-composer-title">{isEn ? "Create a new post" : "Tạo bài viết mới"}</h2><p>{isEn ? "Share something useful with the community." : "Chia sẻ kiến thức và kinh nghiệm với cộng đồng."}</p></div><button type="button" className="forum-modal-close" onClick={resetComposer} disabled={publishing} aria-label={isEn ? "Close" : "Đóng"}><X size={19} aria-hidden="true"/></button></div>
        <form onSubmit={(event) => void submitPost(event)} className="forum-composer-form">
          <div className="field"><label htmlFor="forum-title">{isEn ? "Title" : "Tiêu đề"}</label><input ref={titleInputRef} id="forum-title" value={title} maxLength={120} minLength={6} onChange={(event) => setTitle(event.target.value)} placeholder={isEn ? "What would you like to share?" : "Bạn muốn chia sẻ điều gì?"} required/></div>
          <div className="field"><label htmlFor="forum-category">{isEn ? "Category" : "Danh mục"}</label><select id="forum-category" value={category} onChange={(event) => setCategory(event.target.value)}><option value="Học tập">{isEn ? "Study" : "Học tập"}</option><option value="Lập trình & công nghệ">{isEn ? "Programming & technology" : "Lập trình & công nghệ"}</option><option value="Kinh nghiệm sinh viên">{isEn ? "Student experience" : "Kinh nghiệm sinh viên"}</option><option value="Hỏi đáp">{isEn ? "Q&A" : "Hỏi đáp"}</option><option value="Học bổng & cơ hội">{isEn ? "Scholarships & opportunities" : "Học bổng & cơ hội"}</option><option value="Bóc phốt">{isEn ? "Callout & Expose" : "Bóc phốt"}</option><option value="Review">Review</option><option value="Khác">{isEn ? "Other" : "Khác"}</option></select></div>
          <div className="field"><label htmlFor="forum-content">{isEn ? "Content" : "Nội dung"}</label><textarea id="forum-content" rows={6} maxLength={6000} minLength={15} value={content} onChange={(event) => setContent(event.target.value)} placeholder={isEn ? "Write clearly and respectfully..." : "Viết nội dung rõ ràng, tôn trọng cộng đồng STP..."} required/></div>
          <div className="forum-attachment-picker"><label className="btn btn-outline forum-attach-btn"><ImagePlus size={16} aria-hidden="true"/>{isEn ? "Attach image" : "Đính kèm ảnh"}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" onChange={onChooseImage}/></label><span>{isEn ? "JPG, PNG or WebP · up to 4 MB" : "JPG, PNG hoặc WebP · tối đa 4 MB"}</span></div>
          {imagePreview && <div className="forum-image-preview"><Image src={imagePreview} alt={isEn ? "Selected attachment preview" : "Xem trước ảnh đính kèm"} width={600} height={400} sizes="(max-width: 760px) 100vw, 560px" unoptimized/><button type="button" className="forum-preview-remove" onClick={() => { clearPreviewUrl(); setImageFile(null); }} aria-label={isEn ? "Remove image" : "Bỏ ảnh"}><X size={15} aria-hidden="true"/></button></div>}
          {error && <div className="alert" role="status">{error}</div>}
          <div className="forum-composer-actions"><button type="button" className="btn btn-outline" onClick={resetComposer} disabled={publishing}>{isEn ? "Cancel" : "Hủy"}</button><button type="submit" className="btn btn-primary" disabled={publishing || title.trim().length < 6 || content.trim().length < 15}>{publishing ? (isEn ? "Publishing..." : "Đang đăng...") : <><Send size={14} aria-hidden="true"/>{isEn ? "Publish post" : "Đăng bài"}</>}</button></div>
        </form>
      </section>
    </div>}
  </>;
}
