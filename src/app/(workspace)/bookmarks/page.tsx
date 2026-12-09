"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Bookmark, ExternalLink, Trash2 } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { useApp } from "@/components/providers/app-provider";

type SavedItem = { id: string; uid: string; itemId: string; itemType: string; title: string; path: string; category?: string; createdAt?: string | null };

export default function BookmarksPage() {
  const { user, locale } = useApp();
  const [items, setItems] = useState<SavedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const isEn = locale === "en";

  const load = useCallback(async () => {
    if (!user) { setItems([]); setLoading(false); return; }
    setLoading(true); setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/bookmarks", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      const payload = await response.json() as { items?: SavedItem[]; message?: string };
      if (!response.ok || !Array.isArray(payload.items)) throw new Error(payload.message || (isEn ? "Unable to load saved items." : "Không thể tải danh sách đã lưu."));
      setItems(payload.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : (isEn ? "Unable to load saved items." : "Không thể tải danh sách đã lưu."));
    } finally { setLoading(false); }
  }, [user, isEn]);

  useEffect(() => { void load(); }, [load]);

  async function remove(item: SavedItem) {
    if (!user || busyId) return;
    setBusyId(item.id); setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/bookmarks?id=${encodeURIComponent(item.id)}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      const payload = await response.json() as { message?: string };
      if (!response.ok) throw new Error(payload.message || (isEn ? "Unable to remove this saved item." : "Không thể bỏ lưu mục này."));
      setItems(current => current.filter(entry => entry.id !== item.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : (isEn ? "Unable to remove this saved item." : "Không thể bỏ lưu mục này."));
    } finally { setBusyId(null); }
  }

  return <>
    <PageHeading eyebrow="PERSONAL LIBRARY" title={isEn ? "Saved items" : "Mục đã lưu"} description={isEn ? "Keep useful news, opportunities, tools and study materials in one place." : "Lưu tin tức, cơ hội, công cụ và tài liệu hữu ích để xem lại sau."} action={<button type="button" className="btn btn-outline" onClick={() => void load()} disabled={loading}>{isEn ? "Refresh" : "Tải lại danh sách"}</button>} />
    {!loading && error && items.length > 0 && <div className="alert" role="status">{error}</div>}
    {loading ? <LoadingSkeleton rows={5} label={isEn ? "Loading saved items" : "Đang tải mục đã lưu"}/> : error ? <ErrorState title={isEn ? "Saved items could not be loaded" : "Không thể tải danh sách đã lưu"} description={error} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : items.length === 0 ? <section className="card"><EmptyState icon={Bookmark} title={isEn ? "Nothing saved yet" : "Chưa có mục nào được lưu"} description={isEn ? "Use the Save button on supported items to keep them here." : "Dùng nút Lưu ở các nội dung được hỗ trợ để thêm vào đây."} /></section> : <div className="grid bookmarks-grid">{items.map((item) => <article className="card item-card bookmark-card" key={item.id}><div className="item-meta"><span className="badge badge-blue">{item.itemType}</span>{item.category && <span>· {item.category}</span>}</div><h3>{item.title}</h3><div className="toolbar"><Link className="btn btn-primary" href={item.path || "/"}>{isEn ? "Open" : "Mở mục này"} <ExternalLink size={13} /></Link><button className="btn btn-outline" type="button" disabled={busyId === item.id} onClick={() => void remove(item)}><Trash2 size={13} />{isEn ? "Remove" : "Bỏ lưu"}</button></div></article>)}</div>}
  </>;
}
