"use client";

import { useEffect, useState } from "react";
import { collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { CalendarDays, Newspaper, Search } from "lucide-react";
import { BookmarkButton } from "@/components/layout/bookmark-button";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { db } from "@/lib/firebase/client";
import { handleFirestoreError, OperationType } from "@/lib/firebase/errors";
import { formatDate } from "@/lib/utils";

type NewsItem = { id: string; title: string; summary: string; category: string; publishedAt?: unknown; authorName?: string };

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === "object" && ts !== null && "toMillis" in ts && typeof (ts as { toMillis?: unknown }).toMillis === "function") {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export default function NewsPage() {
  const [items, setItems] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const initialQuery = new URLSearchParams(window.location.search).get("q");
    if (initialQuery) setSearch(initialQuery);
  }, []);

  useEffect(() => {
    async function load() {
      if (!db) {
        setLoading(false);
        return;
      }
      try {
        try {
          const snap = await getDocs(
            query(collection(db, "news"), where("status", "==", "published"), orderBy("publishedAt", "desc"), limit(30)),
          );
          setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() } as NewsItem)));
        } catch (indexErr) {
          const code = typeof indexErr === "object" && indexErr && "code" in indexErr ? String((indexErr as { code?: unknown }).code) : "";
          if (code === "failed-precondition" || (indexErr instanceof Error && /index/i.test(indexErr.message))) {
            const fallbackSnap = await getDocs(
              query(collection(db, "news"), where("status", "==", "published"), limit(30)),
            );
            const sorted = fallbackSnap.docs
              .map((d) => ({ id: d.id, ...d.data() } as NewsItem))
              .sort((a, b) => toMillis(b.publishedAt) - toMillis(a.publishedAt));
            setItems(sorted);
          } else {
            throw indexErr;
          }
        }
      } catch (err) {
        setError("Không thể tải tin tức từ Firestore.");
        if (err instanceof Error && /permission|insufficient/i.test(err.message)) {
          handleFirestoreError(err, OperationType.LIST, "news");
        }
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  const filtered = items.filter((x) => `${x.title} ${x.summary} ${x.category}`.toLowerCase().includes(search.toLowerCase()));
  return <>
    <PageHeading eyebrow="STP EDITORIAL" title="Tin tức" description="Cập nhật thông báo, sự kiện, học bổng và thông tin hữu ích cho sinh viên." />
    {error && <div className="alert">{error}</div>}
    <div className="toolbar" style={{ marginBottom: 18 }}><div className="search-wrap"><Search size={16} /><input className="search-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm kiếm tin tức..." /></div><span className="badge">{items.length} tin</span></div>
    {loading ? <div className="card card-pad">Đang tải tin tức...</div> : filtered.length === 0 ? <section className="card"><EmptyState icon={Newspaper} title="Chưa có tin tức" description="Tin tức sẽ được cập nhật tại đây khi ban biên tập STP xuất bản nội dung." /></section> : <div className="grid three-col">{filtered.map((item) => <article className="card item-card" key={item.id} id={item.id}><div className="item-meta"><span className="badge badge-blue">{item.category}</span></div><h3>{item.title}</h3><p>{item.summary}</p><div className="item-footer"><span><CalendarDays size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />{formatDate(item.publishedAt)}</span><BookmarkButton itemId={item.id} itemType="news" title={item.title} path="/news" category={item.category} /></div></article>)}</div>}
  </>;
}
