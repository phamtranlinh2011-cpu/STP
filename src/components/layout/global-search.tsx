"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Search, X, LoaderCircle, ArrowUpRight } from "lucide-react";
import { useApp } from "@/components/providers/app-provider";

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

export function GlobalSearch() {
  const { locale, user } = useApp();
  const isEn = locale === "en";
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open || term.trim().length < 2) {
      abortRef.current?.abort();
      setHits([]); setLoading(false); setSearched(false); setError(""); setActiveIndex(0);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      if (!user) { setError(isEn ? "Sign in to search STP." : "Vui lòng đăng nhập để tìm kiếm STP."); setLoading(false); setSearched(true); return; }
      abortRef.current?.abort();
      const controller = new AbortController(); abortRef.current = controller;
      setLoading(true); setSearched(false); setError("");
      try {
        const token = await user.getIdToken();
        const response = await fetch(`/api/search?q=${encodeURIComponent(term.trim())}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal });
        const payload = await response.json() as SearchPayload;
        if (!response.ok) throw new Error(localizedSearchError(response.status, isEn));
        if (active) { setHits(Array.isArray(payload.results) ? payload.results : []); setActiveIndex(0); setSearched(true); }
      } catch (cause) {
        if (active && !(cause instanceof DOMException && cause.name === "AbortError")) {
          setError(cause instanceof Error ? cause.message : (isEn ? "Search failed." : "Không thể tìm kiếm.")); setSearched(true); setHits([]);
        }
      } finally { if (active) setLoading(false); }
    }, 300);
    return () => { active = false; window.clearTimeout(timer); abortRef.current?.abort(); };
  }, [open, term, user, isEn]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && hits.length) { event.preventDefault(); setActiveIndex(current => Math.min(current + 1, hits.length - 1)); }
    if (event.key === "ArrowUp" && hits.length) { event.preventDefault(); setActiveIndex(current => Math.max(0, current - 1)); }
    if (event.key === "Enter" && hits[activeIndex]) { event.preventDefault(); window.location.assign(resultHref(hits[activeIndex], term)); setOpen(false); }
  }

  return <div className="global-search-root">
    <button type="button" className="icon-button" aria-label={isEn ? "Open global search" : "Mở tìm kiếm toàn trang"} aria-expanded={open} aria-haspopup="dialog" onClick={() => { setOpen(value => !value); setTerm(""); window.setTimeout(() => inputRef.current?.focus(), 0); }}>
      {open ? <X size={17}/> : <Search size={17}/>}
    </button>
    {open && <div className="global-search-panel" role="dialog" aria-label={isEn ? "Global search" : "Tìm kiếm toàn trang"} aria-modal="false">
      <div className="global-search-input"><Search size={16}/><input ref={inputRef} autoFocus value={term} onChange={event => setTerm(event.target.value)} placeholder={isEn ? "Search news, opportunities, tools, materials, Forum..." : "Tìm tin tức, cơ hội, công cụ, tài liệu, diễn đàn..."} aria-label={isEn ? "Search all STP content" : "Tìm kiếm toàn bộ nội dung STP"} aria-controls="global-search-results" aria-activedescendant={hits[activeIndex] ? `global-search-${hits[activeIndex].id}` : undefined} onKeyDown={onInputKeyDown}/></div>
      <div className="global-search-results" id="global-search-results" role="listbox" aria-label={isEn ? "Search results" : "Kết quả tìm kiếm"} aria-busy={loading} aria-live="polite">
        {term.trim().length < 2 ? <p className="muted global-search-hint">{isEn ? "Enter at least 2 characters to search across STP." : "Nhập ít nhất 2 ký tự để tìm trên toàn STP."}</p> : loading ? <p className="muted global-search-hint"><LoaderCircle size={14} className="spin"/> {isEn ? "Searching..." : "Đang tìm kiếm..."}</p> : error ? <p className="muted global-search-hint" role="alert">{error}</p> : hits.length ? hits.map((hit, index) => <Link key={`${hit.type}-${hit.id}`} id={`global-search-${hit.id}`} role="option" aria-selected={index === activeIndex} href={resultHref(hit, term)} className={`global-search-hit${index === activeIndex ? " active" : ""}`} onMouseEnter={() => setActiveIndex(index)} onClick={() => setOpen(false)}><span className="global-search-hit-type">{TYPE_LABELS[hit.type]?.[isEn ? "en" : "vi"] || hit.type}</span><strong>{hit.title || (isEn ? "Untitled" : "Chưa có tiêu đề")}</strong>{hit.summary && <span>{hit.summary.slice(0, 150)}</span>}<ArrowUpRight size={14}/></Link>) : searched ? <p className="muted global-search-hint">{isEn ? "No matching results found." : "Không tìm thấy kết quả phù hợp."}</p> : null}
      </div>
      <div className="global-search-foot">{isEn ? "Search covers published news, opportunities, tools, materials and Forum posts." : "Tìm kiếm tin tức, cơ hội, công cụ, tài liệu và bài viết Forum đã xuất bản."}</div>
    </div>}
  </div>;
}
