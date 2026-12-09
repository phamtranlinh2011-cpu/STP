"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { collection, deleteDoc, doc, getDocs, limit, query, where } from "firebase/firestore";
import { Bookmark, ExternalLink, Trash2 } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";

type SavedItem = { id: string; uid: string; itemId: string; itemType: string; title: string; path: string };

export default function BookmarksPage() {
  const { user, locale } = useApp();
  const [items, setItems] = useState<SavedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      if (!db || !user) { setLoading(false); return; }
      try {
        const snap = await getDocs(query(collection(db, "bookmarks"), where("uid", "==", user.uid), limit(100)));
        const rows = snap.docs.map((item) => ({ id: item.id, ...item.data() } as SavedItem));
        rows.sort((a, b) => a.title.localeCompare(b.title));
        if (active) setItems(rows);
      } catch {
        if (active) setError(locale === "en" ? "Unable to load saved items." : "Không thể tải danh sách đã lưu.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [user, locale]);

  async function remove(item: SavedItem) {
    if (!db) return;
    try {
      await deleteDoc(doc(db, "bookmarks", item.id));
      setItems((current) => current.filter((entry) => entry.id !== item.id));
    } catch {
      setError(locale === "en" ? "Unable to remove this saved item." : "Không thể bỏ lưu mục này.");
    }
  }

  return <>
    <PageHeading eyebrow="PERSONAL LIBRARY" title={locale === "en" ? "Saved items" : "Mục đã lưu"} description={locale === "en" ? "Keep useful news, opportunities, tools and study materials in one place." : "Lưu tin tức, cơ hội, công cụ và tài liệu hữu ích để xem lại sau."} />
    {error && <div className="alert">{error}</div>}
    {loading ? <section className="card card-pad">{locale === "en" ? "Loading..." : "Đang tải..."}</section> : items.length === 0 ? <section className="card"><EmptyState icon={Bookmark} title={locale === "en" ? "Nothing saved yet" : "Chưa có mục nào được lưu"} description={locale === "en" ? "Use the Save button on supported items to keep them here." : "Dùng nút Lưu ở các nội dung được hỗ trợ để thêm vào đây."} /></section> : <div className="grid">{items.map((item) => <article className="card item-card" key={item.id}><div className="item-meta"><span className="badge badge-blue">{item.itemType}</span></div><h3>{item.title}</h3><div className="toolbar"><Link className="btn btn-primary" href={item.path || "/"}>{locale === "en" ? "Open" : "Mở mục này"} <ExternalLink size={13} /></Link><button className="btn btn-outline" type="button" onClick={() => void remove(item)}><Trash2 size={13} />{locale === "en" ? "Remove" : "Bỏ lưu"}</button></div></article>)}</div>}
  </>;
}
