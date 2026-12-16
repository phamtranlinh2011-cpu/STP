"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bookmark, Crown, ExternalLink, Trash2 } from "lucide-react";
import { collection, deleteDoc, doc, getDocs, limit, query, where } from "firebase/firestore";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { setBookmarkCacheEntry } from "@/lib/bookmarks-cache";
import { BOOKMARK_LIMITS, getBookmarkLimitForRank } from "@/lib/firebase/onboarding-helpers.mjs";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";

type SavedItem = { id: string; uid: string; itemId: string; itemType: string; title: string; path: string; category?: string; createdAt?: string | null };

const ALLOWED_BOOKMARK_PATHS = new Set(["/news", "/opportunities", "/tools", "/materials", "/forum"]);

function bookmarkTargetHref(item: SavedItem): string {
  const basePath = ALLOWED_BOOKMARK_PATHS.has(item.path) ? item.path : "/";
  const safeId = typeof item.itemId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(item.itemId) ? item.itemId : "";
  if (!safeId) return basePath;
  if (item.itemType === "forumPost" || basePath === "/forum") {
    return `/forum?post=${encodeURIComponent(safeId)}`;
  }
  return basePath !== "/" ? `${basePath}#${encodeURIComponent(safeId)}` : "/";
}

function localizeBookmarkType(itemType: string, isEn: boolean): string {
  const map: Record<string, { vi: string; en: string }> = {
    news: { vi: "Tin tức", en: "News" },
    opportunity: { vi: "Cơ hội", en: "Opportunity" },
    tool: { vi: "Công cụ", en: "Tool" },
    material: { vi: "Tài liệu", en: "Material" },
    forumPost: { vi: "Bài viết Forum", en: "Forum post" },
  };
  const found = map[itemType];
  return found ? (isEn ? found.en : found.vi) : itemType;
}

function toMillis(ts: unknown): number {
  if (ts && typeof ts === "object" && "toMillis" in ts && typeof (ts as { toMillis?: unknown }).toMillis === "function") return (ts as { toMillis: () => number }).toMillis();
  if (typeof ts === "string") return Date.parse(ts) || 0;
  return 0;
}

export default function BookmarksPage() {
  const { user, accountReady, locale, userRank } = useApp();
  const [items, setItems] = useState<SavedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const isEn = locale === "en";
  const maxBookmarks = getBookmarkLimitForRank(userRank);
  const isPremium = userRank === "premium";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);

  const load = useCallback(async () => {
    await Promise.resolve();
    if (!accountReady) return;
    if (!user || !user.emailVerified) { setItems([]); setLoading(false); return; }
    setLoading(true); setLoadError(""); setError("");
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      if (!useServerApi && db) {
        const snap = await getDocs(query(collection(db, "bookmarks"), where("uid", "==", user.uid), limit(100)));
        const rows = snap.docs
          .map((item) => ({ id: item.id, ...item.data() } as SavedItem))
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setItems(rows);
        return;
      }
      const token = await user.getIdToken();
      const response = await fetch("/api/bookmarks", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      if (response.status === 503 && db) {
        const snap = await getDocs(query(collection(db, "bookmarks"), where("uid", "==", user.uid), limit(100)));
        const rows = snap.docs
          .map((item) => ({ id: item.id, ...item.data() } as SavedItem))
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setItems(rows);
        return;
      }
      const payload = await response.json() as { items?: SavedItem[]; message?: string };
      if (!response.ok || !Array.isArray(payload.items)) throw new Error(payload.message || (isEnRef.current ? "Unable to load saved items." : "Không thể tải danh sách đã lưu."));
      setItems(payload.items);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : (isEnRef.current ? "Unable to load saved items." : "Không thể tải danh sách đã lưu."));
    } finally { setLoading(false); }
  }, [user, accountReady]);

  useEffect(() => { Promise.resolve().then(() => { void load(); }); }, [load]);

  async function remove(item: SavedItem) {
    if (!user || busyId) return;
    setBusyId(item.id); setError("");
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      if (!useServerApi && db) {
        await deleteDoc(doc(db, "bookmarks", item.id));
        setItems(current => current.filter(entry => entry.id !== item.id));
        setBookmarkCacheEntry(user.uid, item.id, null);
        return;
      }
      const token = await user.getIdToken();
      const response = await fetch(`/api/bookmarks?id=${encodeURIComponent(item.id)}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      if (response.status === 503 && db) {
        await deleteDoc(doc(db, "bookmarks", item.id));
        setItems(current => current.filter(entry => entry.id !== item.id));
        setBookmarkCacheEntry(user.uid, item.id, null);
        return;
      }
      const payload = await response.json() as { message?: string };
      if (!response.ok) throw new Error(payload.message || (isEnRef.current ? "Unable to remove this saved item." : "Không thể bỏ lưu mục này."));
      setItems(current => current.filter(entry => entry.id !== item.id));
      setBookmarkCacheEntry(user.uid, item.id, null);
    } catch (err) {
      setError(err instanceof Error ? err.message : (isEnRef.current ? "Unable to remove this saved item." : "Không thể bỏ lưu mục này."));
    } finally { setBusyId(null); }
  }

  return <>
    <PageHeading eyebrow="PERSONAL LIBRARY" title={isEn ? "Saved items" : "Mục đã lưu"} description={isEn ? "Keep useful news, opportunities, tools and study materials in one place." : "Lưu tin tức, cơ hội, công cụ và tài liệu hữu ích để xem lại sau."} action={<button type="button" className="btn btn-outline" onClick={() => void load()} disabled={loading}>{isEn ? "Refresh" : "Tải lại danh sách"}</button>} />
    {!loading && !loadError && (
      <section className="card card-pad" style={{ marginBottom: 16, display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <strong style={{ display: "block", fontSize: 14 }}>
            {isEn
              ? `Saved capacity: ${items.length} / ${maxBookmarks} items (${isPremium ? "Premium" : "Free"})`
              : `Dung lượng đã lưu: ${items.length} / ${maxBookmarks} mục (${isPremium ? "Premium" : "Free"})`}
          </strong>
          <span className="muted" style={{ fontSize: 12 }}>
            {isPremium
              ? (isEn
                ? `Your Premium account supports up to ${BOOKMARK_LIMITS.premium} saved items.`
                : `Tài khoản Premium được lưu tối đa ${BOOKMARK_LIMITS.premium} mục.`)
              : (isEn
                ? `Free accounts can save up to ${BOOKMARK_LIMITS.free} items. Upgrade to expand to ${BOOKMARK_LIMITS.premium} items.`
                : `Tài khoản Free lưu tối đa ${BOOKMARK_LIMITS.free} mục. Nâng cấp Premium để mở rộng kho lưu từ ${BOOKMARK_LIMITS.free} lên ${BOOKMARK_LIMITS.premium} mục.`)}
          </span>
        </div>
        {!isPremium && (
          <Link href="/upgrade" className="btn btn-primary">
            <Crown size={14} aria-hidden="true" />
            {isEn ? `Upgrade (${BOOKMARK_LIMITS.premium} slots)` : `Nâng cấp (${BOOKMARK_LIMITS.premium} mục)`}
          </Link>
        )}
      </section>
    )}
    {!loading && error && <div className="alert" role="status">{error}</div>}
    {loading ? <LoadingSkeleton rows={5} label={isEn ? "Loading saved items" : "Đang tải mục đã lưu"}/> : loadError ? <ErrorState title={isEn ? "Saved items could not be loaded" : "Không thể tải danh sách đã lưu"} description={loadError} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : items.length === 0 ? <section className="card"><EmptyState icon={Bookmark} title={isEn ? "Nothing saved yet" : "Chưa có mục nào được lưu"} description={isEn ? "Use the Save button on supported items to keep them here." : "Dùng nút Lưu ở các nội dung được hỗ trợ để thêm vào đây."} /></section> : <div className="grid bookmarks-grid">{items.map((item) => <article className="card item-card bookmark-card" key={item.id}><div className="item-meta"><span className="badge badge-blue">{localizeBookmarkType(item.itemType, isEn)}</span>{item.category && <span>· {item.category}</span>}</div><h3>{item.title}</h3><div className="toolbar"><Link className="btn btn-primary" href={bookmarkTargetHref(item)}>{isEn ? "Open" : "Mở mục này"} <ExternalLink size={13} /></Link><button className="btn btn-outline" type="button" disabled={busyId === item.id} onClick={() => void remove(item)}><Trash2 size={13} />{isEn ? "Remove" : "Bỏ lưu"}</button></div></article>)}</div>}
  </>;
}
