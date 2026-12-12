"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { addDoc, collection, deleteDoc, doc, getDocs, limit, orderBy, query, serverTimestamp, updateDoc } from "firebase/firestore";
import { Newspaper, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { logAdminAction } from "@/lib/audit-client";
import { syncSearchIndex } from "@/lib/search-client";

type NewsItem = { id: string; title: string; summary: string; category: string; status: "draft" | "published" | "archived"; publishedAt?: unknown; authorName?: string };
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
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingDelete, setPendingDelete] = useState<NewsItem | null>(null);
  const load = useCallback(async () => {
    await Promise.resolve();
    if (!db || !isAdmin) { setLoading(false); return; }
    setLoading(true); setLoadError(""); setError("");
    try {
      const snap = await getDocs(query(collection(db, "news"), orderBy("publishedAt", "desc"), limit(100)));
      setRows(snap.docs.map((item) => ({ id: item.id, ...item.data() } as NewsItem)));
    } catch { setLoadError(isEnRef.current ? "Unable to load news." : "Không thể tải tin tức."); }
    finally { setLoading(false); }
  }, [isAdmin]);
  useEffect(() => {
    if (authLoading || !accountReady) return;
    if (isAdmin) Promise.resolve().then(() => { void load(); });
    else Promise.resolve().then(() => setLoading(false));
  }, [authLoading, accountReady, isAdmin, load]);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !user) return;
    const cleanTitle = title.trim().slice(0, 160), cleanSummary = summary.trim().slice(0, 2000), cleanCategory = category.trim().slice(0, 60);
    if (cleanTitle.length < 3 || cleanSummary.length < 10 || !cleanCategory) { setError(isEn ? "Complete all fields; summary needs at least 10 characters." : "Vui lòng nhập đủ thông tin; mô tả cần ít nhất 10 ký tự."); return; }
    setBusy("new"); setError(""); setNotice("");
    try {
      const cleanAuthor = (user.displayName || "").trim().replace(/\s+/g, " ").slice(0, 60) || "STP Admin";
      const ref = await addDoc(collection(db, "news"), { title: cleanTitle, summary: cleanSummary, category: cleanCategory, status: "draft", authorName: cleanAuthor, publishedAt: serverTimestamp() });
      setRows((current) => [{ id: ref.id, title: cleanTitle, summary: cleanSummary, category: cleanCategory, status: "draft", authorName: cleanAuthor }, ...current]);
      setTitle(""); setSummary(""); setNotice(isEn ? "News draft created." : "Đã tạo bản nháp tin tức.");
      await logAdminAction("news.create", "news", ref.id, `Created news draft: ${cleanTitle}`);
    } catch { setError(isEn ? "Unable to create news draft." : "Không thể tạo bản nháp tin tức."); }
    finally { setBusy(null); }
  }
  async function setStatus(item: NewsItem, status: NewsItem["status"]) {
    if (!db) return;
    setBusy(item.id); setError(""); setNotice("");
    try {
      await updateDoc(doc(db, "news", item.id), { status });
      if (status === "published" && user) void syncSearchIndex(user, "news", item.id).catch(() => setError(isEn ? "News published, but search indexing is delayed." : "Tin đã xuất bản nhưng chỉ mục tìm kiếm chưa cập nhật."));
      setRows((current) => current.map((row) => row.id === item.id ? { ...row, status } : row));
      await logAdminAction(`news.${status}`, "news", item.id, `Changed news status to ${status}: ${item.title}`);
    } catch { setError(isEn ? "Unable to update this news item." : "Không thể cập nhật tin tức."); }
    finally { setBusy(null); }
  }
  function remove(item: NewsItem) {
    if (!db) return;
    setPendingDelete(item);
  }
  async function executeRemove() {
    if (!db || !pendingDelete) return;
    const item = pendingDelete;
    setBusy(item.id); setError(""); setNotice("");
    try {
      await deleteDoc(doc(db, "news", item.id));
      setRows((current) => current.filter((row) => row.id !== item.id));
      await logAdminAction("news.delete", "news", item.id, `Deleted news: ${item.title}`);
      setPendingDelete(null);
    } catch {
      setPendingDelete(null);
      setError(isEn ? "Unable to delete this news item." : "Không thể xóa tin tức này.");
    }
    finally { setBusy(null); }
  }
  if (authLoading || !accountReady) return <LoadingSkeleton rows={4} label={isEn ? "Checking permissions" : "Đang kiểm tra quyền"}/>;
  if (!isAdmin) return <section className="card card-pad"><EmptyState icon={ShieldAlert} title={isEn ? "Administrator only" : "Chỉ dành cho quản trị viên"} description={isEn ? "This area is restricted to verified STP administrators." : "Khu vực này chỉ dành cho quản trị viên STP đã xác minh."}/></section>;
  return <>
    <PageHeading eyebrow="CONTENT MANAGEMENT" title={isEn ? "News management" : "Quản lý tin tức"} description={isEn ? "Create news drafts, publish or archive announcements." : "Tạo tin tức dạng nháp, xuất bản hoặc lưu trữ thông báo."}/>
    {error && <div className="alert" role="status">{error}</div>}{loadError && !loading && rows.length > 0 && <div className="alert" role="status">{loadError}</div>}{notice && <div className="alert success" role="status">{notice}</div>}
    <form className="card card-pad" onSubmit={(event) => void create(event)}><h2 className="section-title"><Plus size={17}/>{isEn ? "Create news" : "Tạo tin tức"}</h2><div className="field"><label>{isEn ? "Title" : "Tiêu đề"}</label><input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} required/></div><div className="field"><label>{isEn ? "Category" : "Danh mục"}</label><input value={category} onChange={(event) => setCategory(event.target.value)} maxLength={60} required/></div><div className="field"><label>{isEn ? "Summary" : "Nội dung tóm tắt"}</label><textarea value={summary} onChange={(event) => setSummary(event.target.value)} rows={4} maxLength={2000} required/></div><button className="btn btn-primary" disabled={busy === "new"}>{isEn ? "Save draft" : "Lưu bản nháp"}</button></form>
    <div className="section-header" style={{marginTop:22}}><h2 className="section-title">{isEn ? "Existing news" : "Tin tức hiện có"}</h2><span className="badge">{rows.length}</span></div>
    {loading ? <LoadingSkeleton rows={5} label={isEn ? "Loading news" : "Đang tải tin tức"}/> : loadError && rows.length === 0 ? <ErrorState title={isEn ? "News could not be loaded" : "Không thể tải tin tức"} description={loadError} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : rows.length === 0 ? <section className="card"><EmptyState icon={Newspaper} title={isEn ? "No news items" : "Chưa có tin tức"} description={isEn ? "Create the first news draft above." : "Tạo bản tin đầu tiên ở phía trên."}/></section> : <div className="grid">{rows.map((item) => <article className="card item-card" key={item.id}><div className="item-meta"><span className="badge">{item.status}</span><span>{item.category}</span></div><h3>{item.title}</h3><p>{item.summary}</p><div className="toolbar">{item.status === "draft" && <button className="btn btn-primary" disabled={busy === item.id} onClick={() => void setStatus(item, "published")}>{isEn ? "Publish" : "Xuất bản"}</button>}{item.status === "published" && <button className="btn btn-outline" disabled={busy === item.id} onClick={() => void setStatus(item, "draft")}>{isEn ? "Unpublish" : "Gỡ xuất bản"}</button>}{item.status !== "archived" && <button className="btn btn-outline" disabled={busy === item.id} onClick={() => void setStatus(item, "archived")}>{isEn ? "Archive" : "Lưu trữ"}</button>}<button className="btn btn-danger" disabled={busy === item.id} onClick={() => remove(item)}><Trash2 size={13}/>{isEn ? "Delete" : "Xóa"}</button></div></article>)}</div>}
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
  </>;
}
