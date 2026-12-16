"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  updateDoc,
  type DocumentData,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { Newspaper, Pencil, Plus, ShieldAlert, Trash2, X } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { logAdminAction } from "@/lib/audit-client";
import { syncSearchIndex } from "@/lib/search-client";

type NewsItem = {
  id: string;
  title: string;
  summary: string;
  category: string;
  status: "draft" | "published" | "archived";
  publishedAt?: unknown;
  authorName?: string;
};

const NEWS_ADMIN_PAGE_SIZE = 50;

export default function AdminNewsPage() {
  const { user, authLoading, accountReady, userRole, locale } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const isAdmin = userRole === "admin" || userRole === "super_admin";
  const [rows, setRows] = useState<NewsItem[]>([]);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [category, setCategory] = useState("Thông báo");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingDelete, setPendingDelete] = useState<NewsItem | null>(null);

  const [editingItem, setEditingItem] = useState<NewsItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [editStatus, setEditStatus] = useState<NewsItem["status"]>("draft");
  const [editError, setEditError] = useState("");

  const lastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);

  const load = useCallback(async () => {
    await Promise.resolve();
    if (!db || !isAdmin) { setLoading(false); return; }
    setLoading(true);
    setLoadError("");
    setError("");
    lastDocRef.current = null;
    setHasMore(false);
    try {
      const snap = await getDocs(
        query(collection(db, "news"), orderBy("publishedAt", "desc"), limit(NEWS_ADMIN_PAGE_SIZE)),
      );
      lastDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
      setHasMore(snap.docs.length === NEWS_ADMIN_PAGE_SIZE);
      setRows(snap.docs.map((item) => ({ id: item.id, ...item.data() } as NewsItem)));
    } catch {
      setLoadError(isEnRef.current ? "Unable to load news." : "Không thể tải tin tức.");
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  const loadMore = useCallback(async () => {
    if (!db || !isAdmin || !lastDocRef.current || loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const snap = await getDocs(
        query(
          collection(db, "news"),
          orderBy("publishedAt", "desc"),
          startAfter(lastDocRef.current),
          limit(NEWS_ADMIN_PAGE_SIZE),
        ),
      );
      lastDocRef.current = snap.docs[snap.docs.length - 1] ?? lastDocRef.current;
      setHasMore(snap.docs.length === NEWS_ADMIN_PAGE_SIZE);
      const nextRows = snap.docs.map((item) => ({ id: item.id, ...item.data() } as NewsItem));
      if (nextRows.length > 0) {
        setRows((current) => {
          const seen = new Set(current.map((entry) => entry.id));
          const appended = nextRows.filter((entry) => !seen.has(entry.id));
          return appended.length > 0 ? [...current, ...appended] : current;
        });
      }
    } catch {
      setError(isEnRef.current ? "Unable to load more news items." : "Không thể tải thêm tin tức.");
    } finally {
      setLoadingMore(false);
    }
  }, [isAdmin, loadingMore]);

  useEffect(() => {
    if (authLoading || !accountReady) return;
    if (isAdmin) Promise.resolve().then(() => { void load(); });
    else Promise.resolve().then(() => setLoading(false));
  }, [authLoading, accountReady, isAdmin, load]);

  useEffect(() => {
    if (!editingItem) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && busy !== editingItem.id) setEditingItem(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingItem, busy]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !user) return;
    const cleanTitle = title.trim().slice(0, 160);
    const cleanSummary = summary.trim().slice(0, 2000);
    const cleanCategory = category.trim().slice(0, 60);
    if (cleanTitle.length < 3 || cleanSummary.length < 10 || !cleanCategory) {
      setError(
        isEn
          ? "Complete all fields; summary needs at least 10 characters."
          : "Vui lòng nhập đủ thông tin; mô tả cần ít nhất 10 ký tự.",
      );
      return;
    }
    setBusy("new");
    setError("");
    setNotice("");
    try {
      const cleanAuthor = (user.displayName || "").trim().replace(/\s+/g, " ").slice(0, 60) || "STP Admin";
      const ref = await addDoc(collection(db, "news"), {
        title: cleanTitle,
        summary: cleanSummary,
        category: cleanCategory,
        status: "draft",
        authorName: cleanAuthor,
        publishedAt: serverTimestamp(),
      });
      setRows((current) => [
        {
          id: ref.id,
          title: cleanTitle,
          summary: cleanSummary,
          category: cleanCategory,
          status: "draft",
          authorName: cleanAuthor,
        },
        ...current,
      ]);
      setTitle("");
      setSummary("");
      setNotice(isEn ? "News draft created." : "Đã tạo bản nháp tin tức.");
      await logAdminAction("news.create", "news", ref.id, `Created news draft: ${cleanTitle}`);
    } catch {
      setError(isEn ? "Unable to create news draft." : "Không thể tạo bản nháp tin tức.");
    } finally {
      setBusy(null);
    }
  }

  function openEdit(item: NewsItem) {
    setEditError("");
    setEditingItem(item);
    setEditTitle(item.title);
    setEditCategory(item.category);
    setEditSummary(item.summary);
    setEditStatus(item.status);
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !editingItem) return;
    const cleanTitle = editTitle.trim().slice(0, 160);
    const cleanSummary = editSummary.trim().slice(0, 2000);
    const cleanCategory = editCategory.trim().slice(0, 60);
    if (cleanTitle.length < 3 || cleanSummary.length < 10 || !cleanCategory) {
      setEditError(
        isEn
          ? "Complete all fields; summary needs at least 10 characters."
          : "Vui lòng nhập đủ thông tin; mô tả cần ít nhất 10 ký tự.",
      );
      return;
    }
    setBusy(editingItem.id);
    setEditError("");
    setError("");
    setNotice("");
    try {
      await updateDoc(doc(db, "news", editingItem.id), {
        title: cleanTitle,
        summary: cleanSummary,
        category: cleanCategory,
        status: editStatus,
      });
      if (editStatus === "published" && user) {
        void syncSearchIndex(user, "news", editingItem.id).catch(() =>
          setError(
            isEn
              ? "News updated, but search indexing is delayed."
              : "Tin đã cập nhật nhưng chỉ mục tìm kiếm chưa cập nhật.",
          ),
        );
      }
      setRows((current) =>
        current.map((row) =>
          row.id === editingItem.id
            ? { ...row, title: cleanTitle, summary: cleanSummary, category: cleanCategory, status: editStatus }
            : row,
        ),
      );
      await logAdminAction("news.update", "news", editingItem.id, `Updated news: ${cleanTitle}`);
      setNotice(isEn ? `Updated "${cleanTitle}".` : `Đã cập nhật tin "${cleanTitle}".`);
      setEditingItem(null);
    } catch {
      setEditError(
        isEn
          ? "Unable to update this news item. Archived news cannot be edited."
          : "Không thể cập nhật tin tức này (tin đã lưu trữ không thể chỉnh sửa).",
      );
    } finally {
      setBusy(null);
    }
  }

  async function setStatus(item: NewsItem, status: NewsItem["status"]) {
    if (!db) return;
    setBusy(item.id);
    setError("");
    setNotice("");
    try {
      await updateDoc(doc(db, "news", item.id), { status });
      if (status === "published" && user) {
        void syncSearchIndex(user, "news", item.id).catch(() =>
          setError(
            isEn
              ? "News published, but search indexing is delayed."
              : "Tin đã xuất bản nhưng chỉ mục tìm kiếm chưa cập nhật.",
          ),
        );
      }
      setRows((current) => current.map((row) => (row.id === item.id ? { ...row, status } : row)));
      await logAdminAction(`news.${status}`, "news", item.id, `Changed news status to ${status}: ${item.title}`);
    } catch {
      setError(isEn ? "Unable to update this news item." : "Không thể cập nhật tin tức.");
    } finally {
      setBusy(null);
    }
  }

  function remove(item: NewsItem) {
    if (!db) return;
    setPendingDelete(item);
  }

  async function executeRemove() {
    if (!db || !pendingDelete) return;
    const item = pendingDelete;
    setBusy(item.id);
    setError("");
    setNotice("");
    try {
      await deleteDoc(doc(db, "news", item.id));
      setRows((current) => current.filter((row) => row.id !== item.id));
      await logAdminAction("news.delete", "news", item.id, `Deleted news: ${item.title}`);
      setPendingDelete(null);
    } catch {
      setPendingDelete(null);
      setError(isEn ? "Unable to delete this news item." : "Không thể xóa tin tức này.");
    } finally {
      setBusy(null);
    }
  }

  if (authLoading || !accountReady) {
    return <LoadingSkeleton rows={4} label={isEn ? "Checking permissions" : "Đang kiểm tra quyền"} />;
  }
  if (!isAdmin) {
    return (
      <section className="card card-pad">
        <EmptyState
          icon={ShieldAlert}
          title={isEn ? "Administrator only" : "Chỉ dành cho quản trị viên"}
          description={isEn ? "This area is restricted to verified STP administrators." : "Khu vực này chỉ dành cho quản trị viên STP đã xác minh."}
        />
      </section>
    );
  }

  return (
    <>
      <PageHeading
        eyebrow="CONTENT MANAGEMENT"
        title={isEn ? "News management" : "Quản lý tin tức"}
        description={isEn ? "Create news drafts, edit existing posts, publish or archive announcements." : "Tạo tin tức dạng nháp, chỉnh sửa bài tin, xuất bản hoặc lưu trữ thông báo."}
      />
      {error && <div className="alert" role="status">{error}</div>}
      {loadError && !loading && rows.length > 0 && <div className="alert" role="status">{loadError}</div>}
      {notice && <div className="alert success" role="status">{notice}</div>}
      <form className="card card-pad" onSubmit={(event) => void create(event)}>
        <h2 className="section-title" style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
          <Plus size={17} aria-hidden="true" />
          {isEn ? "Create news" : "Tạo tin tức"}
        </h2>
        <div className="field">
          <label htmlFor="admin-news-title">{isEn ? "Title" : "Tiêu đề"}</label>
          <input id="admin-news-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} required />
        </div>
        <div className="field">
          <label htmlFor="admin-news-category">{isEn ? "Category" : "Danh mục"}</label>
          <input id="admin-news-category" value={category} onChange={(event) => setCategory(event.target.value)} maxLength={60} required />
        </div>
        <div className="field">
          <label htmlFor="admin-news-summary">{isEn ? "Summary" : "Nội dung tóm tắt"}</label>
          <textarea id="admin-news-summary" value={summary} onChange={(event) => setSummary(event.target.value)} rows={4} maxLength={2000} required />
        </div>
        <button className="btn btn-primary" disabled={busy === "new"}>{isEn ? "Save draft" : "Lưu bản nháp"}</button>
      </form>
      <div className="panel-head" style={{ marginTop: 22 }}>
        <h2 className="section-title">{isEn ? "Existing news" : "Tin tức hiện có"}</h2>
        <span className="badge">{rows.length}</span>
      </div>
      {loading ? (
        <LoadingSkeleton rows={5} label={isEn ? "Loading news" : "Đang tải tin tức"} />
      ) : loadError && rows.length === 0 ? (
        <ErrorState title={isEn ? "News could not be loaded" : "Không thể tải tin tức"} description={loadError} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"} />
      ) : rows.length === 0 ? (
        <section className="card">
          <EmptyState icon={Newspaper} title={isEn ? "No news items" : "Chưa có tin tức"} description={isEn ? "Create the first news draft above." : "Tạo bản tin đầu tiên ở phía trên."} />
        </section>
      ) : (
        <>
          <div className="grid">
            {rows.map((item) => {
              const statusLabel = item.status === "published" ? (isEn ? "Published" : "Đã xuất bản") : item.status === "archived" ? (isEn ? "Archived" : "Lưu trữ") : (isEn ? "Draft" : "Bản nháp");
              return (
                <article className="card item-card" key={item.id}>
                  <div className="item-meta">
                    <span className={`badge ${item.status === "published" ? "badge-green" : item.status === "draft" ? "badge-blue" : ""}`}>{statusLabel}</span>
                    <span>{item.category}</span>
                  </div>
                  <h3>{item.title}</h3>
                  <p>{item.summary}</p>
                  <div className="toolbar" style={{ marginTop: 14 }}>
                    {item.status !== "archived" && (
                      <button type="button" className="btn btn-outline" disabled={busy === item.id} onClick={() => openEdit(item)}>
                        <Pencil size={13} aria-hidden="true" />
                        {isEn ? "Edit" : "Chỉnh sửa"}
                      </button>
                    )}
                    {item.status === "draft" && (
                      <button type="button" className="btn btn-primary" disabled={busy === item.id} onClick={() => void setStatus(item, "published")}>
                        {isEn ? "Publish" : "Xuất bản"}
                      </button>
                    )}
                    {item.status === "published" && (
                      <button type="button" className="btn btn-outline" disabled={busy === item.id} onClick={() => void setStatus(item, "draft")}>
                        {isEn ? "Unpublish" : "Gỡ xuất bản"}
                      </button>
                    )}
                    {item.status !== "archived" && (
                      <button type="button" className="btn btn-outline" disabled={busy === item.id} onClick={() => void setStatus(item, "archived")}>
                        {isEn ? "Archive" : "Lưu trữ"}
                      </button>
                    )}
                    <button type="button" className="btn btn-danger" disabled={busy === item.id} onClick={() => remove(item)}>
                      <Trash2 size={13} />
                      {isEn ? "Delete" : "Xóa"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
          {hasMore && (
            <div className="admin-load-more-row">
              <button type="button" className="btn btn-outline" disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? (isEn ? "Loading more..." : "Đang tải thêm...") : (isEn ? "Load older news" : "Tải thêm tin tức")}
              </button>
            </div>
          )}
        </>
      )}

      {editingItem && (
        <div
          className="forum-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && busy !== editingItem.id) setEditingItem(null);
          }}
        >
          <section className="forum-composer-modal" role="dialog" aria-modal="true" aria-labelledby="admin-news-edit-title">
            <div className="forum-composer-head">
              <div>
                <span className="eyebrow">CONTENT MANAGEMENT</span>
                <h2 id="admin-news-edit-title">{isEn ? "Edit news item" : "Chỉnh sửa tin tức"}</h2>
                <p>{editingItem.title}</p>
              </div>
              <button
                type="button"
                className="forum-modal-close"
                disabled={busy === editingItem.id}
                onClick={() => setEditingItem(null)}
                aria-label={isEn ? "Close" : "Đóng"}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <form className="forum-composer-form" onSubmit={(event) => void saveEdit(event)}>
              <div className="field">
                <label htmlFor="edit-news-title">{isEn ? "Title" : "Tiêu đề"}</label>
                <input
                  id="edit-news-title"
                  value={editTitle}
                  onChange={(event) => setEditTitle(event.target.value)}
                  minLength={3}
                  maxLength={160}
                  required
                />
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="edit-news-category">{isEn ? "Category" : "Danh mục"}</label>
                  <input
                    id="edit-news-category"
                    value={editCategory}
                    onChange={(event) => setEditCategory(event.target.value)}
                    maxLength={60}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="edit-news-status">{isEn ? "Status" : "Trạng thái"}</label>
                  <select
                    id="edit-news-status"
                    value={editStatus}
                    onChange={(event) => setEditStatus(event.target.value as NewsItem["status"])}
                  >
                    <option value="draft">{isEn ? "Draft" : "Bản nháp"}</option>
                    <option value="published">{isEn ? "Published" : "Đã xuất bản"}</option>
                    <option value="archived">{isEn ? "Archived" : "Lưu trữ"}</option>
                  </select>
                </div>
              </div>
              <div className="field">
                <label htmlFor="edit-news-summary">{isEn ? "Summary" : "Nội dung tóm tắt"}</label>
                <textarea
                  id="edit-news-summary"
                  value={editSummary}
                  onChange={(event) => setEditSummary(event.target.value)}
                  rows={5}
                  minLength={10}
                  maxLength={2000}
                  required
                />
              </div>
              {editError && <div className="alert" role="status">{editError}</div>}
              <div className="forum-composer-actions">
                <button type="button" className="btn btn-outline" disabled={busy === editingItem.id} onClick={() => setEditingItem(null)}>
                  {isEn ? "Cancel" : "Hủy"}
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy === editingItem.id}>
                  {busy === editingItem.id ? (isEn ? "Saving..." : "Đang lưu...") : (isEn ? "Save changes" : "Lưu thay đổi")}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingDelete)}
        eyebrow={isEn ? "CONTENT MANAGEMENT" : "QUẢN LÝ TIN TỨC"}
        title={isEn ? "Delete this news item?" : "Xóa tin tức này?"}
        description={pendingDelete ? `${pendingDelete.title}` : ""}
        confirmLabel={busy && pendingDelete && busy === pendingDelete.id ? (isEn ? "Deleting..." : "Đang xóa...") : (isEn ? "Delete" : "Xóa")}
        cancelLabel={isEn ? "Cancel" : "Hủy"}
        tone="danger"
        busy={Boolean(pendingDelete && busy === pendingDelete.id)}
        onConfirm={() => void executeRemove()}
        onClose={() => { if (!busy) setPendingDelete(null); }}
      />
    </>
  );
}
