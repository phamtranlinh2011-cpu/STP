"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collection, getDocs, limit, orderBy, query, startAfter, where, type DocumentData, type QueryDocumentSnapshot } from "firebase/firestore";
import { CalendarDays, Newspaper, Search } from "lucide-react";
import { BookmarkButton } from "@/components/layout/bookmark-button";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { Pagination, scrollToListAnchor } from "@/components/ui/pagination";
import { SortDropdown, type SortOption } from "@/components/ui/sort-dropdown";
import { GUEST_PREVIEW_LIMIT, GuestPreviewBanner, GuestPreviewGate } from "@/components/ui/guest-preview-gate";
import { db } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
import { formatDateTime } from "@/lib/utils";
import { useApp } from "@/components/providers/app-provider";
import { normalizeSearchText } from "@/lib/search-index.mjs";
import { sortContentItems, toTimestampMs } from "@/lib/sort-items.mjs";
import { getHashTargetPage, includeSearchTarget, useSearchTargetHighlight } from "@/lib/search-target";

type NewsItem = { id: string; title: string; summary: string; category: string; publishedAt?: unknown; updatedAt?: unknown; authorName?: string };
const NEWS_PAGE_SIZE = 9;
const NEWS_BATCH_SIZE = 30;

export default function NewsPage() {
  const { user, authLoading, accountReady, locale } = useApp();
  const isEn = locale === "en";
  const isGuest = !authLoading && !user;
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const [items, setItems] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("newest");
  const [error, setError] = useState("");
  const lastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const syncedHashRef = useRef("");

  useEffect(() => {
    const initialQuery = new URLSearchParams(window.location.search).get("q");
    if (initialQuery) Promise.resolve().then(() => setSearch(initialQuery));
  }, []);

  const load = useCallback(async () => {
    if (authLoading || !accountReady) return;
    await Promise.resolve();
    const en = isEnRef.current;
    if (!db) { setLoading(false); setError(en ? "Firebase is not configured." : "Firebase chưa được cấu hình."); return; }
    setLoading(true); setError("");
    lastDocRef.current = null;
    setHasMore(false);
    try {
      let rows: NewsItem[];
      try {
        const snap = await getDocs(query(collection(db, "news"), where("status", "==", "published"), orderBy("publishedAt", "desc"), limit(NEWS_BATCH_SIZE)));
        rows = snap.docs.map(document => ({ id: document.id, ...document.data() } as NewsItem));
        lastDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
        setHasMore(snap.docs.length === NEWS_BATCH_SIZE);
      } catch (indexErr) {
        const code = typeof indexErr === "object" && indexErr && "code" in indexErr ? String((indexErr as { code?: unknown }).code) : "";
        if (code !== "failed-precondition" && !(indexErr instanceof Error && /index/i.test(indexErr.message))) throw indexErr;
        const fallback = await getDocs(query(collection(db, "news"), where("status", "==", "published"), limit(NEWS_BATCH_SIZE)));
        rows = fallback.docs.map(document => ({ id: document.id, ...document.data() } as NewsItem)).sort((a, b) => toTimestampMs(b.publishedAt) - toTimestampMs(a.publishedAt));
      }
      if (user) {
        try { rows = await includeSearchTarget(db, "news", rows); } catch { /* Search result target is optional; keep the published feed usable. */ }
      }
      setItems(rows);
      const targetPage = getHashTargetPage(rows, NEWS_PAGE_SIZE);
      if (targetPage) setPage(targetPage);
    } catch (cause) {
      setError(isEnRef.current ? "Unable to load news. Check your connection and retry." : "Không thể tải tin tức. Hãy kiểm tra kết nối và thử lại.");
      if (cause instanceof Error && /permission|insufficient/i.test(cause.message)) logFirestoreError(cause, OperationType.LIST, "news");
    } finally { setLoading(false); }
  }, [accountReady, authLoading, user]);

  const loadMore = useCallback(async () => {
    if (!db || !lastDocRef.current || loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const snap = await getDocs(
        query(collection(db, "news"), where("status", "==", "published"), orderBy("publishedAt", "desc"), startAfter(lastDocRef.current), limit(NEWS_BATCH_SIZE)),
      );
      lastDocRef.current = snap.docs[snap.docs.length - 1] ?? lastDocRef.current;
      setHasMore(snap.docs.length === NEWS_BATCH_SIZE);
      const rows = snap.docs.map(document => ({ id: document.id, ...document.data() } as NewsItem));
      if (rows.length > 0) {
        setItems(current => {
          const seen = new Set(current.map(item => item.id));
          const appended = rows.filter(item => !seen.has(item.id));
          return appended.length > 0 ? [...current, ...appended] : current;
        });
      }
    } catch (cause) {
      setError(isEnRef.current ? "Unable to load older news." : "Không thể tải thêm tin tức cũ hơn.");
      if (cause instanceof Error && /permission|insufficient/i.test(cause.message)) logFirestoreError(cause, OperationType.LIST, "news");
    } finally { setLoadingMore(false); }
  }, [loadingMore]);

  useEffect(() => {
    if (authLoading || !accountReady) return;
    Promise.resolve().then(() => { void load(); });
  }, [accountReady, authLoading, load]);

  const filtered = useMemo(() => {
    const needle = normalizeSearchText(search);
    const matched = items.filter(item => normalizeSearchText(`${item.title} ${item.summary} ${item.category}`).includes(needle));
    return sortContentItems(matched, sortBy, {
      getCreatedAt: item => item.publishedAt,
      getInteractionAt: (item, createdMs) => Math.max(toTimestampMs(item.updatedAt), createdMs),
    });
  }, [items, search, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / NEWS_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedItems = useMemo(
    () => filtered.slice((currentPage - 1) * NEWS_PAGE_SIZE, currentPage * NEWS_PAGE_SIZE),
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
    const targetPage = getHashTargetPage(filtered, NEWS_PAGE_SIZE);
    if (targetPage) {
      syncedHashRef.current = hash;
      Promise.resolve().then(() => setPage(targetPage));
    }
  }, [loading, filtered]);

  useEffect(() => {
    const onHashChange = () => {
      const targetPage = getHashTargetPage(filtered, NEWS_PAGE_SIZE);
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

  const visibleItems = isGuest ? items.slice(0, GUEST_PREVIEW_LIMIT) : pagedItems;
  const hiddenNews = isGuest ? items.slice(GUEST_PREVIEW_LIMIT) : [];
  const blurredNewsTeasers = hiddenNews.slice(0, 3);

  return <>
    <PageHeading eyebrow="STP EDITORIAL" title={isEn ? "News" : "Tin tức"} description={isEn ? "Updates, events, scholarships and useful information for students." : "Cập nhật thông báo, sự kiện, học bổng và thông tin hữu ích cho sinh viên."}/>
    {isGuest ? (
      <GuestPreviewBanner isEn={isEn} section="news" />
    ) : (
      <div ref={listTopRef} className="toolbar search-sort-row pagination-anchor" style={{ marginBottom: 18 }} role="search"><div className="search-wrap"><Search size={16}/><input className="search-input" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder={isEn ? "Search news..." : "Tìm kiếm tin tức..."} aria-label={isEn ? "Search news" : "Tìm kiếm tin tức"}/></div><SortDropdown value={sortBy} onChange={handleSortChange} isEn={isEn}/></div>
    )}
    {loading ? <LoadingSkeleton rows={5} label={isEn ? "Loading news" : "Đang tải tin tức"}/> : error && items.length === 0 ? <ErrorState title={isEn ? "News could not be loaded" : "Không thể tải tin tức"} description={error} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : (isGuest ? items.length === 0 : filtered.length === 0) ? <section className="card"><EmptyState icon={Newspaper} title={isEn ? "No news found" : "Chưa có tin tức"} description={isEn ? "Published news will appear here." : "Tin tức sẽ xuất hiện tại đây khi ban biên tập STP xuất bản nội dung."}/></section> : <>
      {error && <div className="alert" role="status">{error}</div>}
      <div className="grid three-col">{visibleItems.map(item => <article className="card item-card" key={item.id} id={item.id}><div className="item-meta"><span className="badge badge-blue">{item.category}</span></div><h3>{item.title}</h3><p>{item.summary}</p><div className="item-footer"><span><CalendarDays size={13} style={{verticalAlign:"middle",marginRight:5}}/>{formatDateTime(item.publishedAt, isEn ? "en-US" : "vi-VN")}</span><BookmarkButton itemId={item.id} itemType="news" title={item.title} path="/news" category={item.category}/></div></article>)}</div>
      {isGuest ? (
        <GuestPreviewGate
          isEn={isEn}
          section="news"
          hiddenCount={hiddenNews.length}
          blurredContent={blurredNewsTeasers.length > 0 ? (
            <div className="grid three-col">
              {blurredNewsTeasers.map((item) => (
                <article className="card item-card" key={item.id}>
                  <div className="item-meta"><span className="badge badge-blue">{item.category}</span></div>
                  <h3>{item.title}</h3>
                  <p>{item.summary}</p>
                  <div className="item-footer"><span><CalendarDays size={13} style={{verticalAlign:"middle",marginRight:5}}/>{formatDateTime(item.publishedAt, isEn ? "en-US" : "vi-VN")}</span></div>
                </article>
              ))}
            </div>
          ) : undefined}
        />
      ) : (
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={filtered.length}
          pageSize={NEWS_PAGE_SIZE}
          onPageChange={handlePageChange}
          isEn={isEn}
          itemLabel={isEn ? "news items" : "tin"}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={() => void loadMore()}
        />
      )}
    </>}
  </>;
}
