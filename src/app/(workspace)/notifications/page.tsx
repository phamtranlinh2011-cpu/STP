"use client";

import { useEffect, useState } from "react";
import { Bell, CheckCheck, Clock3 } from "lucide-react";
import { collection, doc, getDocs, limit, orderBy, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { formatDate } from "@/lib/utils";

type Notice = { id: string; uid: string; title: string; body: string; isRead: boolean; createdAt?: unknown };

export default function NotificationsPage() {
  const { user, locale } = useApp();
  const [items, setItems] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      if (!db || !user) { setLoading(false); return; }
      try {
        let rows: Notice[] = [];
        try {
          const snap = await getDocs(query(collection(db, "notifications"), where("uid", "==", user.uid), orderBy("createdAt", "desc"), limit(50)));
          rows = snap.docs.map((item) => ({ id: item.id, ...item.data() } as Notice));
        } catch {
          const snap = await getDocs(query(collection(db, "notifications"), where("uid", "==", user.uid), limit(50)));
          rows = snap.docs.map((item) => ({ id: item.id, ...item.data() } as Notice));
          rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        }
        if (active) setItems(rows);
      } catch {
        if (active) setError(locale === "en" ? "Unable to load notifications." : "Không thể tải thông báo.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [user, locale]);

  async function markRead(item: Notice) {
    if (!db || item.isRead) return;
    try {
      await updateDoc(doc(db, "notifications", item.id), { isRead: true, readAt: serverTimestamp() });
      setItems((current) => current.map((row) => row.id === item.id ? { ...row, isRead: true } : row));
    } catch {
      setError(locale === "en" ? "Unable to update this notification." : "Không thể cập nhật thông báo này.");
    }
  }

  async function markAllRead() {
    const unread = items.filter((item) => !item.isRead);
    for (const item of unread) await markRead(item);
  }

  const unreadCount = items.filter((item) => !item.isRead).length;
  return <>
    <PageHeading eyebrow="UPDATES" title={locale === "en" ? "Notifications" : "Thông báo"} description={locale === "en" ? "Updates and reminders related to your STP account." : "Theo dõi hoạt động, cập nhật và nhắc nhở liên quan đến tài khoản STP."} action={unreadCount > 0 ? <button type="button" className="btn btn-outline" onClick={() => void markAllRead()}><CheckCheck size={15}/>{locale === "en" ? "Mark all read" : "Đánh dấu đã đọc"}</button> : undefined} />
    {error && <div className="alert">{error}</div>}
    {loading ? <section className="card card-pad">{locale === "en" ? "Loading notifications..." : "Đang tải thông báo..."}</section> : items.length === 0 ? <section className="card"><EmptyState icon={Bell} title={locale === "en" ? "You are all caught up" : "Bạn đã xem hết thông báo"} description={locale === "en" ? "New notices will appear here." : "Khi có thông báo mới, nội dung sẽ xuất hiện tại đây."}/></section> : <div className="grid">{items.map((item) => <article className={`card item-card notification-item ${item.isRead ? "is-read" : "is-unread"}`} key={item.id}><div className="item-meta"><span className={`badge ${item.isRead ? "" : "badge-blue"}`}>{item.isRead ? (locale === "en" ? "Read" : "Đã đọc") : (locale === "en" ? "Unread" : "Chưa đọc")}</span><span><Clock3 size={12} style={{verticalAlign:"middle",marginRight:4}}/>{formatDate(item.createdAt)}</span></div><h3>{item.title}</h3><p>{item.body}</p>{!item.isRead && <div className="toolbar"><button className="btn btn-outline" type="button" onClick={() => void markRead(item)}>{locale === "en" ? "Mark as read" : "Đánh dấu đã đọc"}</button></div>}</article>)}</div>}
  </>;
}

function toMillis(value: unknown): number {
  if (value && typeof value === "object" && "toMillis" in value && typeof (value as { toMillis?: unknown }).toMillis === "function") return (value as { toMillis: () => number }).toMillis();
  return 0;
}
