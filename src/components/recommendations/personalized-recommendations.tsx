"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";

type Recommendation = { id: string; title: string; summary: string; category: string; path: string; type: string; score: number };
type BookmarkCategory = { itemId?: string; category?: string; path?: string };
const SOURCES = [
  { collection: "news", path: "/news", type: "Tin tức", dateField: "publishedAt" },
  { collection: "opportunities", path: "/opportunities", type: "Cơ hội", dateField: "createdAt" },
  { collection: "tools", path: "/tools", type: "Công cụ", dateField: "createdAt" },
  { collection: "materials", path: "/materials", type: "Tài liệu", dateField: "createdAt" },
] as const;

export function PersonalizedRecommendations() {
  const { user, locale } = useApp();
  const isEn = locale === "en";
  const [items, setItems] = useState<Recommendation[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!db) { setLoading(false); return; }
      setLoading(true);
      try {
        const bookmarkPromise = user ? getDocs(query(collection(db, "bookmarks"), where("uid", "==", user.uid), limit(50))) : Promise.resolve(null);
        const sourcePromise = Promise.all(SOURCES.map(async (source) => {
          let snap;
          try { snap = await getDocs(query(collection(db!, source.collection), where("status", "==", "published"), orderBy(source.dateField, "desc"), limit(60))); }
          catch { snap = await getDocs(query(collection(db!, source.collection), where("status", "==", "published"), limit(60))); }
          return snap.docs.map((entry) => {
            const data = entry.data();
            const dateValue = data[source.dateField];
            const timestamp = dateValue && typeof dateValue.toMillis === "function" ? Number(dateValue.toMillis()) : 0;
            return { id: entry.id, title: String(data.title || ""), summary: String(data.summary || ""), category: String(data.category || ""), path: source.path, type: source.type, timestamp };
          }).filter((entry) => entry.title.length > 0);
        }));
        const [bookmarkSnap, sourceRows] = await Promise.all([bookmarkPromise, sourcePromise]);
        const categoryScores = new Map<string, number>();
        const saved = new Set<string>();
        bookmarkSnap?.docs.forEach((entry) => {
          const data = entry.data() as BookmarkCategory;
          if (data.itemId && data.path) saved.add(`${data.path}/${data.itemId}`);
          const category = data.category?.trim().toLocaleLowerCase();
          if (category) categoryScores.set(category, (categoryScores.get(category) || 0) + 1);
        });
        const ranked = sourceRows.flat().filter((entry) => !saved.has(`${entry.path}/${entry.id}`)).map((entry) => ({
          ...entry,
          score: (categoryScores.get(entry.category.toLocaleLowerCase()) || 0) * 10 + (entry.category ? 1 : 0),
        })).sort((a, b) => b.score - a.score || b.timestamp - a.timestamp).slice(0, 6);
        if (active) setItems(ranked);
      } catch {
        if (active) setItems([]);
      } finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [user, locale]);

  if (!loading && items.length === 0) return null;
  return <section className="card card-pad" style={{ marginTop: 19 }}>
    <div className="panel-head"><div><h2 className="section-title"><Sparkles size={17} style={{ verticalAlign: "middle", marginRight: 7, color: "var(--blue)" }}/>{isEn ? "Recommended for you" : "Gợi ý dành cho bạn"}</h2><p className="section-subtitle">{isEn ? "Recommendations are based on the categories of items you save. New members see recent published content." : "Gợi ý dựa trên danh mục nội dung bạn đã lưu. Thành viên mới sẽ thấy nội dung mới được xuất bản."}</p></div></div>
    {loading ? <p className="muted">{isEn ? "Preparing recommendations..." : "Đang chuẩn bị gợi ý..."}</p> : <div className="grid three-col">{items.map((item) => <article className="recommendation-card" key={`${item.path}-${item.id}`}><span className="badge badge-blue">{isEn ? item.type === "Cơ hội" ? "Opportunity" : item.type === "Công cụ" ? "Tool" : item.type === "Tài liệu" ? "Material" : "News" : item.type}</span><h3>{item.title}</h3><p>{item.summary.slice(0, 170)}</p><Link className="text-link" href={`${item.path}#${item.id}`}>{isEn ? "Explore" : "Khám phá"} <ArrowUpRight size={13}/></Link></article>)}</div>}
  </section>;
}
