"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { CalendarDays, Newspaper, Search } from "lucide-react";
import { BookmarkButton } from "@/components/layout/bookmark-button";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { db } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
import { formatDate } from "@/lib/utils";
import { useApp } from "@/components/providers/app-provider";
import { normalizeSearchText } from "@/lib/search-index.mjs";
import { includeSearchTarget, useSearchTargetHighlight } from "@/lib/search-target";

type NewsItem = { id: string; title: string; summary: string; category: string; publishedAt?: unknown; authorName?: string };

function toMillis(ts: unknown): number {
  if (!ts || typeof ts !== "object" || !("toMillis" in ts) || typeof (ts as { toMillis?: unknown }).toMillis !== "function") return 0;
  return (ts as { toMillis: () => number }).toMillis();
}

export default function NewsPage() {
  const { locale } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const [items, setItems] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const initialQuery = new URLSearchParams(window.location.search).get("q");
    if (initialQuery) Promise.resolve().then(() => setSearch(initialQuery));
  }, []);

  const load = useCallback(async () => {
    await Promise.resolve();
    const en = isEnRef.current;
    if (!db) { setLoading(false); setError(en ? "Firebase is not configured." : "Firebase chưa được cấu hình."); return; }
    setLoading(true); setError("");
    try {
      let rows: NewsItem[];
      try {
        const snap = await getDocs(query(collection(db, "news"), where("status", "==", "published"), orderBy("publishedAt", "desc"), limit(30)));
        rows = snap.docs.map(document => ({ id: document.id, ...document.data() } as NewsItem));
      } catch (indexErr) {
        const code = typeof indexErr === "object" && indexErr && "code" in indexErr ? String((indexErr as { code?: unknown }).code) : "";
        if (code !== "failed-precondition" && !(indexErr instanceof Error && /index/i.test(indexErr.message))) throw indexErr;
        const fallback = await getDocs(query(collection(db, "news"), where("status", "==", "published"), limit(30)));
        rows = fallback.docs.map(document => ({ id: document.id, ...document.data() } as NewsItem)).sort((a, b) => toMillis(b.publishedAt) - toMillis(a.publishedAt));
      }
      try { rows = await includeSearchTarget(db, "news", rows); } catch { /* Search result target is optional; keep the published feed usable. */ }
      setItems(rows);
    } catch (cause) {
      setError(isEnRef.current ? "Unable to load news. Check your connection and retry." : "Không thể tải tin tức. Hãy kiểm tra kết nối và thử lại.");
      if (cause instanceof Error && /permission|insufficient/i.test(cause.message)) logFirestoreError(cause, OperationType.LIST, "news");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { Promise.resolve().then(() => { void load(); }); }, [load]);
  useSearchTargetHighlight(items);
  const filtered = useMemo(() => {
    const needle = normalizeSearchText(search);
    return items.filter(item => normalizeSearchText(`${item.title} ${item.summary} ${item.category}`).includes(needle));
  }, [items, search]);

  return <>
    <PageHeading eyebrow="STP EDITORIAL" title={isEn ? "News" : "Tin tức"} description={isEn ? "Updates, events, scholarships and useful information for students." : "Cập nhật thông báo, sự kiện, học bổng và thông tin hữu ích cho sinh viên."}/>
    <div className="toolbar" style={{ marginBottom: 18 }} role="search"><div className="search-wrap"><Search size={16}/><input className="search-input" value={search} onChange={event => setSearch(event.target.value)} placeholder={isEn ? "Search news..." : "Tìm kiếm tin tức..."} aria-label={isEn ? "Search news" : "Tìm kiếm tin tức"}/></div><span className="badge">{filtered.length} {isEn ? "items" : "tin"}</span></div>
    {loading ? <LoadingSkeleton rows={5} label={isEn ? "Loading news" : "Đang tải tin tức"}/> : error ? <ErrorState title={isEn ? "News could not be loaded" : "Không thể tải tin tức"} description={error} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : filtered.length === 0 ? <section className="card"><EmptyState icon={Newspaper} title={isEn ? "No news found" : "Chưa có tin tức"} description={isEn ? "Published news will appear here." : "Tin tức sẽ xuất hiện tại đây khi ban biên tập STP xuất bản nội dung."}/></section> : <div className="grid three-col">{filtered.map(item => <article className="card item-card" key={item.id} id={item.id}><div className="item-meta"><span className="badge badge-blue">{item.category}</span></div><h3>{item.title}</h3><p>{item.summary}</p><div className="item-footer"><span><CalendarDays size={13} style={{verticalAlign:"middle",marginRight:5}}/>{formatDate(item.publishedAt)}</span><BookmarkButton itemId={item.id} itemType="news" title={item.title} path="/news" category={item.category}/></div></article>)}</div>}
  </>;
}
