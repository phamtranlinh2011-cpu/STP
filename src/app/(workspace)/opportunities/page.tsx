"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, startAfter, where, type DocumentData, type QueryDocumentSnapshot } from "firebase/firestore";
import { ArrowUpRight, BriefcaseBusiness, CalendarClock, Check, Clipboard, Eye, Search, X } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { BookmarkButton } from "@/components/layout/bookmark-button";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { Pagination, scrollToListAnchor } from "@/components/ui/pagination";
import { SortDropdown, type SortOption } from "@/components/ui/sort-dropdown";
import { SafeRichText } from "@/components/ui/safe-rich-text";
import { GUEST_PREVIEW_LIMIT, GuestActionPrompt, GuestPreviewBanner, GuestPreviewGate } from "@/components/ui/guest-preview-gate";
import { db } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";
import { formatDate, safeExternalUrl } from "@/lib/utils";
import { useApp } from "@/components/providers/app-provider";
import { normalizeSearchText } from "@/lib/search-index.mjs";
import { stripInlineFormatTags } from "@/lib/rich-text.mjs";
import { sortContentItems, toTimestampMs } from "@/lib/sort-items.mjs";
import { getHashTargetPage, includeSearchTarget, useSearchTargetHighlight } from "@/lib/search-target";
import {
  formatOpportunityDeadlineLabel,
  formatOpportunityMorePath,
  normalizeOpportunityImageUrl,
} from "@/lib/opportunity-helpers.mjs";

type Opportunity = {
  id: string;
  title: string;
  summary: string;
  details?: string;
  moreDetails?: string;
  category: string;
  reward?: string;
  deadline?: unknown;
  sourceUrl?: string;
  imageUrl?: string;
  imagePath?: string;
  hasUploadedMedia?: boolean;
  verified?: boolean;
  status?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
};

const categories = [
  { value: "all", vi: "Tất cả", en: "All" }, { value: "Freelance", vi: "Freelance", en: "Freelance" },
  { value: "Part-time", vi: "Part-time", en: "Part-time" }, { value: "Cuộc thi", vi: "Cuộc thi", en: "Competitions" },
  { value: "Bounty", vi: "Bounty", en: "Bounties" }, { value: "Học bổng", vi: "Học bổng", en: "Scholarships" },
  { value: "Thực tập", vi: "Thực tập", en: "Internships" },
];
const OPPORTUNITIES_PAGE_SIZE = 8;
const OPPORTUNITIES_BATCH_SIZE = 40;

function isSignedGcsUrl(url: string) {
  return url.includes("storage.googleapis.com") && /[?&](X-Goog-Signature|GoogleAccessId)=/.test(url);
}

function isProtectedStorageOpportunityUrl(url?: string) {
  if (!url) return false;
  if (isSignedGcsUrl(url)) return true;
  try {
    const parsed = new URL(url);
    if (!["storage.googleapis.com", "firebasestorage.googleapis.com"].includes(parsed.hostname)) {
      return false;
    }
    return decodeURIComponent(parsed.pathname).includes("/opportunity-images/");
  } catch {
    return false;
  }
}

function isDataImageUrl(url?: string) {
  return Boolean(url && /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(url));
}

function canResignOpportunityImage(item: Pick<Opportunity, "imagePath" | "imageUrl">) {
  return Boolean(item.imagePath || isProtectedStorageOpportunityUrl(item.imageUrl));
}

export default function OpportunitiesPage() {
  const { user, authLoading, accountReady, locale } = useApp();
  const isEn = locale === "en";
  const isGuest = !authLoading && !user;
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
  const [selectedItem, setSelectedItem] = useState<Opportunity | null>(null);
  const [detailImgFailed, setDetailImgFailed] = useState(false);
  const [refreshingDetailImgId, setRefreshingDetailImgId] = useState<string | null>(null);
  const [copyLinkDone, setCopyLinkDone] = useState(false);
  const lastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const syncedHashRef = useRef("");
  const handledDeepLinkRef = useRef("");
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const openerElRef = useRef<HTMLElement | null>(null);
  const detailSignAttemptedRef = useRef<Set<string>>(new Set());
  const detailErrorRetriedRef = useRef<Set<string>>(new Set());
  const fallbackMediaAttemptedRef = useRef<Set<string>>(new Set());

  useEffect(() => { const initial = new URLSearchParams(window.location.search).get("q"); if (initial) Promise.resolve().then(() => setSearch(initial)); }, []);

  const fetchSignedOpportunityMap = useCallback(async (ids: string[], options?: { skipHealthCheck?: boolean }) => {
    const signed = new Map<string, string>();
    if (!user || ids.length === 0) return signed;
    if (!options?.skipHealthCheck && !(await isFirebaseAdminAvailable())) {
      return signed;
    }
    let token = await user.getIdToken();
    let refreshedToken = false;
    for (let offset = 0; offset < ids.length; offset += 30) {
      const chunk = ids.slice(offset, offset + 30);
      let response = await fetch("/api/media/sign", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ opportunityIds: chunk }),
        cache: "no-store",
      });
      if ((response.status === 401 || response.status === 403) && !refreshedToken) {
        refreshedToken = true;
        token = await user.getIdToken(true);
        response = await fetch("/api/media/sign", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ opportunityIds: chunk }),
          cache: "no-store",
        });
      }
      if (!response.ok) continue;
      const payload = (await response.json()) as { signedOpportunities?: Array<{ opportunityId: string; signedUrl: string }> };
      for (const entry of payload.signedOpportunities || []) {
        if (entry.opportunityId && entry.signedUrl) {
          signed.set(entry.opportunityId, entry.signedUrl);
        }
      }
    }
    return signed;
  }, [user]);

  const loadOpportunityFallbackMedia = useCallback(async (item: Pick<Opportunity, "id" | "hasUploadedMedia" | "imageUrl">, options?: { force?: boolean }) => {
    if (!db || !item.hasUploadedMedia) return null;
    if (isDataImageUrl(item.imageUrl)) return item.imageUrl || null;
    if (!options?.force && fallbackMediaAttemptedRef.current.has(item.id)) return null;
    fallbackMediaAttemptedRef.current.add(item.id);
    setRefreshingDetailImgId(item.id);
    try {
      const snap = await getDoc(doc(db, "opportunityMedia", item.id));
      if (!snap.exists()) return null;
      const dataUrl = snap.data()?.imageDataUrl;
      if (typeof dataUrl !== "string" || !isDataImageUrl(dataUrl)) return null;
      setItems((current) => current.map((entry) => (entry.id === item.id ? { ...entry, imageUrl: dataUrl } : entry)));
      setSelectedItem((current) => (current?.id === item.id ? { ...current, imageUrl: dataUrl } : current));
      setDetailImgFailed(false);
      return dataUrl;
    } catch {
      return null;
    } finally {
      setRefreshingDetailImgId((current) => (current === item.id ? null : current));
    }
  }, []);

  const signOpportunityMedia = useCallback(async (rows: Opportunity[]) => {
    const keepSafeUrl = (item: Opportunity): Opportunity => {
      if (isDataImageUrl(item.imageUrl)) return item;
      if (item.imageUrl && item.imageUrl.startsWith("https://") && !isProtectedStorageOpportunityUrl(item.imageUrl)) {
        const normalized = normalizeOpportunityImageUrl(item.imageUrl);
        return { ...item, imageUrl: normalized };
      }
      return { ...item, imageUrl: undefined };
    };
    const ids = rows.filter((item) => canResignOpportunityImage(item)).map((item) => item.id);
    if (!user || ids.length === 0) return rows.map(keepSafeUrl);
    try {
      const signed = await fetchSignedOpportunityMap(ids);
      return rows.map((item) => {
        const signedUrl = signed.get(item.id);
        if (signedUrl) return { ...item, imageUrl: signedUrl };
        return keepSafeUrl(item);
      });
    } catch {
      return rows.map(keepSafeUrl);
    }
  }, [fetchSignedOpportunityMap, user]);

  const refreshOpportunityImage = useCallback(async (opportunityId: string, options?: { force?: boolean }) => {
    if (!user || authLoading || !accountReady) return null;
    if (!options?.force && detailSignAttemptedRef.current.has(opportunityId)) return null;
    detailSignAttemptedRef.current.add(opportunityId);
    setRefreshingDetailImgId(opportunityId);
    try {
      const signed = await fetchSignedOpportunityMap([opportunityId], { skipHealthCheck: true });
      const freshUrl = signed.get(opportunityId) || null;
      if (freshUrl) {
        setItems((current) => current.map((entry) => (entry.id === opportunityId ? { ...entry, imageUrl: freshUrl } : entry)));
        setSelectedItem((current) => (current?.id === opportunityId ? { ...current, imageUrl: freshUrl } : current));
        setDetailImgFailed(false);
      }
      return freshUrl;
    } catch {
      return null;
    } finally {
      setRefreshingDetailImgId((current) => (current === opportunityId ? null : current));
    }
  }, [accountReady, authLoading, fetchSignedOpportunityMap, user]);

  const load = useCallback(async () => {
    if (authLoading || !accountReady) return;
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
      if (user) {
        try { rows = await includeSearchTarget(db, "opportunities", rows); } catch { /* Keep the published list available if a selected search result cannot be loaded. */ }
      }
      detailSignAttemptedRef.current.clear();
      detailErrorRetriedRef.current.clear();
      fallbackMediaAttemptedRef.current.clear();
      const signedRows = await signOpportunityMedia(rows);
      setItems(signedRows);
      const targetPage = getHashTargetPage(signedRows, OPPORTUNITIES_PAGE_SIZE);
      if (targetPage) setPage(targetPage);
    } catch (cause) {
      setError(isEnRef.current ? "Unable to load opportunities. Check your connection and retry." : "Không thể tải cơ hội. Hãy kiểm tra kết nối và thử lại.");
      if (cause instanceof Error && /permission|insufficient/i.test(cause.message)) logFirestoreError(cause, OperationType.LIST, "opportunities");
    } finally { setLoading(false); }
  }, [accountReady, authLoading, signOpportunityMedia, user]);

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
      const rawRows = snapshot.docs.map(document => ({ id: document.id, ...document.data() } as Opportunity));
      if (rawRows.length > 0) {
        const signedRows = await signOpportunityMedia(rawRows);
        setItems(current => {
          const seen = new Set(current.map(item => item.id));
          const appended = signedRows.filter(item => !seen.has(item.id));
          return appended.length > 0 ? [...current, ...appended] : current;
        });
      }
    } catch (cause) {
      setError(isEnRef.current ? "Unable to load more opportunities." : "Không thể tải thêm cơ hội cũ hơn.");
      if (cause instanceof Error && /permission|insufficient/i.test(cause.message)) logFirestoreError(cause, OperationType.LIST, "opportunities");
    } finally { setLoadingMore(false); }
  }, [loadingMore, signOpportunityMedia]);

  useEffect(() => {
    if (authLoading || !accountReady) return;
    Promise.resolve().then(() => { void load(); });
  }, [accountReady, authLoading, load]);

  const syncOpportunityPostUrl = useCallback((postId: string | null) => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (postId) {
      url.searchParams.set("post", postId);
    } else {
      url.searchParams.delete("post");
    }
    const nextSearch = url.searchParams.toString();
    const nextUrl = `${url.pathname}${nextSearch ? `?${nextSearch}` : ""}${url.hash}`;
    window.history.replaceState(null, "", nextUrl);
  }, []);

  const openDetail = useCallback((item: Opportunity, updateUrl = true) => {
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      openerElRef.current = document.activeElement;
    }
    detailErrorRetriedRef.current.delete(item.id);
    setDetailImgFailed(false);
    setCopyLinkDone(false);
    setSelectedItem(item);
    handledDeepLinkRef.current = item.id;
    if (updateUrl) syncOpportunityPostUrl(item.id);
    if (item.hasUploadedMedia && !isDataImageUrl(item.imageUrl)) {
      void loadOpportunityFallbackMedia(item, { force: true });
    } else if (canResignOpportunityImage(item) && !item.imageUrl) {
      void refreshOpportunityImage(item.id, { force: true });
    }
  }, [loadOpportunityFallbackMedia, refreshOpportunityImage, syncOpportunityPostUrl]);

  const closeDetail = useCallback(() => {
    setSelectedItem(null);
    setCopyLinkDone(false);
    setRefreshingDetailImgId(null);
    syncOpportunityPostUrl(null);
    window.requestAnimationFrame(() => openerElRef.current?.focus());
  }, [syncOpportunityPostUrl]);

  useEffect(() => {
    if (loading || !db || typeof window === "undefined") return;
    const postId = new URLSearchParams(window.location.search).get("post")?.trim() || "";
    if (!postId || !/^[A-Za-z0-9_-]{1,128}$/.test(postId) || handledDeepLinkRef.current === postId) return;
    handledDeepLinkRef.current = postId;

    const previewPool = isGuest ? items.slice(0, GUEST_PREVIEW_LIMIT) : items;
    const existing = previewPool.find((entry) => entry.id === postId);
    if (existing) {
      Promise.resolve().then(() => {
        setDetailImgFailed(false);
        setSelectedItem(existing);
      });
      return;
    }
    if (isGuest) return;

    const database = db;
    void (async () => {
      try {
        const snap = await getDoc(doc(database, "opportunities", postId));
        if (!snap.exists()) return;
        const data = snap.data() as Opportunity;
        if (data.status !== "published") return;
        const [signedItem] = await signOpportunityMedia([{ ...data, id: snap.id }]);
        setItems((current) => (current.some((entry) => entry.id === signedItem.id) ? current : [signedItem, ...current]));
        setDetailImgFailed(false);
        setSelectedItem(signedItem);
      } catch {
        // Ignore unavailable deep-linked post without disrupting the feed.
      }
    })();
  }, [loading, items, isGuest, signOpportunityMedia]);

  useEffect(() => {
    const onPopState = () => {
      const postId = new URLSearchParams(window.location.search).get("post")?.trim() || "";
      if (!postId) {
        setSelectedItem(null);
        return;
      }
      const found = items.find((entry) => entry.id === postId);
      if (found) {
        handledDeepLinkRef.current = postId;
        setDetailImgFailed(false);
        setSelectedItem(found);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [items]);

  useEffect(() => {
    if (!selectedItem) return;
    const frame = window.requestAnimationFrame(() => closeBtnRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeDetail();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [selectedItem, closeDetail]);

  const activeSelectedItem = useMemo(
    () => (selectedItem ? items.find((entry) => entry.id === selectedItem.id) || selectedItem : null),
    [items, selectedItem],
  );

  useEffect(() => {
    if (!activeSelectedItem || authLoading || !accountReady) return;
    if (
      activeSelectedItem.hasUploadedMedia
      && !isDataImageUrl(activeSelectedItem.imageUrl)
      && !fallbackMediaAttemptedRef.current.has(activeSelectedItem.id)
    ) {
      Promise.resolve().then(() => { void loadOpportunityFallbackMedia(activeSelectedItem); });
      return;
    }
    if (user && canResignOpportunityImage(activeSelectedItem) && !activeSelectedItem.imageUrl) {
      Promise.resolve().then(() => { void refreshOpportunityImage(activeSelectedItem.id); });
    }
  }, [accountReady, activeSelectedItem, authLoading, loadOpportunityFallbackMedia, refreshOpportunityImage, user]);

  const filtered = useMemo(() => {
    const needle = normalizeSearchText(search);
    const matched = items.filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      const haystack = normalizeSearchText(
        `${item.title} ${item.summary} ${stripInlineFormatTags(item.details || "")} ${stripInlineFormatTags(item.moreDetails || "")} ${item.category} ${item.reward || ""}`,
      );
      return haystack.includes(needle);
    });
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

  async function copyOpportunityLink(id: string) {
    try {
      const shareUrl = `${window.location.origin}/opportunities?post=${encodeURIComponent(id)}`;
      await navigator.clipboard.writeText(shareUrl);
      setCopyLinkDone(true);
      window.setTimeout(() => setCopyLinkDone(false), 1800);
    } catch {
      setError(isEn ? "Could not copy the opportunity link." : "Không thể sao chép liên kết cơ hội.");
    }
  }

  const activeSafeUrl = activeSelectedItem ? safeExternalUrl(activeSelectedItem.sourceUrl) : null;
  const activeCategoryLabel = activeSelectedItem
    ? (isEn ? (categories.find((c) => c.value === activeSelectedItem.category)?.en || activeSelectedItem.category) : activeSelectedItem.category)
    : "";

  const visibleItems = isGuest ? items.slice(0, GUEST_PREVIEW_LIMIT) : pagedItems;
  const hiddenOpportunities = isGuest ? items.slice(GUEST_PREVIEW_LIMIT) : [];
  const blurredOpportunityTeasers = hiddenOpportunities.slice(0, 4);

  return <>
    <PageHeading eyebrow="STUDENT OPPORTUNITIES" title={isEn ? "Opportunities & earning" : "Kiếm tiền & cơ hội"} description={isEn ? "Explore jobs, prize competitions, bounties, scholarships and internships." : "Khám phá việc làm, cuộc thi có thưởng, bounty, học bổng và chương trình thực tập."}/>
    {isGuest ? (
      <GuestPreviewBanner isEn={isEn} section="opportunities" />
    ) : (
      <div ref={listTopRef} className="card card-pad pagination-anchor" style={{marginBottom:18}}><div className="toolbar search-sort-row" role="search"><div className="search-wrap"><Search size={16}/><input className="search-input" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder={isEn ? "Search jobs, competitions, scholarships..." : "Tìm công việc, cuộc thi, học bổng..."} aria-label={isEn ? "Search opportunities" : "Tìm kiếm cơ hội"}/></div><SortDropdown value={sortBy} onChange={handleSortChange} isEn={isEn}/></div><div className="toolbar" style={{marginTop:13}} aria-label={isEn ? "Opportunity categories" : "Danh mục cơ hội"}>{categories.map(item => <button key={item.value} type="button" aria-pressed={category === item.value} onClick={() => { setCategory(item.value); setPage(1); }} className={`btn ${category === item.value ? "btn-primary" : "btn-outline"}`} style={{minHeight:33,padding:"0 12px"}}>{isEn ? item.en : item.vi}</button>)}</div></div>
    )}
    {loading ? <LoadingSkeleton rows={5} label={isEn ? "Loading opportunities" : "Đang tải cơ hội"}/> : error && items.length === 0 ? <ErrorState title={isEn ? "Opportunities could not be loaded" : "Không thể tải cơ hội"} description={error} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : (isGuest ? items.length === 0 : filtered.length === 0) ? <section className="card"><EmptyState icon={BriefcaseBusiness} title={isEn ? "No opportunities found" : "Chưa có cơ hội được đăng"} description={isEn ? "Verified opportunities published by STP editors will appear here." : "Ban quản trị STP sẽ cập nhật cơ hội đã kiểm tra nguồn và hạn đăng ký tại đây."}/></section> : <>
      {error && <div className="alert" role="status">{error}</div>}
      <div className="grid two-col-equal">{visibleItems.map(item => {
        const categoryLabel = isEn ? (categories.find(c => c.value === item.category)?.en || item.category) : item.category;
        return (
          <article
            className="card item-card opp-post-card"
            key={item.id}
            id={item.id}
            onClick={(event) => {
              const target = event.target as HTMLElement | null;
              if (target?.closest("button, a, [role='dialog']")) return;
              openDetail(item);
            }}
          >
            <div className="item-meta">
              <span className="badge badge-blue">{categoryLabel}</span>
              {item.verified && <span className="badge badge-green">{isEn ? "Source verified" : "Đã xác minh nguồn"}</span>}
            </div>
            <button type="button" className="opp-card-title-btn" onClick={() => openDetail(item)}>
              <h3>{item.title}</h3>
            </button>
            <p className="opp-card-summary">{item.summary}</p>
            <div className="item-footer">
              <span>{item.reward || (isEn ? "View details" : "Xem chi tiết")}</span>
              <span><CalendarClock size={13} style={{verticalAlign:"middle",marginRight:5}}/>{formatOpportunityDeadlineLabel(item.deadline, formatDate, isEn)}</span>
            </div>
            <div className="toolbar" style={{marginTop:14}}>
              <BookmarkButton itemId={item.id} itemType="opportunity" title={item.title} path="/opportunities" category={item.category}/>
              <button type="button" className="btn btn-outline forum-state-btn" onClick={() => openDetail(item)}>
                <Eye size={14} aria-hidden="true"/>
                {isEn ? "View post" : "Xem chi tiết"}
              </button>
            </div>
          </article>
        );
      })}</div>
      {isGuest ? (
        <GuestPreviewGate
          isEn={isEn}
          section="opportunities"
          hiddenCount={hiddenOpportunities.length}
          blurredContent={blurredOpportunityTeasers.length > 0 ? (
            <div className="grid two-col-equal">
              {blurredOpportunityTeasers.map((item) => {
                const categoryLabel = isEn ? (categories.find(c => c.value === item.category)?.en || item.category) : item.category;
                return (
                  <article className="card item-card" key={item.id}>
                    <div className="item-meta">
                      <span className="badge badge-blue">{categoryLabel}</span>
                      {item.verified && <span className="badge badge-green">{isEn ? "Source verified" : "Đã xác minh nguồn"}</span>}
                    </div>
                    <h3>{item.title}</h3>
                    <p className="opp-card-summary">{item.summary}</p>
                    <div className="item-footer">
                      <span>{item.reward || (isEn ? "View details" : "Xem chi tiết")}</span>
                      <span><CalendarClock size={13} style={{verticalAlign:"middle",marginRight:5}}/>{formatOpportunityDeadlineLabel(item.deadline, formatDate, isEn)}</span>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : undefined}
        />
      ) : (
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
      )}
    </>}
    <div className="notice" style={{marginTop:18}}>{isEn ? "STP only aggregates opportunities and links to official sources. Verify organizers and terms carefully. Never send money or OTP codes to untrusted recruiters." : "STP chỉ tổng hợp cơ hội và dẫn tới nguồn chính thức. Hãy kiểm tra kỹ đơn vị tổ chức, điều khoản và không chuyển tiền/OTP cho bên tuyển dụng không đáng tin cậy."}</div>

    {activeSelectedItem && (
      <div
        className="forum-modal-backdrop"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeDetail();
        }}
      >
        <section
          className="forum-composer-modal opp-detail-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="opp-detail-title"
        >
          <div className="forum-composer-head">
            <div>
              <div className="opp-detail-meta" style={{marginBottom:6}}>
                <span className="badge badge-blue">{activeCategoryLabel}</span>
                {activeSelectedItem.verified && <span className="badge badge-green">{isEn ? "Source verified" : "Đã xác minh nguồn"}</span>}
              </div>
              <h2 id="opp-detail-title">{activeSelectedItem.title}</h2>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              className="forum-modal-close"
              onClick={closeDetail}
              aria-label={isEn ? "Close" : "Đóng"}
            >
              <X size={19} aria-hidden="true"/>
            </button>
          </div>

          <div className="opp-detail-body">
            <div className="opp-detail-reward-box">
              <div>
                <span className="opp-detail-reward-label">{isEn ? "Income" : "Tiền thu nhập"}</span>
                <span className="opp-detail-reward-value">{activeSelectedItem.reward || (isEn ? "Open details" : "Thỏa thuận / Chi tiết bên dưới")}</span>
              </div>
              <span className="opp-detail-deadline">
                <CalendarClock size={14} aria-hidden="true"/>
                {formatOpportunityDeadlineLabel(activeSelectedItem.deadline, formatDate, isEn)}
              </span>
            </div>

            {activeSelectedItem.imageUrl && !detailImgFailed ? (
              <div className="opp-detail-image-wrap">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  key={activeSelectedItem.imageUrl}
                  src={activeSelectedItem.imageUrl}
                  alt={activeSelectedItem.title}
                  className="opp-detail-image"
                  referrerPolicy="no-referrer"
                  onError={() => {
                    if (
                      activeSelectedItem.hasUploadedMedia
                      && !isDataImageUrl(activeSelectedItem.imageUrl)
                      && !fallbackMediaAttemptedRef.current.has(activeSelectedItem.id)
                    ) {
                      void loadOpportunityFallbackMedia(activeSelectedItem, { force: true }).then((dataUrl) => {
                        if (!dataUrl) setDetailImgFailed(true);
                      });
                      return;
                    }
                    if (
                      canResignOpportunityImage(activeSelectedItem)
                      && !detailErrorRetriedRef.current.has(activeSelectedItem.id)
                    ) {
                      detailErrorRetriedRef.current.add(activeSelectedItem.id);
                      void refreshOpportunityImage(activeSelectedItem.id, { force: true }).then(async (freshUrl) => {
                        if (freshUrl) return;
                        if (activeSelectedItem.hasUploadedMedia) {
                          const dataUrl = await loadOpportunityFallbackMedia(activeSelectedItem, { force: true });
                          if (dataUrl) return;
                        }
                        setDetailImgFailed(true);
                      });
                      return;
                    }
                    setDetailImgFailed(true);
                  }}
                />
              </div>
            ) : refreshingDetailImgId === activeSelectedItem.id ? (
              <div className="opp-detail-image-wrap" style={{ minHeight: 180, padding: 20 }} role="status">
                <span className="muted" style={{ fontSize: 13 }}>
                  {isEn ? "Loading image..." : "Đang tải ảnh..."}
                </span>
              </div>
            ) : detailImgFailed && activeSelectedItem.imageUrl ? (
              <div className="opp-detail-image-wrap">
                <div className="opp-image-fallback">
                  <span>
                    {isEn
                      ? "Could not display the attached image directly."
                      : "Không thể hiển thị trực tiếp ảnh đính kèm."}
                  </span>
                  {safeExternalUrl(activeSelectedItem.imageUrl) && (
                    <a
                      href={safeExternalUrl(activeSelectedItem.imageUrl)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-outline"
                    >
                      {isEn ? "Open image" : "Mở ảnh gốc"}
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            ) : isGuest && canResignOpportunityImage(activeSelectedItem) && !activeSelectedItem.hasUploadedMedia ? (
              <GuestActionPrompt
                isEn={isEn}
                message={isEn ? "Sign in or register to view the attached image." : "Đăng nhập hoặc đăng ký để xem ảnh đính kèm của bài đăng này."}
              />
            ) : null}

            <SafeRichText
              className="opp-detail-rich-text"
              text={activeSelectedItem.details?.trim() ? activeSelectedItem.details : activeSelectedItem.summary}
            />

            <Link
              href={formatOpportunityMorePath(activeSelectedItem.id)}
              className="opp-more-link"
            >
              {isEn
                ? "If you want to know more details, click here"
                : "Nếu bạn muốn biết thêm chi tiết thì ấn vào đây"}
            </Link>

            <div className="opp-detail-actions">
              <BookmarkButton
                itemId={activeSelectedItem.id}
                itemType="opportunity"
                title={activeSelectedItem.title}
                path="/opportunities"
                category={activeSelectedItem.category}
              />
              <div className="opp-detail-actions-right">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => void copyOpportunityLink(activeSelectedItem.id)}
                >
                  {copyLinkDone ? <Check size={14} aria-hidden="true" /> : <Clipboard size={14} aria-hidden="true" />}
                  {copyLinkDone
                    ? (isEn ? "Copied link" : "Đã sao chép")
                    : (isEn ? "Copy link" : "Sao chép liên kết")}
                </button>
                {activeSafeUrl && (
                  <a href={activeSafeUrl} target="_blank" rel="noopener noreferrer" className="btn btn-outline">
                    {isEn ? "Official source" : "Nguồn chính thức"}
                    <ArrowUpRight size={14} aria-hidden="true"/>
                  </a>
                )}
                <button type="button" className="btn btn-primary" onClick={closeDetail}>
                  {isEn ? "Close" : "Đóng"}
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    )}
  </>;
}
