"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell, BellRing, Check, CheckCheck, Clock3, FileText, Heart, MessageCircle,
  RefreshCw, Trash2, UserPlus, Wrench,
} from "lucide-react";
import {
  collection, deleteDoc, doc, getDocs, limit, onSnapshot, orderBy, query,
  serverTimestamp, startAfter, updateDoc, where, writeBatch,
  type DocumentData, type QueryDocumentSnapshot,
} from "firebase/firestore";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { formatDate } from "@/lib/utils";

type NoticeType = "like" | "comment" | "follow" | "announcement" | "system" | "drl" | "other";
type Notice = {
  id: string; uid: string; title: string; body: string; isRead: boolean; type?: NoticeType;
  actorUid?: string; actorName?: string; targetType?: string; targetId?: string; href?: string;
  createdAt?: unknown;
};
type Filter = "all" | "unread" | NoticeType;
const PAGE_SIZE = 30;

function toMillis(value: unknown): number {
  if (value && typeof value === "object" && "toMillis" in value && typeof (value as { toMillis?: unknown }).toMillis === "function") return (value as { toMillis: () => number }).toMillis();
  if (typeof value === "string") return Date.parse(value) || 0;
  return 0;
}
function relativeTime(value: unknown, isEn: boolean): string {
  const time = toMillis(value);
  if (!time) return isEn ? "Recently" : "Gần đây";
  const elapsed = Math.max(0, Date.now() - time);
  const minutes = Math.floor(elapsed / 60_000);
  const hours = Math.floor(elapsed / 3_600_000);
  const days = Math.floor(elapsed / 86_400_000);
  if (minutes < 1) return isEn ? "Just now" : "Vừa xong";
  if (minutes < 60) return isEn ? `${minutes}m ago` : `${minutes} phút trước`;
  if (hours < 24) return isEn ? `${hours}h ago` : `${hours} giờ trước`;
  if (days < 7) return isEn ? `${days}d ago` : `${days} ngày trước`;
  return formatDate(value);
}

function dateGroup(value: unknown, isEn: boolean): string {
  const time = toMillis(value);
  if (!time) return isEn ? "Earlier" : "Trước đó";
  const now = new Date();
  const date = new Date(time);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  if (startDate === startToday) return isEn ? "Today" : "Hôm nay";
  if (startDate === startToday - 86_400_000) return isEn ? "Yesterday" : "Hôm qua";
  return isEn ? "Earlier" : "Trước đó";
}
function safeInternalHref(value?: string): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  return value;
}
function noticeIcon(type?: NoticeType) {
  if (type === "like") return Heart;
  if (type === "comment") return MessageCircle;
  if (type === "follow") return UserPlus;
  if (type === "announcement" || type === "system") return BellRing;
  if (type === "drl") return FileText;
  return Wrench;
}

function noticeTitle(item: Notice, isEn: boolean): string {
  if (item.type === "like") return isEn ? "Someone liked your post" : "Có người thích bài viết của bạn";
  if (item.type === "comment") return isEn ? "New comment on your post" : "Có bình luận mới trên bài viết của bạn";
  if (item.type === "follow") return isEn ? "You have a new follower" : "Có người mới theo dõi bạn";
  return item.title;
}

function noticeBody(item: Notice, isEn: boolean): string {
  const actor = item.actorName?.trim() || (isEn ? "A member" : "Một thành viên");
  if (item.type === "like") return isEn ? `${actor} liked your post.` : `${actor} đã thích bài viết của bạn.`;
  if (item.type === "follow") return isEn ? `${actor} started following you.` : `${actor} đã bắt đầu theo dõi bạn.`;
  if (item.type === "comment") {
    const content = item.body.startsWith(`${item.actorName || ""}:`) ? item.body.slice((item.actorName || "").length + 1).trim() : item.body;
    return `${actor}: ${content}`;
  }
  return item.body;
}

export default function NotificationsPage() {
  const router = useRouter();
  const { user, locale } = useApp();
  const isEn = locale === "en";
  const [items, setItems] = useState<Notice[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [busyIds, setBusyIds] = useState<string[]>([]);
  const oldestCursor = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const loadedOlder = useRef(false);

  useEffect(() => {
    if (!db || !user) { setItems([]); setLoading(false); return; }
    setLoading(true); setError(""); setItems([]); oldestCursor.current = null; loadedOlder.current = false; setHasMore(false);
    const feed = query(collection(db, "notifications"), where("uid", "==", user.uid), orderBy("createdAt", "desc"), limit(PAGE_SIZE));
    const unsubscribe = onSnapshot(feed, snapshot => {
      const newest = snapshot.docs.map(item => ({ id: item.id, ...item.data() } as Notice));
      if (!loadedOlder.current) {
        oldestCursor.current = snapshot.docs.at(-1) ?? null;
        setHasMore(snapshot.size === PAGE_SIZE);
      }
      setItems(current => {
        const newestIds = new Set(newest.map(item => item.id));
        const older = current.filter(item => !newestIds.has(item.id));
        return [...newest, ...older].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      });
      setLoading(false);
    }, () => {
      setError(isEn ? "Unable to load notifications. Check your connection and try again." : "Không thể tải thông báo. Hãy kiểm tra kết nối và thử lại.");
      setLoading(false);
    });
    return () => unsubscribe();
  }, [user, isEn]);

  const loadMore = useCallback(async () => {
    if (!db || !user || !oldestCursor.current || loadingMore || !hasMore) return;
    setLoadingMore(true); setError("");
    try {
      const nextQuery = query(collection(db, "notifications"), where("uid", "==", user.uid), orderBy("createdAt", "desc"), startAfter(oldestCursor.current), limit(PAGE_SIZE));
      const snapshot = await getDocs(nextQuery);
      const nextItems = snapshot.docs.map(item => ({ id: item.id, ...item.data() } as Notice));
      if (snapshot.docs.length) {
        oldestCursor.current = snapshot.docs[snapshot.docs.length - 1];
        loadedOlder.current = true;
        setItems(current => {
          const seen = new Set(current.map(item => item.id));
          return [...current, ...nextItems.filter(item => !seen.has(item.id))].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        });
      }
      setHasMore(snapshot.size === PAGE_SIZE);
    } catch {
      setError(isEn ? "Unable to load older notifications." : "Không thể tải thông báo cũ hơn.");
    } finally { setLoadingMore(false); }
  }, [user, loadingMore, hasMore, isEn]);

  async function markRead(item: Notice) {
    if (!db || item.isRead || busyIds.includes(item.id)) return;
    setBusyIds(current => [...current, item.id]);
    try {
      await updateDoc(doc(db, "notifications", item.id), { isRead: true, readAt: serverTimestamp() });
      setItems(current => current.map(row => row.id === item.id ? { ...row, isRead: true } : row));
    } catch { setError(isEn ? "Could not update this notification." : "Không thể cập nhật thông báo này."); }
    finally { setBusyIds(current => current.filter(id => id !== item.id)); }
  }

  async function markAllRead() {
    if (!db) return;
    const unread = filteredItems.filter(item => !item.isRead);
    if (!unread.length) return;
    setError("");
    try {
      for (let offset = 0; offset < unread.length; offset += 450) {
        const batch = writeBatch(db);
        unread.slice(offset, offset + 450).forEach(item => batch.update(doc(db!, "notifications", item.id), { isRead: true, readAt: serverTimestamp() }));
        await batch.commit();
      }
      setItems(current => current.map(item => unread.some(row => row.id === item.id) ? { ...item, isRead: true } : item));
    } catch { setError(isEn ? "Unable to mark all loaded notifications as read." : "Không thể đánh dấu toàn bộ thông báo đã tải là đã đọc."); }
  }

  async function removeNotification(item: Notice) {
    if (!db || busyIds.includes(item.id)) return;
    setBusyIds(current => [...current, item.id]);
    try {
      await deleteDoc(doc(db, "notifications", item.id));
      setItems(current => current.filter(row => row.id !== item.id));
    } catch { setError(isEn ? "Unable to delete this notification." : "Không thể xóa thông báo này."); }
    finally { setBusyIds(current => current.filter(id => id !== item.id)); }
  }

  async function openNotice(item: Notice) {
    await markRead(item);
    const href = safeInternalHref(item.href);
    if (href) router.push(href);
  }

  const unreadCount = items.filter(item => !item.isRead).length;
  const filteredItems = useMemo(() => items.filter(item => {
    if (filter === "all") return true;
    if (filter === "unread") return !item.isRead;
    return (item.type || "other") === filter;
  }), [items, filter]);
  const groupedItems = useMemo(() => {
    const groups = new Map<string, Notice[]>();
    filteredItems.forEach(item => {
      const group = dateGroup(item.createdAt, isEn);
      groups.set(group, [...(groups.get(group) || []), item]);
    });
    return [...groups.entries()];
  }, [filteredItems, isEn]);
  const filterOptions: { value: Filter; label: string }[] = [
    { value: "all", label: isEn ? "All" : "Tất cả" }, { value: "unread", label: isEn ? "Unread" : "Chưa đọc" },
    { value: "like", label: isEn ? "Likes" : "Lượt thích" }, { value: "comment", label: isEn ? "Comments" : "Bình luận" },
    { value: "follow", label: isEn ? "Followers" : "Theo dõi" }, { value: "announcement", label: isEn ? "Announcements" : "Thông báo STP" },
    { value: "system", label: isEn ? "System" : "Hệ thống" }, { value: "drl", label: "DRL" },
  ];

  return <>
    <PageHeading eyebrow="YOUR UPDATES" title={isEn ? "Notifications" : "Thông báo"} description={isEn ? "Activity and updates connected to your STP account." : "Hoạt động và cập nhật liên quan đến tài khoản STP của bạn."} action={unreadCount > 0 ? <button type="button" className="btn btn-outline" onClick={() => void markAllRead()}><CheckCheck size={15}/>{isEn ? "Mark loaded as read" : "Đánh dấu đã tải là đã đọc"}</button> : undefined}/>
    <section className="card notification-center">
      <div className="notification-center-head"><div><strong>{isEn ? "Your activity" : "Hoạt động của bạn"}</strong><span>{isEn ? `${unreadCount} unread in loaded items` : `${unreadCount} thông báo chưa đọc trong danh sách đã tải`}</span></div><span className="notification-refresh" title={isEn ? "Live updates are enabled" : "Đang bật cập nhật trực tiếp"}><RefreshCw size={15}/><span>{isEn ? "Live" : "Trực tiếp"}</span></span></div>
      <div className="notification-filters" role="group" aria-label={isEn ? "Notification filters" : "Lọc thông báo"}>{filterOptions.map(option => <button type="button" key={option.value} className={filter === option.value ? "active" : ""} onClick={() => setFilter(option.value)}>{option.label}</button>)}</div>
      {error && <div className="alert" role="status">{error} <button className="text-link" type="button" onClick={() => window.location.reload()}>{isEn ? "Retry" : "Thử lại"}</button></div>}
      {loading ? <div className="notification-loading"><span className="skeleton-line"/><span className="skeleton-line short"/><span className="skeleton-line"/></div> : filteredItems.length === 0 ? <EmptyState icon={Bell} title={filter === "unread" ? (isEn ? "No unread notifications" : "Không có thông báo chưa đọc") : (isEn ? "You are all caught up" : "Bạn đã xem hết thông báo")} description={isEn ? "New activity will appear here automatically." : "Hoạt động mới sẽ tự động xuất hiện tại đây."}/> : <div className="notification-groups">
        {groupedItems.map(([group, rows]) => <section className="notification-group" key={group}><h3>{group}</h3><div className="notification-list">{rows.map(item => {
          const Icon = noticeIcon(item.type);
          return <article className={`notification-row ${item.isRead ? "read" : "unread"}`} key={item.id}>
            <button className="notification-open" type="button" onClick={() => void openNotice(item)} aria-label={isEn ? "Open notification" : "Mở thông báo"}>
              <span className={`notification-icon type-${item.type || "other"}`}><Icon size={18}/></span>
              <span className="notification-copy"><span className="notification-title-line"><strong>{noticeTitle(item, isEn)}</strong>{!item.isRead && <i/>}</span><span>{noticeBody(item, isEn)}</span><small><Clock3 size={11}/>{relativeTime(item.createdAt, isEn)}</small>
              </span>
            </button>
            <div className="notification-row-actions">{!item.isRead && <button type="button" title={isEn ? "Mark read" : "Đánh dấu đã đọc"} aria-label={isEn ? "Mark read" : "Đánh dấu đã đọc"} disabled={busyIds.includes(item.id)} onClick={() => void markRead(item)}><Check size={15}/></button>}<button type="button" title={isEn ? "Delete" : "Xóa"} aria-label={isEn ? "Delete" : "Xóa"} disabled={busyIds.includes(item.id)} onClick={() => void removeNotification(item)}><Trash2 size={15}/></button></div>
          </article>;
        })}</div></section>)}
      </div>}
      {!loading && hasMore && <div className="notification-load-more"><button type="button" className="btn btn-outline" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? (isEn ? "Loading..." : "Đang tải...") : (isEn ? "Load older notifications" : "Tải thông báo cũ hơn")}</button></div>}
      {!loading && items.length > 0 && <p className="notification-footnote">{isEn ? "New notifications arrive in real time. Only notifications for your account are shown." : "Thông báo mới được cập nhật trực tiếp. Chỉ thông báo thuộc tài khoản của bạn được hiển thị."}</p>}
    </section>
  </>;
}
