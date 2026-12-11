"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collection, getDocs, limit, orderBy, query, startAfter, where, type DocumentData, type QueryDocumentSnapshot } from "firebase/firestore";
import { ArrowUpRight, CalendarClock, Search, SlidersHorizontal, Wrench } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { BookmarkButton } from "@/components/layout/bookmark-button";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { Pagination, scrollToListAnchor } from "@/components/ui/pagination";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
import { formatDate, safeExternalUrl } from "@/lib/utils";
import { normalizeSearchText } from "@/lib/search-index.mjs";
import { getHashTargetPage, includeSearchTarget, useSearchTargetHighlight } from "@/lib/search-target";

type ToolItem = { id: string; title: string; summary: string; category: string; pricing?: string; sourceUrl?: string; verified?: boolean; status?: string; createdAt?: unknown };
const categories = [
  { value: "all", stored: "Tất cả", vi: "Tất cả", en: "All" }, { value: "study", stored: "Học tập", vi: "Học tập", en: "Study" },
  { value: "coding", stored: "Lập trình", vi: "Lập trình", en: "Coding" }, { value: "ai", stored: "AI & Tự động hóa", vi: "AI & Tự động hóa", en: "AI & Automation" },
  { value: "design", stored: "Thiết kế", vi: "Thiết kế", en: "Design" }, { value: "utility", stored: "Tiện ích", vi: "Tiện ích", en: "Utilities" },
];
const TOOLS_PAGE_SIZE = 8;
const TOOLS_BATCH_SIZE = 40;

function toMillis(value: unknown): number {
  if (!value || typeof value !== "object" || !("toMillis" in value) || typeof (value as { toMillis?: unknown }).toMillis !== "function") return 0;
  return (value as { toMillis: () => number }).toMillis();
}

export default function ToolsPage() {
  const { userRole, locale } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const [items, setItems] = useState<ToolItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [error, setError] = useState("");
  const lastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const isAdmin = userRole === "admin" || userRole === "super_admin";

  useEffect(() => { const initial = new URLSearchParams(window.location.search).get("q"); if (initial) Promise.resolve().then(() => setSearch(initial)); }, []);
  const load = useCallback(async () => {
    await Promise.resolve();
    const en = isEnRef.current;
    if (!db) { setLoading(false); setError(en ? "Firebase is not configured." : "Firebase chưa được cấu hình."); return; }
    setLoading(true); setError("");
    lastDocRef.current = null;
    setHasMore(false);
    try {
      let rows: ToolItem[];
      try {
        const snapshot = await getDocs(query(collection(db, "tools"), where("status", "==", "published"), orderBy("createdAt", "desc"), limit(TOOLS_BATCH_SIZE)));
        rows = snapshot.docs.map(document => ({ id: document.id, ...document.data() } as ToolItem));
        lastDocRef.current = snapshot.docs[snapshot.docs.length - 1] ?? null;
        setHasMore(snapshot.docs.length === TOOLS_BATCH_SIZE);
      } catch (indexErr) {
        const code = typeof indexErr === "object" && indexErr && "code" in indexErr ? String((indexErr as { code?: unknown }).code) : "";
        if (code !== "failed-precondition" && !(indexErr instanceof Error && /index/i.test(indexErr.message))) throw indexErr;
        const fallback = await getDocs(query(collection(db, "tools"), where("status", "==", "published"), limit(TOOLS_BATCH_SIZE)));
        rows = fallback.docs.map(document => ({ id: document.id, ...document.data() } as ToolItem)).sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      }
      try { rows = await includeSearchTarget(db, "tools", rows); } catch { /* Keep the feed usable if a selected search result is unavailable. */ }
      setItems(rows);
      const targetPage = getHashTargetPage(rows, TOOLS_PAGE_SIZE);
      if (targetPage) setPage(targetPage);
    } catch (cause) {
      setError(isEnRef.current ? "Unable to load tools. Check your connection and retry." : "Không thể tải danh sách công cụ. Hãy kiểm tra kết nối và thử lại.");
      if (cause instanceof Error && /permission|insufficient/i.test(cause.message)) logFirestoreError(cause, OperationType.LIST, "tools");
    } finally { setLoading(false); }
  }, []);

  const loadMore = useCallback(async () => {
    if (!db || !lastDocRef.current || loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const snapshot = await getDocs(
        query(collection(db, "tools"), where("status", "==", "published"), orderBy("createdAt", "desc"), startAfter(lastDocRef.current), limit(TOOLS_BATCH_SIZE)),
      );
      lastDocRef.current = snapshot.docs[snapshot.docs.length - 1] ?? lastDocRef.current;
      setHasMore(snapshot.docs.length === TOOLS_BATCH_SIZE);
      const rows = snapshot.docs.map(document => ({ id: document.id, ...document.data() } as ToolItem));
      if (rows.length > 0) {
        setItems(current => {
          const seen = new Set(current.map(item => item.id));
          const appended = rows.filter(item => !seen.has(item.id));
          return appended.length > 0 ? [...current, ...appended] : current;
        });
      }
    } catch (cause) {
      setError(isEnRef.current ? "Unable to load more tools." : "Không thể tải thêm công cụ.");
      if (cause instanceof Error && /permission|insufficient/i.test(cause.message)) logFirestoreError(cause, OperationType.LIST, "tools");
    } finally { setLoadingMore(false); }
  }, [loadingMore]);

  useEffect(() => { Promise.resolve().then(() => { void load(); }); }, [load]);

  const filtered = useMemo(() => {
    const needle = normalizeSearchText(search);
    return items.filter(item => (category === "all" || item.category === categories.find(option => option.value === category)?.stored) && normalizeSearchText(`${item.title} ${item.summary} ${item.category} ${item.pricing ?? ""}`).includes(needle));
  }, [items, category, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / TOOLS_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedItems = useMemo(
    () => filtered.slice((currentPage - 1) * TOOLS_PAGE_SIZE, currentPage * TOOLS_PAGE_SIZE),
    [filtered, currentPage],
  );

  useEffect(() => {
    const onHashChange = () => {
      const targetPage = getHashTargetPage(filtered, TOOLS_PAGE_SIZE);
      if (targetPage) setPage(targetPage);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [filtered]);

  useSearchTargetHighlight(pagedItems);

  function handlePageChange(nextPage: number) {
    setPage(nextPage);
    scrollToListAnchor(listTopRef.current);
  }

  return <>
    <PageHeading eyebrow="STUDENT TOOLKIT" title={isEn ? "Student tools" : "Tool hỗ trợ sinh viên"} description={isEn ? "A curated collection of study, coding, design, AI and productivity tools for students." : "Tổng hợp công cụ học tập, lập trình, thiết kế, AI và tiện ích hữu ích đã được chọn lọc cho sinh viên."} action={isAdmin ? <Link href="/admin?tab=tools" className="btn btn-primary">{isEn ? "Manage tools" : "Quản lý Tool"}</Link> : undefined}/>
    <div ref={listTopRef} className="card card-pad pagination-anchor" style={{marginBottom:18}}><div className="toolbar" role="search"><div className="search-wrap"><Search size={16}/><input className="search-input" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder={isEn ? "Search study, coding or AI tools..." : "Tìm công cụ học tập, lập trình, AI..."} aria-label={isEn ? "Search tools" : "Tìm công cụ"}/></div><SlidersHorizontal size={17} color="var(--muted)" aria-hidden="true"/></div><div className="toolbar" style={{marginTop:13}} aria-label={isEn ? "Tool categories" : "Danh mục công cụ"}>{categories.map(item => <button key={item.value} type="button" aria-pressed={category === item.value} onClick={() => { setCategory(item.value); setPage(1); }} className={`btn ${category === item.value ? "btn-primary" : "btn-outline"}`} style={{minHeight:33,padding:"0 12px"}}>{isEn ? item.en : item.vi}</button>)}</div></div>
    {loading ? <LoadingSkeleton rows={5} label={isEn ? "Loading tools" : "Đang tải công cụ"}/> : error && items.length === 0 ? <ErrorState title={isEn ? "Tools could not be loaded" : "Không thể tải công cụ"} description={error} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : filtered.length === 0 ? <section className="card"><EmptyState icon={Wrench} title={isEn ? "No matching tools" : "Chưa có tool phù hợp"} description={isEn ? "Verified study and productivity tools published by STP will appear here." : "Ban quản trị STP sẽ cập nhật các công cụ học tập và tiện ích đã kiểm tra nguồn tại đây."}/></section> : <>
      {error && <div className="alert" role="status">{error}</div>}
      <div className="grid two-col">{pagedItems.map(item => { const safeUrl = safeExternalUrl(item.sourceUrl); return <article className="card item-card" key={item.id} id={item.id}><div className="item-meta"><span className="badge badge-blue">{item.category}</span>{item.verified && <span className="badge badge-green">{isEn ? "Source verified" : "Đã xác minh nguồn"}</span>}</div><h3>{item.title}</h3><p>{item.summary}</p><div className="item-footer"><span>{item.pricing || (isEn ? "View details" : "Xem chi tiết")}</span><span><CalendarClock size={13} style={{verticalAlign:"middle",marginRight:5}}/>{formatDate(item.createdAt)}</span></div><div className="toolbar" style={{marginTop:14}}><BookmarkButton itemId={item.id} itemType="tool" title={item.title} path="/tools" category={item.category}/>{safeUrl && <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="text-link" style={{display:"inline-block",marginTop:14}}>{isEn ? "Open tool" : "Truy cập công cụ"} <ArrowUpRight size={13} style={{verticalAlign:"middle"}}/></a>}</div></article>; })}</div>
      <Pagination
        currentPage={currentPage}
        totalPages={totalPages}
        totalItems={filtered.length}
        pageSize={TOOLS_PAGE_SIZE}
        onPageChange={handlePageChange}
        isEn={isEn}
        itemLabel={isEn ? "tools" : "công cụ"}
        hasMore={hasMore}
        loadingMore={loadingMore}
        onLoadMore={() => void loadMore()}
      />
    </>}
    <div className="notice" style={{marginTop:18}}>{isEn ? "STP curates tools and links to official websites. Review permissions and account security before connecting third-party apps." : "STP chỉ tổng hợp công cụ và dẫn tới trang chính thức. Hãy kiểm tra kỹ quyền truy cập và bảo mật tài khoản trước khi kết nối ứng dụng bên thứ ba."}</div>
  </>;
}
