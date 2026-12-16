"use client";

import { useState, type FormEvent } from "react";
import { addDoc, collection, doc, getDoc, serverTimestamp } from "firebase/firestore";
import { BellRing, ShieldAlert } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { logAdminAction } from "@/lib/audit-client";
export default function AdminNotificationsPage() {
  const { authLoading, accountReady, userRole, locale } = useApp();
  const isEn = locale === "en";
  const isAdmin = userRole === "admin" || userRole === "super_admin";
  const [uid, setUid] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !isAdmin) return;
    const target = uid.trim(), cleanTitle = title.trim().slice(0, 120), cleanBody = body.trim().slice(0, 500);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(target) || cleanTitle.length < 1 || cleanBody.length < 1) { setError(isEn ? "Enter a valid member UID, title and message." : "Vui lòng nhập UID, tiêu đề và nội dung hợp lệ."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const recipient = await getDoc(doc(db, "users", target));
      if (!recipient.exists() || recipient.data().status !== "active") throw new Error("Member is not active");
      if (recipient.data().preferences?.notifyAnnouncements === false) throw new Error("Notifications are disabled by this member");
      const ref = await addDoc(collection(db, "notifications"), { uid: target, title: cleanTitle, body: cleanBody, isRead: false, type: "announcement", createdAt: serverTimestamp() });
      await logAdminAction("notification.create", "notification", ref.id, `Sent a notification to ${target}.`);
      setMessage(isEn ? "Notification sent." : "Đã gửi thông báo."); setTitle(""); setBody("");
    } catch (err) { setError(err instanceof Error && err.message === "Notifications are disabled by this member" ? (isEn ? "This member has disabled STP announcements." : "Thành viên này đã tắt thông báo STP.") : (isEn ? "Unable to send notification. Check the member UID and permissions." : "Không thể gửi thông báo. Hãy kiểm tra UID thành viên và quyền quản trị.")); }
    finally { setBusy(false); }
  }
  if (authLoading || !accountReady) return <LoadingSkeleton rows={4} label={isEn ? "Checking permissions" : "Đang kiểm tra quyền"}/>;
  if (!isAdmin) return <section className="card card-pad"><EmptyState icon={ShieldAlert} title={isEn ? "Administrator only" : "Chỉ dành cho quản trị viên"} description={isEn ? "This area is restricted to verified STP administrators." : "Khu vực này chỉ dành cho quản trị viên STP đã xác minh."}/></section>;
  return <>
    <PageHeading eyebrow="MEMBER COMMUNICATION" title={isEn ? "Send notification" : "Gửi thông báo"} description={isEn ? "Send an in-app notification to one member using their Firebase UID." : "Gửi thông báo trong ứng dụng đến một thành viên bằng Firebase UID."}/>
    {error && <div className="alert">{error}</div>}{message && <div className="alert success">{message}</div>}
    <form className="card card-pad" onSubmit={(event) => void submit(event)}><h2 className="section-title" style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}><BellRing size={18} aria-hidden="true"/>{isEn ? "New notification" : "Thông báo mới"}</h2><div className="field"><label htmlFor="admin-notif-uid">Firebase UID</label><input id="admin-notif-uid" value={uid} onChange={(event) => setUid(event.target.value)} maxLength={128} required/></div><div className="field"><label htmlFor="admin-notif-title">{isEn ? "Title" : "Tiêu đề"}</label><input id="admin-notif-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} required/></div><div className="field"><label htmlFor="admin-notif-body">{isEn ? "Message" : "Nội dung"}</label><textarea id="admin-notif-body" rows={4} value={body} onChange={(event) => setBody(event.target.value)} maxLength={500} required/></div><button type="submit" className="btn btn-primary" disabled={busy}>{busy ? (isEn ? "Sending..." : "Đang gửi...") : (isEn ? "Send notification" : "Gửi thông báo")}</button></form>
  </>;
}
