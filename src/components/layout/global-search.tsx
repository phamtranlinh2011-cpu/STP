"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Search, X, LoaderCircle, ArrowUpRight } from "lucide-react";
import { collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { normalizeSearchText } from "@/lib/search-index.mjs";
import { toTimestampMs } from "@/lib/sort-items.mjs";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";

type SearchHit = { id: string; title: string; summary: string; category: string; type: string; path: string };
type SearchPayload = { results?: SearchHit[]; message?: string; indexed?: boolean };
const TYPE_LABELS: Record<string, { vi: string; en: string }> = {
  News: { vi: "Tin tức", en: "News" },
  Opportunities: { vi: "Cơ hội", en: "Opportunities" },
  Tools: { vi: "Công cụ", en: "Tools" },
  Materials: { vi: "Tài liệu", en: "Materials" },
  Forum: { vi: "Diễn đàn", en: "Forum" },
};

function resultHref(hit: SearchHit, term: string) {
  const encoded = encodeURIComponent(term);
  return hit.type === "Forum"
    ? `/forum?post=${encodeURIComponent(hit.id)}&q=${encoded}`
    : `${hit.path}?q=${encoded}#${encodeURIComponent(hit.id)}`;
}

function localizedSearchError(status: number, isEn: boolean) {
  if (status === 401) return isEn ? "Your session has expired. Sign in again to search." : "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
  if (status === 403) return isEn ? "Your account is not eligible to search STP." : "Tài khoản hiện không đủ điều kiện tìm kiếm STP.";
  if (status === 429) return isEn ? "You are searching too quickly. Please try again in a minute." : "Bạn tìm kiếm quá nhanh. Vui lòng thử lại sau một phút.";
  if (status === 400) return isEn ? "Enter a valid search phrase and try again." : "Vui lòng nhập từ khóa tìm kiếm hợp lệ.";
  if (status === 503 || status >= 500) return isEn ? "Search is temporarily unavailable. Please retry." : "Tìm kiếm đang tạm thời gián đoạn. Vui lòng thử lại.";
  return isEn ? "Search failed. Please try again." : "Tìm kiếm thất bại. Vui lòng thử lại.";
}

type CachedFallbackItem = {
  id: string;
  title: string;
  normalizedTitle: string;
  summary: string;
  category: string;
  authorName: string;
  type: string;
  path: string;
  createdAtMs: number;
  haystack: string;
};
let fallbackCache: { uid: string; fetchedAt: number; rows: CachedFallbackItem[] } | null = null;
const FALLBACK_CACHE_TTL_MS = 60_000;
const FALLBACK_LIMIT_PER_COLLECTION = 60;

async function clientFallbackSearch(uid: string, term: string): Promise<SearchHit[]> {
  if (!db) return [];
  const normalizedQuery = normalizeSearchText(term);
  if (normalizedQuery.length < 2) return [];
  const sources = [
    { collectionName: "news", type: "News", path: "/news", summaryField: "summary" },
    { collectionName: "opportunities", type: "Opportunities", path: "/opportunities", summaryField: "summary" },
    { collectionName: "tools", type: "Tools", path: "/tools", summaryField: "summary" },
    { collectionName: "materials", type: "Materials", path: "/materials", summaryField: "summary" },
    { collectionName: "forumPosts", type: "Forum", path: "/forum", summaryField: "content" },
  ] as const;

  let dataset = fallbackCache && fallbackCache.uid === uid && Date.now() - fallbackCache.fetchedAt < FALLBACK_CACHE_TTL_MS
    ? fallbackCache.rows
    : null;

  if (!dataset) {
    const snaps = await Promise.all(
      sources.map(async (source) => {
        try {
          const snap = await getDocs(
            query(
              collection(db!, source.collectionName),
              where("status", "==", "published"),
              orderBy("createdAt", "desc"),
              limit(FALLBACK_LIMIT_PER_COLLECTION),
            ),
          );
          return { source, docs: snap.docs };
        } catch {
          try {
            const snap = await getDocs(
              query(
                collection(db!, source.collectionName),
                where("status", "==", "published"),
                limit(FALLBACK_LIMIT_PER_COLLECTION),
              ),
            );
            return { source, docs: snap.docs };
          } catch {
            return { source, docs: [] };
          }
        }
      }),
    );

    dataset = [];
    for (const { source, docs } of snaps) {
      for (const item of docs) {
        const data = item.data();
        const title = String(data.title || "");
        const summary = String(data[source.summaryField] || "");
        const category = String(data.category || "");
        const authorName = String(data.authorName || "");
        const createdAtMs = toTimestampMs(data.updatedAt || data.createdAt);
        dataset.push({
          id: item.id,
          title,
          normalizedTitle: normalizeSearchText(title),
          summary: summary.slice(0, 180),
          category,
          authorName,
          type: source.type,
          path: source.path,
          createdAtMs,
          haystack: normalizeSearchText(`${title} ${summary} ${category} ${authorName}`),
        });
      }
    }
    fallbackCache = { uid, fetchedAt: Date.now(), rows: dataset };
  }

  const relevanceScore = (entry: CachedFallbackItem): number => {
    if (entry.normalizedTitle === normalizedQuery) return 4;
    if (entry.normalizedTitle.startsWith(normalizedQuery)) return 3;
    if (entry.normalizedTitle.includes(normalizedQuery)) return 2;
    return 1;
  };

  return dataset
    .filter((entry) => entry.haystack.includes(normalizedQuery))
    .sort((a, b) => relevanceScore(b) - relevanceScore(a) || b.createdAtMs - a.createdAtMs)
    .slice(0, 24)
    .map(({ id, title, summary, category, type, path }) => ({ id, title, summary, category, type, path }));
}

export function GlobalSearch() {
  const router = useRouter();
  const { locale, user } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const trimmedTerm = term.trim();
  const hasSearchQuery = open && trimmedTerm.length >= 2;

  useEffect(() => {
    if (!hasSearchQuery) {
      abortRef.current?.abort();
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      const en = isEnRef.current;
      if (!user) {
        if (active) {
          setError(en ? "Sign in to search STP." : "Vui lòng đăng nhập để tìm kiếm STP.");
          setLoading(false);
          setSearched(true);
        }
        return;
      }
      if (!user.emailVerified) {
        if (active) {
          setError(en ? "Verify your email to search STP." : "Vui lòng xác minh email để tìm kiếm STP.");
          setLoading(false);
          setSearched(true);
        }
        return;
      }
      abortRef.current?.abort();
      const controller = new AbortController(); abortRef.current = controller;
      setLoading(true); setSearched(false); setError("");
      try {
        const useServerApi = await isFirebaseAdminAvailable();
        let response: Response | null = null;
        if (useServerApi) {
          const token = await user.getIdToken();
          response = await fetch(`/api/search?q=${encodeURIComponent(trimmedTerm)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal });
        }
        if ((!response || response.status === 503) && db) {
          const fallbackHits = await clientFallbackSearch(user.uid, trimmedTerm);
          if (active) {
            setHits(fallbackHits);
            setActiveIndex(0);
            setSearched(true);
          }
          return;
        }
        if (!response) throw new Error(localizedSearchError(503, en));
        const payload = await response.json() as SearchPayload;
        if (!response.ok) throw new Error(localizedSearchError(response.status, en));
        if (active) { setHits(Array.isArray(payload.results) ? payload.results : []); setActiveIndex(0); setSearched(true); }
      } catch (cause) {
        if (active && !(cause instanceof DOMException && cause.name === "AbortError")) {
          setError(cause instanceof Error ? cause.message : (en ? "Search failed." : "Không thể tìm kiếm.")); setSearched(true); setHits([]);
        }
      } finally { if (active) setLoading(false); }
    }, 300);
    return () => { active = false; window.clearTimeout(timer); abortRef.current?.abort(); };
  }, [hasSearchQuery, trimmedTerm, user]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  const visibleHits = hasSearchQuery ? hits : [];
  const visibleLoading = hasSearchQuery && loading;
  const visibleSearched = hasSearchQuery && searched;
  const visibleError = hasSearchQuery ? error : "";

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && visibleHits.length) { event.preventDefault(); setActiveIndex(current => Math.min(current + 1, visibleHits.length - 1)); }
    if (event.key === "ArrowUp" && visibleHits.length) { event.preventDefault(); setActiveIndex(current => Math.max(0, current - 1)); }
    if (event.key === "Enter" && visibleHits[activeIndex]) { event.preventDefault(); router.push(resultHref(visibleHits[activeIndex], term)); setOpen(false); }
  }

  return <div className="global-search-root">
    <button ref={triggerRef} type="button" className="icon-button" aria-label={isEn ? "Open global search" : "Mở tìm kiếm toàn trang"} aria-expanded={open} aria-haspopup="dialog" onClick={() => { setOpen(value => !value); setTerm(""); setHits([]); setError(""); setSearched(false); setActiveIndex(0); window.setTimeout(() => inputRef.current?.focus(), 0); }}>
      {open ? <X size={17} aria-hidden="true"/> : <Search size={17} aria-hidden="true"/>}
    </button>
    {open && <div className="global-search-panel" role="dialog" aria-label={isEn ? "Global search" : "Tìm kiếm toàn trang"} aria-modal="false">
      <div className="global-search-input"><Search size={16} aria-hidden="true"/><input ref={inputRef} autoFocus value={term} onChange={event => { const next = event.target.value; setTerm(next); if (next.trim().length < 2) { setHits([]); setError(""); setSearched(false); setLoading(false); } }} placeholder={isEn ? "Search news, opportunities, tools, materials, Forum..." : "Tìm tin tức, cơ hội, công cụ, tài liệu, diễn đàn..."} aria-label={isEn ? "Search all STP content" : "Tìm kiếm toàn bộ nội dung STP"} aria-controls="global-search-results" aria-activedescendant={visibleHits[activeIndex] ? `global-search-${visibleHits[activeIndex].id}` : undefined} onKeyDown={onInputKeyDown}/></div>
      <div className="global-search-results" id="global-search-results" role="listbox" aria-label={isEn ? "Search results" : "Kết quả tìm kiếm"} aria-busy={visibleLoading} aria-live="polite">
        {trimmedTerm.length < 2 ? <p className="muted global-search-hint">{isEn ? "Enter at least 2 characters to search across STP." : "Nhập ít nhất 2 ký tự để tìm trên toàn STP."}</p> : visibleLoading ? <p className="muted global-search-hint"><LoaderCircle size={14} className="spin" aria-hidden="true"/> {isEn ? "Searching..." : "Đang tìm kiếm..."}</p> : visibleError ? <p className="muted global-search-hint" role="alert">{visibleError}</p> : visibleHits.length ? visibleHits.map((hit, index) => <Link key={`${hit.type}-${hit.id}`} id={`global-search-${hit.id}`} role="option" aria-selected={index === activeIndex} href={resultHref(hit, term)} className={`global-search-hit${index === activeIndex ? " active" : ""}`} onMouseEnter={() => setActiveIndex(index)} onClick={() => setOpen(false)}><span className="global-search-hit-type">{TYPE_LABELS[hit.type]?.[isEn ? "en" : "vi"] || hit.type}</span><strong>{hit.title || (isEn ? "Untitled" : "Chưa có tiêu đề")}</strong>{hit.summary && <span>{hit.summary.slice(0, 150)}</span>}<ArrowUpRight size={14} aria-hidden="true"/></Link>) : visibleSearched ? <p className="muted global-search-hint">{isEn ? "No matching results found." : "Không tìm thấy kết quả phù hợp."}</p> : null}
      </div>
      <div className="global-search-foot">{isEn ? "Search covers published news, opportunities, tools, materials and Forum posts." : "Tìm kiếm tin tức, cơ hội, công cụ, tài liệu và bài viết Forum đã xuất bản."}</div>
    </div>}
  </div>;
}
