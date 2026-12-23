"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, startAfter, where, type DocumentData, type QueryDocumentSnapshot } from "firebase/firestore";
import { ArrowUpRight, CalendarClock, Crown, Lock, Search, Wrench, X } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { BookmarkButton } from "@/components/layout/bookmark-button";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { Pagination, scrollToListAnchor } from "@/components/ui/pagination";
import { SortDropdown, type SortOption } from "@/components/ui/sort-dropdown";
import { GUEST_PREVIEW_LIMIT, GuestPreviewBanner, GuestPreviewGate } from "@/components/ui/guest-preview-gate";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
import { isPremiumToolPricing } from "@/lib/firebase/onboarding-helpers.mjs";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";
import { formatDate, safeExternalUrl } from "@/lib/utils";
import { normalizeSearchText } from "@/lib/search-index.mjs";
import { sortContentItems, toTimestampMs } from "@/lib/sort-items.mjs";
import { getHashTargetPage, includeSearchTarget, useSearchTargetHighlight } from "@/lib/search-target";

type ToolItem = { id: string; title: string; summary: string; category: string; pricing?: string; sourceUrl?: string; hasProtectedUrl?: boolean; verified?: boolean; status?: string; createdAt?: unknown; updatedAt?: unknown };
const TOOLS_PAGE_SIZE = 8;
const TOOLS_BATCH_SIZE = 40;

function formatToolPricing(pricing: string | undefined, isEn: boolean): string {
  const clean = (pricing || "").trim();
  if (!clean) return isEn ? "Free" : "Miễn phí";
  if (isPremiumToolPricing(clean)) return "Premium";
  if (isEn && /^mi[eễ]n\s*ph[ií]$/i.test(clean)) return "Free";
  return clean;
}

function localizeToolCategory(value: string, isEn: boolean): string {
  if (!isEn) return value;
  return ({ "Học tập": "Learning", "Lập trình": "Programming", "AI & Tự động hóa": "AI & Automation", "Thiết kế": "Design", "Tiện ích": "Utilities" } as Record<string, string>)[value] || value;
}

export default function ToolsPage() {
  const { user, authLoading, accountReady, userRole, userRank, locale } = useApp();
  const isEn = locale === "en";
  const isGuest = !authLoading && !user;
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const [items, setItems] = useState<ToolItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("newest");
  const [error, setError] = useState("");
  const [deniedTool, setDeniedTool] = useState<ToolItem | null>(null);
  const [unlockedUrls, setUnlockedUrls] = useState<Record<string, string>>({});
  const [unlockingId, setUnlockingId] = useState<string | null>(null);
  const [unlockedToolModal, setUnlockedToolModal] = useState<{ item: ToolItem; url: string } | null>(null);
  const lastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const syncedHashRef = useRef("");
  const isAdmin = Boolean(user && accountReady && (userRole === "admin" || userRole === "super_admin"));
  const canAccessPremium = Boolean(user && accountReady && (userRank === "premium" || isAdmin));

  useEffect(() => {
    Promise.resolve().then(() => {
      setUnlockedUrls({});
      setUnlockedToolModal(null);
      setDeniedTool(null);
    });
  }, [user?.uid, canAccessPremium]);

  useEffect(() => { const initial = new URLSearchParams(window.location.search).get("q"); if (initial) Promise.resolve().then(() => setSearch(initial)); }, []);
  useEffect(() => {
    if (!deniedTool && !unlockedToolModal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDeniedTool(null);
        setUnlockedToolModal(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deniedTool, unlockedToolModal]);
  const load = useCallback(async () => {
    if (authLoading || !accountReady) return;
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
        rows = fallback.docs.map(document => ({ id: document.id, ...document.data() } as ToolItem)).sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
      }
      if (user) {
        try { rows = await includeSearchTarget(db, "tools", rows); } catch { /* Keep the feed usable if a selected search result is unavailable. */ }
      }
      setItems(rows);
      const targetPage = getHashTargetPage(rows, TOOLS_PAGE_SIZE);
      if (targetPage) setPage(targetPage);
    } catch (cause) {
      setError(isEnRef.current ? "Unable to load tools. Check your connection and retry." : "Không thể tải danh sách công cụ. Hãy kiểm tra kết nối và thử lại.");
      if (cause instanceof Error && /permission|insufficient/i.test(cause.message)) logFirestoreError(cause, OperationType.LIST, "tools");
    } finally { setLoading(false); }
  }, [accountReady, authLoading, user]);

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

  useEffect(() => {
    if (authLoading || !accountReady) return;
    Promise.resolve().then(() => { void load(); });
  }, [accountReady, authLoading, load]);

  const filtered = useMemo(() => {
    const needle = normalizeSearchText(search);
    const matched = items.filter(item => normalizeSearchText(`${item.title} ${item.summary} ${item.category} ${item.pricing ?? ""}`).includes(needle));
    return sortContentItems(matched, sortBy, {
      getCreatedAt: item => item.createdAt,
      getInteractionAt: (item, createdMs) => Math.max(toTimestampMs(item.updatedAt), createdMs),
    });
  }, [items, search, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / TOOLS_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedItems = useMemo(
    () => filtered.slice((currentPage - 1) * TOOLS_PAGE_SIZE, currentPage * TOOLS_PAGE_SIZE),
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
    const targetPage = getHashTargetPage(filtered, TOOLS_PAGE_SIZE);
    if (targetPage) {
      syncedHashRef.current = hash;
      Promise.resolve().then(() => setPage(targetPage));
    }
  }, [loading, filtered]);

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

  function handleSortChange(nextSort: SortOption) {
    setSortBy(nextSort);
    setPage(1);
  }

  async function unlockPremiumTool(item: ToolItem) {
    if (!user || unlockingId === item.id) return;
    setError("");
    setUnlockingId(item.id);
    try {
      const hasServer = await isFirebaseAdminAvailable();
      if (!hasServer) {
        if (isPremiumToolPricing(item.pricing) && !canAccessPremium) {
          setDeniedTool(item);
          return;
        }
        let protectedUrl: string | null = null;
        if (db && (item.hasProtectedUrl || isPremiumToolPricing(item.pricing))) {
          try {
            const linkSnap = await getDoc(doc(db, "premiumToolLinks", item.id));
            if (linkSnap.exists()) {
              protectedUrl = safeExternalUrl(linkSnap.data()?.sourceUrl);
            }
          } catch (readErr) {
            const code = typeof readErr === "object" && readErr && "code" in readErr ? String((readErr as { code?: unknown }).code) : "";
            if (code === "permission-denied" || (readErr instanceof Error && /permission|insufficient/i.test(readErr.message))) {
              setDeniedTool(item);
              return;
            }
            throw readErr;
          }
        }
        const resolvedUrl = protectedUrl || safeExternalUrl(item.sourceUrl);
        if (resolvedUrl) {
          setUnlockedUrls(current => ({ ...current, [item.id]: resolvedUrl }));
          setUnlockedToolModal({ item, url: resolvedUrl });
          return;
        }
        throw new Error(isEn ? "This tool does not have a valid official link yet." : "Công cụ này chưa có liên kết chính thức hợp lệ.");
      }
      const token = await user.getIdToken();
      const response = await fetch(`/api/tools/${encodeURIComponent(item.id)}/access`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const payload = await response.json().catch(() => ({})) as { url?: string; message?: string; code?: string };
      if (response.status === 403 && payload.code === "PREMIUM_REQUIRED") {
        setDeniedTool(item);
        return;
      }
      const verifiedUrl = safeExternalUrl(payload.url);
      if (!response.ok || !verifiedUrl) {
        throw new Error(payload.message || (isEn ? "Unable to unlock this Premium tool link." : "Không thể mở khóa liên kết công cụ Premium này."));
      }
      setUnlockedUrls(current => ({ ...current, [item.id]: verifiedUrl }));
      setUnlockedToolModal({ item, url: verifiedUrl });
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : (isEn ? "Unable to open this tool right now." : "Không thể mở công cụ lúc này."));
    } finally {
      setUnlockingId(null);
    }
  }

  const visibleItems = isGuest ? items.slice(0, GUEST_PREVIEW_LIMIT) : pagedItems;
  const hiddenTools = isGuest ? items.slice(GUEST_PREVIEW_LIMIT) : [];
  const blurredToolTeasers = hiddenTools.slice(0, 4);

  return <>
    <PageHeading eyebrow="STUDENT TOOLKIT" title={isEn ? "Student tools" : "Tool hỗ trợ sinh viên"} description={isEn ? "A curated collection of study, coding, design, AI and productivity tools for students." : "Tổng hợp công cụ học tập, lập trình, thiết kế, AI và tiện ích hữu ích đã được chọn lọc cho sinh viên."} action={isAdmin ? <Link href="/admin?tab=tools" className="btn btn-primary">{isEn ? "Manage tools" : "Quản lý Tool"}</Link> : undefined}/>
    {isGuest ? (
      <GuestPreviewBanner isEn={isEn} section="tools" />
    ) : (
      <div ref={listTopRef} className="toolbar search-sort-row pagination-anchor" style={{marginBottom:18}} role="search"><div className="search-wrap"><Search size={16}/><input className="search-input" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder={isEn ? "Search study, coding or AI tools..." : "Tìm công cụ học tập, lập trình, AI..."} aria-label={isEn ? "Search tools" : "Tìm công cụ"}/></div><SortDropdown value={sortBy} onChange={handleSortChange} isEn={isEn}/></div>
    )}
    {loading ? <LoadingSkeleton rows={5} label={isEn ? "Loading tools" : "Đang tải công cụ"}/> : error && items.length === 0 ? <ErrorState title={isEn ? "Tools could not be loaded" : "Không thể tải công cụ"} description={error} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : (isGuest ? items.length === 0 : filtered.length === 0) ? <section className="card"><EmptyState icon={Wrench} title={isEn ? "No matching tools" : "Chưa có tool phù hợp"} description={isEn ? "Verified study and productivity tools published by STP will appear here." : "Ban quản trị STP sẽ cập nhật các công cụ học tập và tiện ích đã kiểm tra nguồn tại đây."}/></section> : <>
      {error && <div className="alert" role="status">{error}</div>}
      <div className="grid two-col-equal">{visibleItems.map(item => {
        const rawSafeUrl = safeExternalUrl(item.sourceUrl);
        const isPremium = isPremiumToolPricing(item.pricing);
        const unlockedUrl = isPremium && !canAccessPremium ? null : (unlockedUrls[item.id] || rawSafeUrl);
        const hasLink = Boolean(unlockedUrl || item.hasProtectedUrl || (isPremium && rawSafeUrl));
        return (
          <article className="card item-card" key={item.id} id={item.id}>
            <div className="item-meta">
              <span className="badge badge-blue">{localizeToolCategory(item.category, isEn)}</span>
              {isPremium ? (
                <span className="badge tool-premium-badge">
                  <Crown size={11} aria-hidden="true" />
                  Premium
                </span>
              ) : (
                <span className="badge">{isEn ? "Free" : "Miễn phí"}</span>
              )}
              {item.verified && <span className="badge badge-green">{isEn ? "Source verified" : "Đã xác minh nguồn"}</span>}
            </div>
            <h3>{item.title}</h3>
            <p>{item.summary}</p>
            <div className="item-footer">
              <span>{formatToolPricing(item.pricing, isEn)}</span>
              <span><CalendarClock size={13} style={{verticalAlign:"middle",marginRight:5}}/>{formatDate(item.createdAt)}</span>
            </div>
            <div className="toolbar" style={{marginTop:14}}>
              <BookmarkButton itemId={item.id} itemType="tool" title={item.title} path="/tools" category={item.category}/>
              {hasLink && (isPremium && !canAccessPremium ? (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setDeniedTool(item)}
                  style={{ minHeight: 30, padding: "0 10px", fontSize: 11 }}
                >
                  <Lock size={13} aria-hidden="true" />
                  {isEn ? "Open Premium tool" : "Mở liên kết Premium"}
                </button>
              ) : unlockedUrl ? (
                <a href={unlockedUrl} target="_blank" rel="noopener noreferrer" className="text-link">
                  {isEn ? "Open tool" : "Truy cập công cụ"} <ArrowUpRight size={13} style={{verticalAlign:"middle"}}/>
                </a>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={unlockingId === item.id}
                  onClick={() => void unlockPremiumTool(item)}
                  style={{ minHeight: 30, padding: "0 11px", fontSize: 11 }}
                >
                  <Crown size={13} aria-hidden="true" />
                  {unlockingId === item.id
                    ? (isEn ? "Verifying..." : "Đang xác thực...")
                    : (isEn ? "Unlock Premium link" : "Mở liên kết Premium")}
                </button>
              ))}
            </div>
          </article>
        );
      })}</div>
      {isGuest ? (
        <GuestPreviewGate
          isEn={isEn}
          section="tools"
          hiddenCount={hiddenTools.length}
          blurredContent={blurredToolTeasers.length > 0 ? (
            <div className="grid two-col-equal">
              {blurredToolTeasers.map((item) => {
                const isPremium = isPremiumToolPricing(item.pricing);
                return (
                  <article className="card item-card" key={item.id}>
                    <div className="item-meta">
                      <span className="badge badge-blue">{localizeToolCategory(item.category, isEn)}</span>
                      {isPremium ? (
                        <span className="badge tool-premium-badge">
                          <Crown size={11} aria-hidden="true" />
                          Premium
                        </span>
                      ) : (
                        <span className="badge">{isEn ? "Free" : "Miễn phí"}</span>
                      )}
                      {item.verified && <span className="badge badge-green">{isEn ? "Source verified" : "Đã xác minh nguồn"}</span>}
                    </div>
                    <h3>{item.title}</h3>
                    <p>{item.summary}</p>
                    <div className="item-footer">
                      <span>{formatToolPricing(item.pricing, isEn)}</span>
                      <span><CalendarClock size={13} style={{verticalAlign:"middle",marginRight:5}}/>{formatDate(item.createdAt)}</span>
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
          pageSize={TOOLS_PAGE_SIZE}
          onPageChange={handlePageChange}
          isEn={isEn}
          itemLabel={isEn ? "tools" : "công cụ"}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={() => void loadMore()}
        />
      )}
    </>}
    <div className="notice" style={{marginTop:18}}>{isEn ? "STP curates tools and links to official websites. Review permissions and account security before connecting third-party apps." : "STP chỉ tổng hợp công cụ và dẫn tới trang chính thức. Hãy kiểm tra kỹ quyền truy cập và bảo mật tài khoản trước khi kết nối ứng dụng bên thứ ba."}</div>
    {deniedTool && (
      <div className="forum-modal-backdrop" role="presentation" onClick={() => setDeniedTool(null)}>
        <section
          className="forum-composer-modal confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="premium-tool-denied-title"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="forum-composer-head">
            <div>
              <h2 id="premium-tool-denied-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Lock size={17} aria-hidden="true" />
                {isEn ? "Premium access required" : "Bạn không có quyền truy cập"}
              </h2>
              <p>{deniedTool.title}</p>
            </div>
            <button type="button" className="forum-modal-close" onClick={() => setDeniedTool(null)} aria-label={isEn ? "Close" : "Đóng"}>
              <X size={15} />
            </button>
          </div>
          <div className="confirm-modal-body">
            <p className="confirm-modal-desc">
              {!user
                ? (isEn
                  ? "Sign in or create an account to check your STP rank and access Premium tools."
                  : "Vui lòng đăng nhập hoặc đăng ký tài khoản để kiểm tra quyền thành viên và mở liên kết Tool Premium.")
                : (isEn
                  ? "Free accounts do not have permission to open Premium tool links. Upgrade to STP Premium (15,000 VND/month) to unlock all Premium tools."
                  : "Tài khoản Free không có quyền mở liên kết của Tool Premium. Hãy nâng cấp lên gói Premium (15.000 đ/tháng) để mở khóa toàn bộ Tool Premium.")}
            </p>
            <div className="forum-composer-actions">
              <button type="button" className="btn btn-outline" onClick={() => setDeniedTool(null)}>
                {isEn ? "Close" : "Đóng"}
              </button>
              {!user ? (
                <>
                  <Link href="/register" className="btn btn-outline" onClick={() => setDeniedTool(null)}>
                    {isEn ? "Register" : "Đăng ký"}
                  </Link>
                  <Link href="/login" className="btn btn-primary" onClick={() => setDeniedTool(null)}>
                    {isEn ? "Sign in" : "Đăng nhập"}
                  </Link>
                </>
              ) : (
                <Link href="/upgrade" className="btn btn-primary" onClick={() => setDeniedTool(null)}>
                  <Crown size={14} aria-hidden="true" />
                  {isEn ? "Upgrade to Premium" : "Nâng cấp Premium"}
                </Link>
              )}
            </div>
          </div>
        </section>
      </div>
    )}
    {unlockedToolModal && (!isPremiumToolPricing(unlockedToolModal.item.pricing) || canAccessPremium) && (
      <div className="forum-modal-backdrop" role="presentation" onClick={() => setUnlockedToolModal(null)}>
        <section
          className="forum-composer-modal confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="premium-tool-unlocked-title"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="forum-composer-head">
            <div>
              <h2 id="premium-tool-unlocked-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Crown size={17} aria-hidden="true" />
                {isEn ? "Premium tool link ready" : "Liên kết Premium đã sẵn sàng"}
              </h2>
              <p>{unlockedToolModal.item.title}</p>
            </div>
            <button type="button" className="forum-modal-close" onClick={() => setUnlockedToolModal(null)} aria-label={isEn ? "Close" : "Đóng"}>
              <X size={15} />
            </button>
          </div>
          <div className="confirm-modal-body">
            <p className="confirm-modal-desc">
              {isEn
                ? "Your Premium access has been verified. Click below to open the official tool website."
                : "Quyền tài khoản Premium của bạn đã được xác thực. Bấm nút bên dưới để truy cập trang chính thức."}
            </p>
            <div className="forum-composer-actions">
              <button type="button" className="btn btn-outline" onClick={() => setUnlockedToolModal(null)}>
                {isEn ? "Close" : "Đóng"}
              </button>
              <a
                href={unlockedToolModal.url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
                onClick={() => setUnlockedToolModal(null)}
              >
                {isEn ? "Open official tool" : "Mở công cụ chính thức"}
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </div>
          </div>
        </section>
      </div>
    )}
  </>;
}
