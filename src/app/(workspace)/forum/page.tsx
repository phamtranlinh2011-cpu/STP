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
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { Pagination, scrollToListAnchor } from "@/components/ui/pagination";
import { SortDropdown, type SortOption } from "@/components/ui/sort-dropdown";
import { BookmarkButton } from "@/components/layout/bookmark-button";
import { db, storage } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
import {
  ClientClaimConflictError,
  MemberAccountGateError,
  ensureVerifiedMemberActor,
} from "@/lib/firebase/onboarding";
import { getFirebaseErrorCode, isPermissionDeniedError } from "@/lib/firebase/onboarding-helpers.mjs";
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

function isSignedGcsUrl(url: string) {
  return url.includes("storage.googleapis.com") && /[?&](X-Goog-Signature|GoogleAccessId)=/.test(url);
}

const FORUM_PAGE_SIZE = 8;
const FORUM_BATCH_SIZE = 40;

export default function ForumPage() {
  const { user, accountReady, userRole, locale } = useApp();
  const isEn = locale === "en";
  const isAdmin = userRole === "admin" || userRole === "super_admin";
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
  const [imageLink, setImageLink] = useState("");
  const [notice, setNotice] = useState("");
  const [editingPost, setEditingPost] = useState<Post | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editCategory, setEditCategory] = useState("Học tập");
  const [editContent, setEditContent] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState("");
  const [reportingPost, setReportingPost] = useState<Post | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState("");
  const [deletingPost, setDeletingPost] = useState<Post | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const handledPostRef = useRef<string | null>(null);
  const lastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const fetchedCommentPostsRef = useRef<Set<string>>(new Set());
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const writeBtnRef = useRef<HTMLButtonElement | null>(null);
  const modalRef = useRef<HTMLElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const editTitleInputRef = useRef<HTMLInputElement | null>(null);
  const reportReasonInputRef = useRef<HTMLTextAreaElement | null>(null);
  const wasOpenRef = useRef(false);

  const imagePreviewRef = useRef("");

  const signPostMedia = useCallback(async (rows: Post[]) => {
    const resolveFallback = async (list: Post[]) => {
      return Promise.all(list.map(async (post) => {
        if (post.imageUrl && post.imageUrl.startsWith("https://") && !isSignedGcsUrl(post.imageUrl)) return post;
        if (post.imagePath && storage) {
          try {
            const url = await getDownloadURL(storageRef(storage, post.imagePath));
            return { ...post, imageUrl: url };
          } catch {
            return { ...post, imageUrl: undefined };
          }
        }
        if (post.imageUrl && post.imageUrl.startsWith("https://")) return post;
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
        if (post.imageUrl && post.imageUrl.startsWith("https://") && !isSignedGcsUrl(post.imageUrl)) return post;
        if (post.imagePath && storage) {
          try {
            const url = await getDownloadURL(storageRef(storage, post.imagePath));
            return { ...post, imageUrl: url };
          } catch {
            return { ...post, imageUrl: undefined };
          }
        }
        if (post.imageUrl && post.imageUrl.startsWith("https://")) return post;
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

  const loadDeepLinkedPost = useCallback((postId: string, loadedPosts: Post[]) => {
    if (!db || handledPostRef.current === postId) return;
    const rawIndex = loadedPosts.findIndex(post => post.id === postId);
    if (rawIndex >= 0) {
      handledPostRef.current = postId;
      Promise.resolve().then(() => {
        setExpanded(current => current[postId] ? current : ({ ...current, [postId]: true }));
        void loadComments(postId);
      });
      return;
    }
    handledPostRef.current = postId;
    void getDoc(doc(db, "forumPosts", postId)).then(async snap => {
      if (!snap.exists() || snap.data().status !== "published") return;
      const data = snap.data() as Omit<Post, "id">;
      const [signedPost] = await signPostMedia([{ id: postId, ...data }]);
      setPosts(current => current.some(post => post.id === postId) ? current : [signedPost, ...current]);
      setLikeCounts(current => ({ ...current, [postId]: Math.max(0, Number(data.reactionCount) || 0) }));
      setPage(1);
      setExpanded(current => ({ ...current, [postId]: true }));
      void loadComments(postId);
    }).catch(() => setError(isEnRef.current ? "Unable to open the requested post." : "Không thể mở bài viết được yêu cầu."));
  }, [loadComments, signPostMedia]);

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

  useEffect(() => {
    if (!editingPost) return;
    const frame = window.requestAnimationFrame(() => editTitleInputRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !editBusy) {
        setEditingPost(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [editingPost, editBusy]);

  useEffect(() => {
    if (!reportingPost) return;
    const frame = window.requestAnimationFrame(() => reportReasonInputRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !reportBusy) {
        setReportingPost(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [reportingPost, reportBusy]);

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
    if (sortBy !== "recent" || !db || !accountReady || !user?.emailVerified || posts.length === 0) return;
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
  }, [sortBy, user, accountReady, posts]);

  useEffect(() => {
    let active = true;
    async function loadLikes() {
      await Promise.resolve();
      if (!accountReady) return;
      if (!user || !user.emailVerified || !db) { if (active) setLiked({}); return; }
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
  }, [user, accountReady]);

  function clearPreviewUrl() {
    if (imagePreviewRef.current) {
      URL.revokeObjectURL(imagePreviewRef.current);
      imagePreviewRef.current = "";
    }
    setImagePreview("");
  }

  function resetComposer() {
    clearPreviewUrl();
    setTitle(""); setContent(""); setCategory("Học tập"); setImageFile(null); setImageLink(""); setError(""); setOpen(false);
  }

  function parseHttpsImageLink(raw: string): string | null {
    const trimmed = raw.trim();
    if (!trimmed) return "";
    if (trimmed.length > 2048 || /\s/.test(trimmed)) return null;
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === "https:" ? trimmed : null;
    } catch {
      return null;
    }
  }

  function onChooseImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] || null;
    event.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(file.type.toLowerCase())) {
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
        setImageLink("");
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
    const parsedImageLink = imageFile ? "" : parseHttpsImageLink(imageLink);
    if (parsedImageLink === null) {
      return setError(isEn ? "Image link must be a valid https:// URL (max 2048 characters)." : "Liên kết ảnh phải bắt đầu bằng https:// và hợp lệ (tối đa 2048 ký tự).");
    }
    setPublishing(true); setError("");
    let uploadedPath: string | null = null;
    let uploadedViaClient = false;
    let phase: "actor" | "upload" | "publish" = "actor";
    try {
      const { authorName } = await ensureVerifiedMemberActor(db, user, isEn);
      let imageUrl: string | undefined = parsedImageLink || undefined;
      if (imageFile) {
        phase = "upload";
        const useServerApi = await isFirebaseAdminAvailable();
        let uploadResponse: Response | null = null;
        if (useServerApi) {
          const token = await user.getIdToken();
          const form = new FormData(); form.append("purpose", "forum"); form.append("file", imageFile);
          uploadResponse = await fetch("/api/media/upload", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form, cache: "no-store" });
        }
        if (!uploadResponse || uploadResponse.status === 503) {
          if (!storage) {
            throw new Error(isEn ? "Firebase Storage is not configured for image uploads." : "Chưa cấu hình Firebase Storage để tải ảnh lên.");
          }
          const ext = imageFile.type === "image/png"
            ? "png"
            : imageFile.type === "image/webp"
              ? "webp"
              : imageFile.type === "image/gif"
                ? "gif"
                : "jpg";
          const safeFileName = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}.${ext}`;
          const clientPath = `forum-images/${user.uid}/${safeFileName}`;
          const fileRef = storageRef(storage, clientPath);
          await uploadBytes(fileRef, imageFile, { contentType: imageFile.type });
          imageUrl = await getDownloadURL(fileRef);
          uploadedPath = clientPath;
          uploadedViaClient = true;
        } else {
          const uploaded = await uploadResponse.json() as { path?: string; signedUrl?: string; message?: string };
          if (!uploadResponse.ok || !uploaded.path || !uploaded.signedUrl) throw new Error(uploaded.message || "Image upload failed");
          uploadedPath = uploaded.path; imageUrl = uploaded.signedUrl;
        }
      }
      phase = "publish";
      const safeImagePath = uploadedPath && /^forum-images\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9._-]{1,160}$/.test(uploadedPath)
        ? uploadedPath
        : undefined;
      const safeImageUrl = (uploadedViaClient || Boolean(parsedImageLink)) && imageUrl && imageUrl.startsWith("https://") && imageUrl.length <= 2048
        ? imageUrl
        : undefined;
      const ref = await addDoc(collection(db, "forumPosts"), {
        title: cleanTitle, content: cleanContent, category: cleanCategory,
        authorId: user.uid, authorName, createdAt: serverTimestamp(), status: "published", reactionCount: 0,
        ...(safeImagePath ? { imagePath: safeImagePath } : {}),
        ...(safeImageUrl ? { imageUrl: safeImageUrl } : {}),
      });
      void syncSearchIndex(user, "forumPosts", ref.id).catch(() => setError(isEn ? "Post published, but search indexing is delayed. Please retry later." : "Bài viết đã đăng nhưng chỉ mục tìm kiếm chưa cập nhật. Vui lòng thử lại sau."));
      setPosts((current) => [{ id: ref.id, title: cleanTitle, content: cleanContent, category: cleanCategory, authorId: user.uid, authorName, createdAt: new Date(), ...(safeImagePath ? { imagePath: safeImagePath } : {}), ...(imageUrl ? { imageUrl } : {}), reactionCount: 0 }, ...current]);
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
      const errCode = getFirebaseErrorCode(err);
      if (err instanceof MemberAccountGateError || err instanceof ClientClaimConflictError) {
        setError(err.message);
      } else if (phase === "upload" || errCode.startsWith("storage/")) {
        if (errCode === "storage/unauthorized") {
          setError(isEn ? "Permission denied when uploading image to Firebase Storage. Verify your session or Storage Rules." : "Không có quyền tải ảnh lên Firebase Storage. Hãy kiểm tra phiên đăng nhập hoặc Storage Rules.");
        } else if (errCode === "storage/unknown" || errCode === "storage/bucket-not-found" || errCode === "storage/retry-limit-exceeded") {
          setError(isEn ? "Firebase Storage is not activated on this project yet, so file uploads cannot run. Remove the selected file to paste an https:// image link below or publish without an image." : "Firebase Storage chưa được kích hoạt trên dự án này nên chưa thể tải tệp ảnh lên. Bạn hãy bỏ tệp vừa chọn để dán liên kết ảnh https:// bên dưới hoặc đăng bài không kèm ảnh.");
        } else {
          setError(err instanceof Error && err.message ? err.message : (isEn ? "Image upload failed. Please try again." : "Không tải được ảnh. Vui lòng thử lại."));
        }
      } else if (isPermissionDeniedError(err)) {
        logFirestoreError(err, OperationType.CREATE, "forumPosts");
        setError(isEn ? "Unable to publish: Firestore denied permission. Ensure your email is verified and profile activation succeeded." : "Không thể đăng bài: Firestore từ chối quyền truy cập. Hãy đảm bảo tài khoản đã xác minh email và kích hoạt hồ sơ thành công.");
      } else {
        setError(err instanceof Error && err.message ? err.message : (isEn ? "Unable to publish this post. Please try again." : "Không thể đăng bài. Vui lòng thử lại."));
      }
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
    if (!user.emailVerified) return setError(isEn ? "Verify your email before commenting." : "Vui lòng xác minh email trước khi bình luận.");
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
        const { authorName } = await ensureVerifiedMemberActor(db, user, isEn);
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
      if (err instanceof MemberAccountGateError || err instanceof ClientClaimConflictError) {
        setError(err.message);
      } else {
        setError(isEn ? "Unable to submit comment." : "Không thể gửi bình luận.");
        if (isPermissionDeniedError(err)) logFirestoreError(err, OperationType.CREATE, "forumComments");
      }
    } finally { setBusyId(null); }
  }

  async function toggleLike(postId: string) {
    if (!user || !db) return setError(isEn ? "Sign in to react to a post." : "Đăng nhập để thích bài viết.");
    if (!user.emailVerified) return setError(isEn ? "Verify your email before reacting to a post." : "Vui lòng xác minh email trước khi thích bài viết.");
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
        const { authorName } = await ensureVerifiedMemberActor(database, user, isEn);
        const postRef = doc(database, "forumPosts", postId);
        const reactionRef = doc(database, "forumReactions", `${postId}_${user.uid}`);

        let isCurrentlyLiked = Boolean(liked[postId]);
        try {
          const exactSnap = await getDocs(
            query(collection(database, "forumReactions"), where("uid", "==", user.uid), where("postId", "==", postId), limit(1)),
          );
          isCurrentlyLiked = !exactSnap.empty;
        } catch {
          try {
            const allSnap = await getDocs(
              query(collection(database, "forumReactions"), where("uid", "==", user.uid), limit(500)),
            );
            isCurrentlyLiked = allSnap.docs.some((entry) => entry.data()?.postId === postId);
          } catch {
            // Keep existing local reaction state if list query fails transiently.
          }
        }

        const outcome = await runTransaction(database, async (tx) => {
          const postSnap = await tx.get(postRef);
          if (!postSnap.exists() || postSnap.data()?.status !== "published") {
            throw new Error(isEn ? "Post not found." : "Không tìm thấy bài viết.");
          }
          const currentCount = Math.max(0, Number(postSnap.data()?.reactionCount) || 0);
          if (isCurrentlyLiked) {
            tx.delete(reactionRef);
            if (currentCount > 0) {
              const nextCount = currentCount - 1;
              tx.update(postRef, { reactionCount: nextCount });
              return { liked: false, count: nextCount };
            }
            return { liked: false, count: 0 };
          }
          const nextCount = currentCount + 1;
          tx.set(reactionRef, { postId, uid: user.uid, createdAt: serverTimestamp() });
          tx.update(postRef, { reactionCount: nextCount });
          return { liked: true, count: nextCount };
        });
        if (outcome.liked) {
          const targetPost = posts.find(post => post.id === postId);
          if (targetPost && targetPost.authorId && targetPost.authorId !== user.uid) {
            void addDoc(collection(database, "notifications"), {
              uid: targetPost.authorId,
              title: "New like",
              body: `${authorName} liked your post.`.slice(0, 500),
              isRead: false,
              type: "like",
              actorUid: user.uid,
              actorName: authorName,
              targetType: "forumPost",
              targetId: postId,
              href: `/forum?post=${postId}`,
              createdAt: serverTimestamp(),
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
      if (err instanceof MemberAccountGateError || err instanceof ClientClaimConflictError) {
        setError(err.message);
      } else if (isPermissionDeniedError(err)) {
        logFirestoreError(err, OperationType.UPDATE, `forumPosts/${postId}`);
        setError(isEn ? "Unable to update like: please make sure your email is verified and refresh the page." : "Không thể cập nhật lượt thích: vui lòng đảm bảo tài khoản đã xác minh email và tải lại trang.");
      } else {
        setError(err instanceof Error ? err.message : (isEn ? "Unable to update reaction." : "Không thể cập nhật lượt thích."));
      }
    } finally { setBusyId(null); }
  }

  function reportPost(post: Post) {
    setNotice("");
    if (!user || !db) {
      setError(isEn ? "Sign in to report a post." : "Đăng nhập để báo cáo bài viết.");
      return;
    }
    if (post.authorId === user.uid) {
      setError(isEn ? "You cannot report your own post." : "Bạn không thể tự báo cáo bài viết của chính mình.");
      return;
    }
    setError("");
    setReportError("");
    setReportReason("");
    setReportingPost(post);
  }

  async function submitReportPost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !db || !reportingPost) return;
    if (!user.emailVerified) {
      setReportError(isEn ? "Verify your email before reporting a post." : "Vui lòng xác minh email trước khi báo cáo bài viết.");
      return;
    }
    if (reportingPost.authorId === user.uid) {
      setReportError(isEn ? "You cannot report your own post." : "Bạn không thể tự báo cáo bài viết của chính mình.");
      return;
    }
    const clean = reportReason.trim().slice(0, 1000);
    if (clean.length < 5) {
      setReportError(isEn ? "The report reason needs at least 5 characters." : "Lý do báo cáo cần ít nhất 5 ký tự.");
      return;
    }
    setReportBusy(true);
    setReportError("");
    try {
      await ensureVerifiedMemberActor(db, user, isEn);
      await addDoc(collection(db, "reports"), {
        reporterId: user.uid,
        targetId: reportingPost.id,
        targetType: "forumPost",
        reason: clean,
        createdAt: serverTimestamp(),
        status: "open",
      });
      setReportingPost(null);
      setReportReason("");
      setNotice(isEn ? "Report submitted for admin review." : "Đã gửi báo cáo để quản trị viên xem xét.");
    } catch (err) {
      setReportError(
        err instanceof MemberAccountGateError || err instanceof ClientClaimConflictError
          ? err.message
          : (isEn ? "Unable to submit report." : "Không thể gửi báo cáo."),
      );
    } finally {
      setReportBusy(false);
    }
  }

  function editPost(post: Post) {
    if (!db || !user || post.authorId !== user.uid) return;
    setError("");
    setNotice("");
    setEditError("");
    setEditTitle(post.title);
    setEditCategory(post.category || "Học tập");
    setEditContent(post.content);
    setEditingPost(post);
  }

  async function submitEditPost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !user || !editingPost) return;
    const cleanTitle = editTitle.trim().slice(0, 120);
    const cleanContent = editContent.trim().slice(0, 6000);
    const cleanCategory = editCategory.trim().slice(0, 60) || editingPost.category;
    if (cleanTitle.length < 6 || cleanContent.length < 15) {
      setEditError(isEn ? "Title must contain at least 6 characters and content at least 15." : "Tiêu đề cần ít nhất 6 ký tự và nội dung ít nhất 15 ký tự.");
      return;
    }
    setEditBusy(true);
    setEditError("");
    try {
      await ensureVerifiedMemberActor(db, user, isEn);
      await updateDoc(doc(db, "forumPosts", editingPost.id), {
        title: cleanTitle,
        content: cleanContent,
        category: cleanCategory,
        updatedAt: serverTimestamp(),
      });
      void syncSearchIndex(user, "forumPosts", editingPost.id).catch(() =>
        setError(isEn ? "Post updated, but search indexing is delayed." : "Bài viết đã sửa nhưng chỉ mục tìm kiếm chưa cập nhật."),
      );
      setPosts((current) =>
        current.map((row) =>
          row.id === editingPost.id
            ? { ...row, title: cleanTitle, content: cleanContent, category: cleanCategory, updatedAt: new Date() }
            : row,
        ),
      );
      setEditingPost(null);
      setNotice(isEn ? "Post updated." : "Đã cập nhật bài viết.");
    } catch (err) {
      setEditError(
        err instanceof MemberAccountGateError || err instanceof ClientClaimConflictError
          ? err.message
          : (isEn ? "Unable to edit this post." : "Không thể chỉnh sửa bài viết."),
      );
    } finally {
      setEditBusy(false);
    }
  }

  function deletePost(post: Post) {
    if (!db || !user || post.authorId !== user.uid) return;
    setError("");
    setNotice("");
    setDeletingPost(post);
  }

  async function executeDeletePost() {
    if (!db || !deletingPost) return;
    const database = db;
    const target = deletingPost;
    setDeleteBusy(true);
    try {
      await deleteDoc(doc(database, "forumPosts", target.id));
      if (user) {
        void deleteDoc(doc(database, "forumReactions", `${target.id}_${user.uid}`)).catch(() => undefined);
        const commentsQuery = isAdmin
          ? query(collection(database, "forumComments"), where("postId", "==", target.id), limit(50))
          : query(collection(database, "forumComments"), where("postId", "==", target.id), where("authorId", "==", user.uid), limit(50));
        void getDocs(commentsQuery)
          .then((snap) => Promise.allSettled(snap.docs.map((entry) => deleteDoc(entry.ref))))
          .catch(() => undefined);
      }
      if (target.imagePath && storage) {
        void deleteObject(storageRef(storage, target.imagePath)).catch(() => undefined);
      }
      setPosts((current) => current.filter((row) => row.id !== target.id));
      setLikeCounts((current) => {
        const next = { ...current };
        delete next[target.id];
        return next;
      });
      setDeletingPost(null);
      setNotice(isEn ? "Post deleted." : "Đã xóa bài viết.");
    } catch {
      setDeletingPost(null);
      setError(isEn ? "Unable to delete this post." : "Không thể xóa bài viết.");
    } finally {
      setDeleteBusy(false);
    }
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

  const deepLinkedPageSyncedRef = useRef("");
  const highlightedPostRef = useRef("");

  useEffect(() => {
    if (loading || typeof window === "undefined") return;
    const postId = new URLSearchParams(window.location.search).get("post");
    if (!postId) return;
    loadDeepLinkedPost(postId, posts);
    const filteredIdx = filtered.findIndex(post => post.id === postId);
    if (filteredIdx >= 0 && deepLinkedPageSyncedRef.current !== postId) {
      deepLinkedPageSyncedRef.current = postId;
      const targetPage = Math.floor(filteredIdx / FORUM_PAGE_SIZE) + 1;
      Promise.resolve().then(() => setPage(targetPage));
    }
  }, [loading, posts, filtered, loadDeepLinkedPost]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const postId = new URLSearchParams(window.location.search).get("post");
    if (!postId || highlightedPostRef.current === postId || !pagedPosts.some(post => post.id === postId)) return;
    const timer = window.setTimeout(() => {
      const target = document.getElementById(postId);
      if (!target) return;
      highlightedPostRef.current = postId;
      target.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
      target.classList.add("search-target-highlight");
      window.setTimeout(() => target.classList.remove("search-target-highlight"), 2200);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [pagedPosts]);

  function handlePageChange(nextPage: number) {
    setPage(nextPage);
    scrollToListAnchor(listTopRef.current);
  }

  function handleSortChange(nextSort: SortOption) {
    setSortBy(nextSort);
    setPage(1);
  }

  return <>
    <PageHeading eyebrow="COMMUNITY DISCUSSION" title="Forum" description={isEn ? "A space for STP members to discuss, ask questions and share knowledge." : "Không gian trao đổi, hỏi đáp và chia sẻ kiến thức dành cho thành viên STP."} action={<button ref={writeBtnRef} type="button" className="btn btn-primary" onClick={() => { setError(""); setNotice(""); setOpen(true); }}><Plus size={15} aria-hidden="true"/>{isEn ? "Write a post" : "Viết bài"}</button>} />
    {error && !(!loading && posts.length === 0) && <div className="alert" role="status">{error}</div>}
    {notice && <div className="alert success" role="status">{notice}</div>}
    <div ref={listTopRef} className="toolbar search-sort-row pagination-anchor" style={{ marginBottom: 17 }} role="search"><div className="search-wrap"><Search size={16} aria-hidden="true"/><input className="search-input" value={queryText} onChange={(event) => { setQueryText(event.target.value); setPage(1); }} placeholder={isEn ? "Search posts..." : "Tìm trong bài viết..."} aria-label={isEn ? "Search forum posts" : "Tìm kiếm bài viết Forum"}/></div><SortDropdown value={sortBy} onChange={handleSortChange} isEn={isEn}/></div>
    <div className="grid forum-post-list">{loading ? <LoadingSkeleton rows={5} label={isEn ? "Loading forum posts" : "Đang tải bài viết Forum"}/> : error && posts.length === 0 ? <ErrorState title={isEn ? "Forum could not be loaded" : "Không thể tải Forum"} description={error} retry={() => void loadPosts()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : filtered.length === 0 ? <section className="card"><EmptyState icon={MessagesSquare} title={isEn ? "No matching posts" : "Chưa có bài viết phù hợp"} description={isEn ? "Be the first to share something useful." : "Hãy là người đầu tiên chia sẻ kiến thức với cộng đồng STP."}/></section> : pagedPosts.map((post) => <article className="card item-card forum-post-card" key={post.id} id={post.id}>
      {user?.uid === post.authorId && <div className="forum-post-actions"><button type="button" className="forum-icon-action" aria-label={isEn ? "Edit post" : "Sửa bài viết"} title={isEn ? "Edit" : "Sửa"} onClick={() => editPost(post)}><PencilLine size={16} aria-hidden="true"/></button><button type="button" className="forum-icon-action is-danger" aria-label={isEn ? "Delete post" : "Xóa bài viết"} title={isEn ? "Delete" : "Xóa"} onClick={() => deletePost(post)}><Trash2 size={16} aria-hidden="true"/></button></div>}
      <div className="item-meta forum-post-meta"><span className="badge badge-blue">{localizedCategory(post.category, isEn)}</span><span aria-hidden="true">·</span><span>{post.authorName}</span><span aria-hidden="true">·</span><span>{formatDate(post.createdAt)}</span>{Boolean(post.updatedAt) && <span className="forum-edited">· {isEn ? "Edited" : "Đã chỉnh sửa"}</span>}</div>
      <h3 className="forum-post-title">{post.title}</h3>
      <p className="forum-post-content">{post.content.length > 1000 ? post.content.slice(0, 1000) + "…" : post.content}</p>
      {post.imageUrl && <a href={post.imageUrl} target="_blank" rel="noreferrer" className="forum-attachment-link"><Image className="forum-attachment-image" src={post.imageUrl} alt={isEn ? "Post attachment" : "Ảnh đính kèm bài viết"} width={1200} height={900} sizes="(max-width: 760px) 100vw, 640px" loading="lazy" decoding="async" unoptimized/></a>}
      <div className="forum-post-footer"><div className="forum-post-actions-row">
        <button type="button" className={`btn forum-state-btn ${liked[post.id] ? "is-active" : "btn-outline"}`} disabled={busyId === post.id} aria-pressed={Boolean(liked[post.id])} onClick={() => void toggleLike(post.id)}><ThumbsUp size={15} fill={liked[post.id] ? "currentColor" : "none"} aria-hidden="true"/><span>{liked[post.id] ? (isEn ? "Liked" : "Đã thích") : (isEn ? "Like" : "Thích")}</span><span className="forum-count">{likeCounts[post.id] ?? post.reactionCount ?? 0}</span></button>
        <button type="button" className={`btn btn-outline forum-state-btn ${expanded[post.id] ? "is-open" : ""}`} aria-expanded={Boolean(expanded[post.id])} onClick={() => void toggleComments(post.id)}><MessageCircle size={15} aria-hidden="true"/>{expanded[post.id] ? (isEn ? "Hide comments" : "Ẩn bình luận") : (isEn ? "Comments" : "Bình luận")}</button>
        <BookmarkButton itemId={post.id} itemType="forumPost" title={post.title} path="/forum" category={post.category}/>
        {user?.uid !== post.authorId && <button type="button" className="btn btn-outline forum-state-btn" onClick={() => reportPost(post)}><Flag size={14} aria-hidden="true"/>{isEn ? "Report" : "Báo cáo"}</button>}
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
          {!imageFile && <div className="field"><label htmlFor="forum-image-link">{isEn ? "Or paste an HTTPS image link (optional)" : "Hoặc dán liên kết ảnh HTTPS (tùy chọn)"}</label><input id="forum-image-link" type="url" value={imageLink} maxLength={2048} onChange={(event) => setImageLink(event.target.value)} placeholder="https://example.com/photo.jpg"/></div>}
          {(imagePreview || parseHttpsImageLink(imageLink)) && <div className="forum-image-preview"><Image src={imagePreview || parseHttpsImageLink(imageLink) || ""} alt={isEn ? "Selected attachment preview" : "Xem trước ảnh đính kèm"} width={600} height={400} sizes="(max-width: 760px) 100vw, 560px" unoptimized/><button type="button" className="forum-preview-remove" onClick={() => { clearPreviewUrl(); setImageFile(null); setImageLink(""); }} aria-label={isEn ? "Remove image" : "Bỏ ảnh"}><X size={15} aria-hidden="true"/></button></div>}
          {error && <div className="alert" role="status">{error}</div>}
          <div className="forum-composer-actions"><button type="button" className="btn btn-outline" onClick={resetComposer} disabled={publishing}>{isEn ? "Cancel" : "Hủy"}</button><button type="submit" className="btn btn-primary" disabled={publishing || title.trim().length < 6 || content.trim().length < 15}>{publishing ? (isEn ? "Publishing..." : "Đang đăng...") : <><Send size={14} aria-hidden="true"/>{isEn ? "Publish post" : "Đăng bài"}</>}</button></div>
        </form>
      </section>
    </div>}

    {editingPost && <div className="forum-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !editBusy) setEditingPost(null); }}>
      <section className="forum-composer-modal" role="dialog" aria-modal="true" aria-labelledby="forum-edit-title">
        <div className="forum-composer-head"><div><span className="eyebrow">STP COMMUNITY</span><h2 id="forum-edit-title">{isEn ? "Edit post" : "Chỉnh sửa bài viết"}</h2><p>{isEn ? "Update your post details clearly." : "Cập nhật tiêu đề, danh mục và nội dung bài viết."}</p></div><button type="button" className="forum-modal-close" onClick={() => setEditingPost(null)} disabled={editBusy} aria-label={isEn ? "Close" : "Đóng"}><X size={19} aria-hidden="true"/></button></div>
        <form onSubmit={(event) => void submitEditPost(event)} className="forum-composer-form">
          <div className="field"><label htmlFor="forum-edit-post-title">{isEn ? "Title" : "Tiêu đề"}</label><input ref={editTitleInputRef} id="forum-edit-post-title" value={editTitle} maxLength={120} minLength={6} onChange={(event) => setEditTitle(event.target.value)} required/></div>
          <div className="field"><label htmlFor="forum-edit-post-category">{isEn ? "Category" : "Danh mục"}</label><select id="forum-edit-post-category" value={editCategory} onChange={(event) => setEditCategory(event.target.value)}><option value="Học tập">{isEn ? "Study" : "Học tập"}</option><option value="Lập trình & công nghệ">{isEn ? "Programming & technology" : "Lập trình & công nghệ"}</option><option value="Kinh nghiệm sinh viên">{isEn ? "Student experience" : "Kinh nghiệm sinh viên"}</option><option value="Hỏi đáp">{isEn ? "Q&A" : "Hỏi đáp"}</option><option value="Học bổng & cơ hội">{isEn ? "Scholarships & opportunities" : "Học bổng & cơ hội"}</option><option value="Bóc phốt">{isEn ? "Callout & Expose" : "Bóc phốt"}</option><option value="Review">Review</option><option value="Khác">{isEn ? "Other" : "Khác"}</option></select></div>
          <div className="field"><label htmlFor="forum-edit-post-content">{isEn ? "Content" : "Nội dung"}</label><textarea id="forum-edit-post-content" rows={6} maxLength={6000} minLength={15} value={editContent} onChange={(event) => setEditContent(event.target.value)} required/></div>
          {editError && <div className="alert" role="status">{editError}</div>}
          <div className="forum-composer-actions"><button type="button" className="btn btn-outline" onClick={() => setEditingPost(null)} disabled={editBusy}>{isEn ? "Cancel" : "Hủy"}</button><button type="submit" className="btn btn-primary" disabled={editBusy || editTitle.trim().length < 6 || editContent.trim().length < 15}>{editBusy ? (isEn ? "Saving..." : "Đang lưu...") : (isEn ? "Save changes" : "Lưu thay đổi")}</button></div>
        </form>
      </section>
    </div>}

    {reportingPost && <div className="forum-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !reportBusy) setReportingPost(null); }}>
      <section className="forum-composer-modal confirm-modal" role="dialog" aria-modal="true" aria-labelledby="forum-report-title">
        <div className="forum-composer-head"><div><span className="eyebrow">{isEn ? "COMMUNITY SAFETY" : "BÁO CÁO VI PHẠM"}</span><h2 id="forum-report-title">{isEn ? "Report post" : "Báo cáo bài viết"}</h2><p>{reportingPost.title}</p></div><button type="button" className="forum-modal-close" onClick={() => setReportingPost(null)} disabled={reportBusy} aria-label={isEn ? "Close" : "Đóng"}><X size={19} aria-hidden="true"/></button></div>
        <form onSubmit={(event) => void submitReportPost(event)} className="forum-composer-form">
          <div className="field"><label htmlFor="forum-report-reason">{isEn ? "Describe the issue (at least 5 characters)" : "Mô tả lý do báo cáo (ít nhất 5 ký tự)"}</label><textarea ref={reportReasonInputRef} id="forum-report-reason" rows={4} minLength={5} maxLength={1000} value={reportReason} onChange={(event) => setReportReason(event.target.value)} placeholder={isEn ? "Explain why this post violates community guidelines..." : "Nêu rõ nội dung vi phạm hoặc lý do cần quản trị viên xem xét..."} required/></div>
          {reportError && <div className="alert" role="status">{reportError}</div>}
          <div className="forum-composer-actions"><button type="button" className="btn btn-outline" onClick={() => setReportingPost(null)} disabled={reportBusy}>{isEn ? "Cancel" : "Hủy"}</button><button type="submit" className="btn btn-danger" disabled={reportBusy || reportReason.trim().length < 5}>{reportBusy ? (isEn ? "Submitting..." : "Đang gửi...") : (isEn ? "Submit report" : "Gửi báo cáo")}</button></div>
        </form>
      </section>
    </div>}

    <ConfirmModal
      open={Boolean(deletingPost)}
      eyebrow="STP COMMUNITY"
      title={isEn ? "Delete this post?" : "Xóa bài viết này?"}
      description={deletingPost
        ? (isEn ? `Are you sure you want to delete "${deletingPost.title}"? This action cannot be undone.` : `Bạn chắc chắn muốn xóa bài viết "${deletingPost.title}"? Thao tác này không thể hoàn tác.`)
        : ""}
      confirmLabel={deleteBusy ? (isEn ? "Deleting..." : "Đang xóa...") : (isEn ? "Delete post" : "Xóa bài viết")}
      cancelLabel={isEn ? "Cancel" : "Hủy"}
      tone="danger"
      busy={deleteBusy}
      onConfirm={() => void executeDeletePost()}
      onClose={() => { if (!deleteBusy) setDeletingPost(null); }}
    />
  </>;
}
