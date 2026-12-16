"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { useApp } from "@/components/providers/app-provider";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { db } from "@/lib/firebase/client";
import { loadUserBookmarksMap } from "@/lib/bookmarks-cache";

type Recommendation = { id: string; title: string; summary: string; category: string; path: string; type: string; score: number };
const SOURCES = [
  { collection: "news", path: "/news", type: "Tin tức", dateField: "publishedAt" },
  { collection: "opportunities", path: "/opportunities", type: "Cơ hội", dateField: "createdAt" },
  { collection: "tools", path: "/tools", type: "Công cụ", dateField: "createdAt" },
  { collection: "materials", path: "/materials", type: "Tài liệu", dateField: "createdAt" },
] as const;

let cachedRecommendations: { uid: string | null; fetchedAt: number; items: Recommendation[] } | null = null;
const REC_CACHE_TTL_MS = 60_000;

export function PersonalizedRecommendations() {
  const { user, accountReady, locale } = useApp();
  const isEn = locale === "en";
  const uid = user?.uid ?? null;
  const canLoadBookmarks = Boolean(uid && user?.emailVerified && accountReady);
  const cacheUid = canLoadBookmarks ? uid : null;
  const [items, setItems] = useState<Recommendation[]>(() =>
    cachedRecommendations && cachedRecommendations.uid === cacheUid && Date.now() - cachedRecommendations.fetchedAt < REC_CACHE_TTL_MS
      ? cachedRecommendations.items
      : [],
  );
  const [loading, setLoading] = useState(() =>
    !(cachedRecommendations && cachedRecommendations.uid === cacheUid && Date.now() - cachedRecommendations.fetchedAt < REC_CACHE_TTL_MS),
  );

  useEffect(() => {
    let active = true;
    async function load() {
      if (uid && user?.emailVerified && !accountReady) {
        return;
      }
      if (cachedRecommendations && cachedRecommendations.uid === cacheUid && Date.now() - cachedRecommendations.fetchedAt < REC_CACHE_TTL_MS) {
        if (active) {
          setItems(cachedRecommendations.items);
          setLoading(false);
        }
        return;
      }
      if (!db) {
        if (active) setLoading(false);
        return;
      }
      if (active) setLoading(true);
      try {
        const bookmarkPromise = canLoadBookmarks && uid ? loadUserBookmarksMap(uid) : Promise.resolve(null);
        const sourcePromise = Promise.all(SOURCES.map(async (source) => {
          let snap;
          try { snap = await getDocs(query(collection(db!, source.collection), where("status", "==", "published"), orderBy(source.dateField, "desc"), limit(12))); }
          catch { snap = await getDocs(query(collection(db!, source.collection), where("status", "==", "published"), limit(12))); }
          return snap.docs.map((entry) => {
            const data = entry.data();
            const dateValue = data[source.dateField];
            const timestamp = dateValue && typeof dateValue.toMillis === "function" ? Number(dateValue.toMillis()) : 0;
            return { id: entry.id, title: String(data.title || ""), summary: String(data.summary || ""), category: String(data.category || ""), path: source.path, type: source.type, timestamp };
          }).filter((entry) => entry.title.length > 0);
        }));
        const [bookmarkMap, sourceRows] = await Promise.all([bookmarkPromise, sourcePromise]);
        const categoryScores = new Map<string, number>();
        const saved = new Set<string>();
        bookmarkMap?.forEach((entry) => {
          if (entry.itemId && entry.path) saved.add(`${entry.path}/${entry.itemId}`);
          const category = entry.category?.trim().toLocaleLowerCase();
          if (category) categoryScores.set(category, (categoryScores.get(category) || 0) + 1);
        });
        const ranked = sourceRows.flat().filter((entry) => !saved.has(`${entry.path}/${entry.id}`)).map((entry) => ({
          ...entry,
          score: (categoryScores.get(entry.category.toLocaleLowerCase()) || 0) * 10 + (entry.category ? 1 : 0),
        })).sort((a, b) => b.score - a.score || b.timestamp - a.timestamp).slice(0, 6);
        cachedRecommendations = { uid: cacheUid, fetchedAt: Date.now(), items: ranked };
        if (active) setItems(ranked);
      } catch {
        if (active) setItems([]);
      } finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [uid, cacheUid, canLoadBookmarks, accountReady, user?.emailVerified]);

  if (!loading && items.length === 0) return null;
  return <section className="card card-pad" style={{ marginTop: 19 }}>
    <div className="panel-head"><div><h2 className="section-title"><Sparkles size={17} aria-hidden="true" style={{ verticalAlign: "middle", marginRight: 7, color: "var(--blue-ink)" }}/>{isEn ? "Recommended for you" : "Gợi ý dành cho bạn"}</h2><p className="section-subtitle">{isEn ? "Recommendations are based on the categories of items you save. New members see recent published content." : "Gợi ý dựa trên danh mục nội dung bạn đã lưu. Thành viên mới sẽ thấy nội dung mới được xuất bản."}</p></div></div>
    {loading ? <LoadingSkeleton rows={3} label={isEn ? "Preparing recommendations" : "Đang chuẩn bị gợi ý"}/> : <div className="grid three-col">{items.map((item) => <article className="recommendation-card" key={`${item.path}-${item.id}`}><span className="badge badge-blue">{isEn ? item.type === "Cơ hội" ? "Opportunity" : item.type === "Công cụ" ? "Tool" : item.type === "Tài liệu" ? "Material" : "News" : item.type}</span><h3>{item.title}</h3><p>{item.summary.slice(0, 170)}</p><Link className="text-link" href={`${item.path}#${item.id}`}>{isEn ? "Explore" : "Khám phá"} <ArrowUpRight size={13} aria-hidden="true"/></Link></article>)}</div>}
  </section>;
}
