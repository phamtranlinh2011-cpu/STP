"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collection, getDocs, limit, orderBy, query, startAfter, where, type DocumentData, type QueryDocumentSnapshot } from "firebase/firestore";
import { ArrowUpRight, BriefcaseBusiness, CalendarClock, Search } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { BookmarkButton } from "@/components/layout/bookmark-button";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { Pagination, scrollToListAnchor } from "@/components/ui/pagination";
import { SortDropdown, type SortOption } from "@/components/ui/sort-dropdown";
import { db } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
import { formatDate, safeExternalUrl } from "@/lib/utils";
import { useApp } from "@/components/providers/app-provider";
import { normalizeSearchText } from "@/lib/search-index.mjs";
import { sortContentItems, toTimestampMs } from "@/lib/sort-items.mjs";
import { getHashTargetPage, includeSearchTarget, useSearchTargetHighlight } from "@/lib/search-target";

type Opportunity = { id: string; title: string; summary: string; category: string; reward?: string; deadline?: unknown; sourceUrl?: string; verified?: boolean; status?: string; createdAt?: unknown; updatedAt?: unknown };
const categories = [
  { value: "all", vi: "Tất cả", en: "All" }, { value: "Freelance", vi: "Freelance", en: "Freelance" },
  { value: "Part-time", vi: "Part-time", en: "Part-time" }, { value: "Cuộc thi", vi: "Cuộc thi", en: "Competitions" },
  { value: "Bounty", vi: "Bounty", en: "Bounties" }, { value: "Học bổng", vi: "Học bổng", en: "Scholarships" },
  { value: "Thực tập", vi: "Thực tập", en: "Internships" },
];
const OPPORTUNITIES_PAGE_SIZE = 8;
const OPPORTUNITIES_BATCH_SIZE = 40;

export default function OpportunitiesPage() {
  const { locale } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const [items, setItems] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [sortBy, setSortBy] = useState<SortOption>("newest");
  const [error, setError] = useState("");
  const lastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const syncedHashRef = useRef("");

  useEffect(() => { const initial = new URLSearchParams(window.location.search).get("q"); if (initial) Promise.resolve().then(() => setSearch(initial)); }, []);

  const load = useCallback(async () => {
    await Promise.resolve();
    const en = isEnRef.current;
    if (!db) { setLoading(false); setError(en ? "Firebase is not configured." : "Firebase chưa được cấu hình."); return; }
    setLoading(true); setError("");
    lastDocRef.current = null;
    setHasMore(false);
    try {
      let rows: Opportunity[];
      try {
        const snapshot = await getDocs(query(collection(db, "opportunities"), where("status", "==", "published"), orderBy("createdAt", "desc"), limit(OPPORTUNITIES_BATCH_SIZE)));
        rows = snapshot.docs.map(document => ({ id: document.id, ...document.data() } as Opportunity));
        lastDocRef.current = snapshot.docs[snapshot.docs.length - 1] ?? null;
        setHasMore(snapshot.docs.length === OPPORTUNITIES_BATCH_SIZE);
      } catch (indexErr) {
        const code = typeof indexErr === "object" && indexErr && "code" in indexErr ? String((indexErr as { code?: unknown }).code) : "";
        if (code !== "failed-precondition" && !(indexErr instanceof Error && /index/i.test(indexErr.message))) throw indexErr;
        const fallback = await getDocs(query(collection(db, "opportunities"), where("status", "==", "published"), limit(OPPORTUNITIES_BATCH_SIZE)));
        rows = fallback.docs.map(document => ({ id: document.id, ...document.data() } as Opportunity)).sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
      }
      try { rows = await includeSearchTarget(db, "opportunities", rows); } catch { /* Keep the published list available if a selected search result cannot be loaded. */ }
      setItems(rows);
      const targetPage = getHashTargetPage(rows, OPPORTUNITIES_PAGE_SIZE);
      if (targetPage) setPage(targetPage);
    } catch (cause) {
      setError(isEnRef.current ? "Unable to load opportunities. Check your connection and retry." : "Không thể tải cơ hội. Hãy kiểm tra kết nối và thử lại.");
      if (cause instanceof Error && /permission|insufficient/i.test(cause.message)) logFirestoreError(cause, OperationType.LIST, "opportunities");
    } finally { setLoading(false); }
  }, []);

  const loadMore = useCallback(async () => {
    if (!db || !lastDocRef.current || loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const snapshot = await getDocs(
        query(collection(db, "opportunities"), where("status", "==", "published"), orderBy("createdAt", "desc"), startAfter(lastDocRef.current), limit(OPPORTUNITIES_BATCH_SIZE)),
      );
      lastDocRef.current = snapshot.docs[snapshot.docs.length - 1] ?? lastDocRef.current;
      setHasMore(snapshot.docs.length === OPPORTUNITIES_BATCH_SIZE);
      const rows = snapshot.docs.map(document => ({ id: document.id, ...document.data() } as Opportunity));
      if (rows.length > 0) {
        setItems(current => {
          const seen = new Set(current.map(item => item.id));
          const appended = rows.filter(item => !seen.has(item.id));
          return appended.length > 0 ? [...current, ...appended] : current;
        });
      }
    } catch (cause) {
      setError(isEnRef.current ? "Unable to load more opportunities." : "Không thể tải thêm cơ hội cũ hơn.");
      if (cause instanceof Error && /permission|insufficient/i.test(cause.message)) logFirestoreError(cause, OperationType.LIST, "opportunities");
    } finally { setLoadingMore(false); }
  }, [loadingMore]);

  useEffect(() => { Promise.resolve().then(() => { void load(); }); }, [load]);

  const filtered = useMemo(() => {
    const needle = normalizeSearchText(search);
    const matched = items.filter(item => (category === "all" || item.category === category) && normalizeSearchText(`${item.title} ${item.summary} ${item.category}`).includes(needle));
    return sortContentItems(matched, sortBy, {
      getCreatedAt: item => item.createdAt,
      getInteractionAt: (item, createdMs) => Math.max(toTimestampMs(item.updatedAt), createdMs),
    });
  }, [items, category, search, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / OPPORTUNITIES_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedItems = useMemo(
    () => filtered.slice((currentPage - 1) * OPPORTUNITIES_PAGE_SIZE, currentPage * OPPORTUNITIES_PAGE_SIZE),
    [filtered, currentPage],
  );

  useEffect(() => {
    if (loading || typeof window === "undefined") return;
    const hash = window.location.hash;
    if (!hash) {
      syncedHashRef.current = "";
      return;
    }
    if (syncedHashRef.current === hash) return;
    const targetPage = getHashTargetPage(filtered, OPPORTUNITIES_PAGE_SIZE);
    if (targetPage) {
      syncedHashRef.current = hash;
      Promise.resolve().then(() => setPage(targetPage));
    }
  }, [loading, filtered]);

  useEffect(() => {
    const onHashChange = () => {
      const targetPage = getHashTargetPage(filtered, OPPORTUNITIES_PAGE_SIZE);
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

  function handleSortChange(nextSort: SortOption) {
    setSortBy(nextSort);
    setPage(1);
  }

  return <>
    <PageHeading eyebrow="STUDENT OPPORTUNITIES" title={isEn ? "Opportunities & earning" : "Kiếm tiền & cơ hội"} description={isEn ? "Explore jobs, prize competitions, bounties, scholarships and internships." : "Khám phá việc làm, cuộc thi có thưởng, bounty, học bổng và chương trình thực tập."}/>
    <div ref={listTopRef} className="card card-pad pagination-anchor" style={{marginBottom:18}}><div className="toolbar search-sort-row" role="search"><div className="search-wrap"><Search size={16}/><input className="search-input" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder={isEn ? "Search jobs, competitions, scholarships..." : "Tìm công việc, cuộc thi, học bổng..."} aria-label={isEn ? "Search opportunities" : "Tìm kiếm cơ hội"}/></div><SortDropdown value={sortBy} onChange={handleSortChange} isEn={isEn}/></div><div className="toolbar" style={{marginTop:13}} aria-label={isEn ? "Opportunity categories" : "Danh mục cơ hội"}>{categories.map(item => <button key={item.value} type="button" aria-pressed={category === item.value} onClick={() => { setCategory(item.value); setPage(1); }} className={`btn ${category === item.value ? "btn-primary" : "btn-outline"}`} style={{minHeight:33,padding:"0 12px"}}>{isEn ? item.en : item.vi}</button>)}</div></div>
    {loading ? <LoadingSkeleton rows={5} label={isEn ? "Loading opportunities" : "Đang tải cơ hội"}/> : error && items.length === 0 ? <ErrorState title={isEn ? "Opportunities could not be loaded" : "Không thể tải cơ hội"} description={error} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : filtered.length === 0 ? <section className="card"><EmptyState icon={BriefcaseBusiness} title={isEn ? "No opportunities found" : "Chưa có cơ hội được đăng"} description={isEn ? "Verified opportunities published by STP editors will appear here." : "Ban quản trị STP sẽ cập nhật cơ hội đã kiểm tra nguồn và hạn đăng ký tại đây."}/></section> : <>
      {error && <div className="alert" role="status">{error}</div>}
      <div className="grid two-col-equal">{pagedItems.map(item => { const safeUrl = safeExternalUrl(item.sourceUrl); return <article className="card item-card" key={item.id} id={item.id}><div className="item-meta"><span className="badge badge-blue">{item.category}</span>{item.verified && <span className="badge badge-green">{isEn ? "Source verified" : "Đã xác minh nguồn"}</span>}</div><h3>{item.title}</h3><p>{item.summary}</p><div className="item-footer"><span>{item.reward || (isEn ? "View details" : "Xem chi tiết")}</span><span><CalendarClock size={13} style={{verticalAlign:"middle",marginRight:5}}/>{isEn ? "Deadline:" : "Hạn:"} {formatDate(item.deadline)}</span></div><div className="toolbar" style={{marginTop:14}}><BookmarkButton itemId={item.id} itemType="opportunity" title={item.title} path="/opportunities" category={item.category}/>{safeUrl && <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="text-link">{isEn ? "Official source" : "Nguồn chính thức"} <ArrowUpRight size={13} style={{verticalAlign:"middle"}}/></a>}</div></article>; })}</div>
      <Pagination
        currentPage={currentPage}
        totalPages={totalPages}
        totalItems={filtered.length}
        pageSize={OPPORTUNITIES_PAGE_SIZE}
        onPageChange={handlePageChange}
        isEn={isEn}
        itemLabel={isEn ? "opportunities" : "cơ hội"}
        hasMore={hasMore}
        loadingMore={loadingMore}
        onLoadMore={() => void loadMore()}
      />
    </>}
    <div className="notice" style={{marginTop:18}}>{isEn ? "STP only aggregates opportunities and links to official sources. Verify organizers and terms carefully. Never send money or OTP codes to untrusted recruiters." : "STP chỉ tổng hợp cơ hội và dẫn tới nguồn chính thức. Hãy kiểm tra kỹ đơn vị tổ chức, điều khoản và không chuyển tiền/OTP cho bên tuyển dụng không đáng tin cậy."}</div>
  </>;
}
