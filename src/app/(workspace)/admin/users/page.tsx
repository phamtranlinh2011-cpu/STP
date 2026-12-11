"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, updateDoc } from "firebase/firestore";
import { auth, db } from "@/lib/firebase/client";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { useApp } from "@/components/providers/app-provider";
import { ShieldAlert, Users, RefreshCw } from "lucide-react";

function toIso(val: unknown): string | null {
  if (val && typeof val === "object" && "toDate" in val && typeof (val as { toDate?: unknown }).toDate === "function") {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return typeof val === "string" ? val : null;
}

type Member = { uid: string; email: string; fullName: string; username: string; memberId: string; status: string; createdAt: string | null };
export default function AdminUsersPage() {
  const { authLoading, accountReady, locale, userRole } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const [rows, setRows] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    await Promise.resolve();
    if (!auth?.currentUser) { setLoading(false); setError(isEnRef.current ? "Sign in again to continue." : "Vui lòng đăng nhập lại."); return; }
    setLoading(true); setError("");
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      if (useServerApi) {
        const token = await auth.currentUser.getIdToken();
        response = await fetch("/api/admin/users/list", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      }
      if ((!response || response.status === 503) && db) {
        const database = db;
        let snap;
        try {
          snap = await getDocs(query(collection(database, "users"), orderBy("createdAt", "desc"), limit(50)));
        } catch {
          snap = await getDocs(query(collection(database, "users"), limit(50)));
        }
        const members = await Promise.all(
          snap.docs.map(async (item) => {
            const data = item.data();
            let email = "";
            try {
              const privateSnap = await getDoc(doc(database, "privateUsers", item.id));
              if (privateSnap.exists()) email = String(privateSnap.data()?.email || "");
            } catch { /* email optional if privateUsers doc missing */ }
            return {
              uid: item.id,
              email,
              fullName: String(data.fullName || ""),
              username: String(data.username || ""),
              memberId: String(data.memberId || ""),
              status: String(data.status || "active"),
              createdAt: toIso(data.createdAt),
            } satisfies Member;
          }),
        );
        setRows(members);
        return;
      }
      if (!response) throw new Error(isEnRef.current ? "Unable to load users." : "Không thể tải thành viên.");
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Request failed");
      setRows(Array.isArray(data.users) ? data.users : []);
    } catch (err) { setError(err instanceof Error ? err.message : (isEnRef.current ? "Unable to load users." : "Không thể tải thành viên.")); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    if (authLoading || !accountReady) return;
    if (userRole === "super_admin") Promise.resolve().then(() => { void load(); });
    else Promise.resolve().then(() => setLoading(false));
  }, [authLoading, accountReady, userRole, load]);
  async function setStatus(member: Member, status: "active" | "suspended") {
    if (!auth?.currentUser) return;
    setBusy(member.uid); setError("");
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      if (useServerApi) {
        const token = await auth.currentUser.getIdToken();
        response = await fetch("/api/admin/users/status", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ uid: member.uid, status }) });
      }
      if ((!response || response.status === 503) && db) {
        await updateDoc(doc(db, "users", member.uid), { status, updatedAt: serverTimestamp() });
        setRows((current) => current.map((row) => row.uid === member.uid ? { ...row, status } : row));
        return;
      }
      if (!response) throw new Error(isEn ? "Unable to update account." : "Không thể cập nhật tài khoản.");
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Request failed");
      setRows((current) => current.map((row) => row.uid === member.uid ? { ...row, status } : row));
    } catch (err) { setError(err instanceof Error ? err.message : (isEn ? "Unable to update account." : "Không thể cập nhật tài khoản.")); }
    finally { setBusy(null); }
  }
  if (authLoading || !accountReady) return <LoadingSkeleton rows={4} label={isEn ? "Checking permissions" : "Đang kiểm tra quyền"}/>;
  if (userRole !== "super_admin") return <section className="card card-pad"><EmptyState icon={ShieldAlert} title={isEn ? "Super admin only" : "Chỉ Super Admin"} description={isEn ? "Only a super administrator can manage member accounts." : "Chỉ Super Admin mới được xem và quản lý trạng thái thành viên."}/></section>;
  return <>
    <PageHeading eyebrow="ADMIN ACCESS" title={isEn ? "Member management" : "Quản lý thành viên"} description={isEn ? "Review member accounts and suspend or reactivate eligible users." : "Xem danh sách thành viên và khóa/mở khóa tài khoản đủ điều kiện."} action={<button className="btn btn-outline" onClick={() => void load()}><RefreshCw size={14}/>{isEn ? "Refresh" : "Tải lại"}</button>} />
    {error && !loading && rows.length > 0 && <div className="alert" role="status">{error}</div>}
    {loading ? <LoadingSkeleton rows={5} label={isEn ? "Loading members" : "Đang tải thành viên"}/> : error ? <ErrorState title={isEn ? "Members could not be loaded" : "Không thể tải thành viên"} description={error} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : rows.length === 0 ? <section className="card"><EmptyState icon={Users} title={isEn ? "No members found" : "Không có thành viên"} description={isEn ? "Verified member profiles will appear here." : "Thành viên đã đăng ký sẽ xuất hiện tại đây."}/></section> : <div className="grid">{rows.map((member) => <article className="card item-card" key={member.uid}><div className="item-meta"><span className={`badge ${member.status === "active" ? "badge-green" : "badge-red"}`}>{member.status}</span><span>#{member.memberId || "—"}</span></div><h3>{member.fullName || member.email}</h3><p className="muted">@{member.username || "—"} · {member.email}</p><div className="toolbar">{member.status === "active" ? <button className="btn btn-danger" disabled={busy === member.uid} onClick={() => void setStatus(member, "suspended")}>{isEn ? "Suspend" : "Tạm khóa"}</button> : <button className="btn btn-primary" disabled={busy === member.uid} onClick={() => void setStatus(member, "active")}>{isEn ? "Reactivate" : "Mở khóa"}</button>}</div></article>)}</div>}
  </>;
}
