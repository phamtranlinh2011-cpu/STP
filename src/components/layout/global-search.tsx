"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Search, X, LoaderCircle, ArrowUpRight } from "lucide-react";
import { collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";

type SearchHit = { id: string; title: string; summary: string; category: string; type: string; path: string };
const SOURCES = [
  { name: "news", path: "/news", label: "Tin tức", dateField: "publishedAt" },
  { name: "opportunities", path: "/opportunities", label: "Cơ hội", dateField: "createdAt" },
  { name: "tools", path: "/tools", label: "Công cụ", dateField: "createdAt" },
  { name: "materials", path: "/materials", label: "Tài liệu", dateField: "createdAt" },
  { name: "forumPosts", path: "/forum", label: "Forum", dateField: "createdAt" },
] as const;

export function GlobalSearch() {
  const { locale } = useApp();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const isEn = locale === "en";

  useEffect(() => {
    if (!open || term.trim().length < 2 || !db) {
      setHits([]);
      setLoading(false);
      setSearched(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setSearched(false);
      const needle = term.trim().toLocaleLowerCase();
      const results = await Promise.allSettled(SOURCES.map(async (source) => {
        let snapshot;
        try { snapshot = await getDocs(query(collection(db!, source.name), where("status", "==", "published"), orderBy(source.dateField, "desc"), limit(40))); }
        catch { snapshot = await getDocs(query(collection(db!, source.name), where("status", "==", "published"), limit(40))); }
        return snapshot.docs.map((entry) => {
          const data = entry.data();
          const title = typeof data.title === "string" ? data.title : "";
          const summary = typeof data.summary === "string" ? data.summary : typeof data.content === "string" ? data.content : "";
          const category = typeof data.category === "string" ? data.category : "";
          return { id: entry.id, title, summary, category, type: source.label, path: source.path } satisfies SearchHit;
        }).filter((item) => `${item.title} ${item.summary} ${item.category}`.toLocaleLowerCase().includes(needle));
      }));
      if (active) {
        setHits(results.flatMap((result) => result.status === "fulfilled" ? result.value : []).slice(0, 20));
        setSearched(true);
        setLoading(false);
      }
    }, 280);
    return () => { active = false; window.clearTimeout(timer); };
  }, [open, term]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  return <div className="global-search-root">
    <button type="button" className="icon-button" aria-label={isEn ? "Open global search" : "Mở tìm kiếm toàn trang"} aria-expanded={open} onClick={() => { setOpen((value) => !value); setTerm(""); }}>
      {open ? <X size={17}/> : <Search size={17}/>}
    </button>
    {open && <div className="global-search-panel" role="dialog" aria-label={isEn ? "Global search" : "Tìm kiếm toàn trang"}>
      <div className="global-search-input"><Search size={16}/><input autoFocus value={term} onChange={(event) => setTerm(event.target.value)} placeholder={isEn ? "Search news, opportunities, tools, materials..." : "Tìm tin tức, cơ hội, công cụ, tài liệu..."} onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}/></div>
      <div className="global-search-results">
        {term.trim().length < 2 ? <p className="muted global-search-hint">{isEn ? "Enter at least 2 characters to search across STP." : "Nhập ít nhất 2 ký tự để tìm trên toàn STP."}</p> : loading ? <p className="muted global-search-hint"><LoaderCircle size={14} className="spin"/> {isEn ? "Searching..." : "Đang tìm kiếm..."}</p> : hits.length ? hits.map((hit) => <Link key={`${hit.type}-${hit.id}`} href={`${hit.path}?q=${encodeURIComponent(term)}#${hit.id}`} className="global-search-hit" onClick={() => setOpen(false)}><span className="global-search-hit-type">{hit.type}</span><strong>{hit.title || (isEn ? "Untitled" : "Chưa có tiêu đề")}</strong>{hit.summary && <span>{hit.summary.slice(0, 150)}</span>}<ArrowUpRight size={14}/></Link>) : searched ? <p className="muted global-search-hint">{isEn ? "No matching results found." : "Không tìm thấy kết quả phù hợp."}</p> : null}
      </div>
      <div className="global-search-foot">{isEn ? "Search covers the latest published records." : "Tìm kiếm trong các nội dung đã xuất bản gần đây."}</div>
    </div>}
  </div>;
}
