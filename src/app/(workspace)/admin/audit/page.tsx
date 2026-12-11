"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { collection, getDocs, limit, orderBy, query } from "firebase/firestore";
import { ClipboardList, RefreshCw, ShieldAlert } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { formatDate } from "@/lib/utils";

type AuditRow = { id: string; actorUid: string; actorRole: string; action: string; entityType: string; entityId: string; summary: string; createdAt?: unknown };
export default function AdminAuditPage() {
  const { authLoading, accountReady, userRole, locale } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const isAdmin = userRole === "admin" || userRole === "super_admin";
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    await Promise.resolve();
    if (!db || !isAdmin) { setLoading(false); return; }
    setLoading(true); setError("");
    try {
      const snap = await getDocs(query(collection(db, "auditLogs"), orderBy("createdAt", "desc"), limit(100)));
      setRows(snap.docs.map((item) => ({ id: item.id, ...item.data() } as AuditRow)));
    } catch { setError(isEnRef.current ? "Unable to load the audit log." : "Không thể tải nhật ký hoạt động."); }
    finally { setLoading(false); }
  }, [isAdmin]);
  useEffect(() => {
    if (authLoading || !accountReady) return;
    if (isAdmin) Promise.resolve().then(() => { void load(); });
    else Promise.resolve().then(() => setLoading(false));
  }, [authLoading, accountReady, isAdmin, load]);
  if (authLoading || !accountReady) return <LoadingSkeleton rows={4} label={isEn ? "Checking permissions" : "Đang kiểm tra quyền"}/>;
  if (!isAdmin) return <section className="card card-pad"><EmptyState icon={ShieldAlert} title={isEn ? "Administrator only" : "Chỉ dành cho quản trị viên"} description={isEn ? "This area is restricted to verified STP administrators." : "Khu vực này chỉ dành cho quản trị viên STP đã xác minh."}/></section>;
  return <>
    <PageHeading eyebrow="ADMIN SECURITY" title={locale === "en" ? "Audit log" : "Nhật ký hoạt động"} description={locale === "en" ? "Administrative actions recorded by the server." : "Các hành động quản trị được ghi nhận phía máy chủ."} action={<button className="btn btn-outline" onClick={() => void load()}><RefreshCw size={14} aria-hidden="true"/>{locale === "en" ? "Refresh" : "Tải lại"}</button>} />
    {loading ? <LoadingSkeleton rows={5} label={locale === "en" ? "Loading audit log" : "Đang tải nhật ký"}/> : error ? <ErrorState title={locale === "en" ? "Audit log could not be loaded" : "Không thể tải nhật ký"} description={error} retry={() => void load()} retryLabel={locale === "en" ? "Try again" : "Thử lại"}/> : rows.length === 0 ? <section className="card"><EmptyState icon={ClipboardList} title={locale === "en" ? "No audit events" : "Chưa có nhật ký"} description={locale === "en" ? "New admin events will be recorded here." : "Các hoạt động quản trị mới sẽ được ghi lại tại đây."}/></section> : <div className="card"><div className="table-wrap"><table className="data-table"><thead><tr><th>{locale === "en" ? "Time" : "Thời gian"}</th><th>{locale === "en" ? "Action" : "Hành động"}</th><th>{locale === "en" ? "Actor" : "Người thực hiện"}</th><th>{locale === "en" ? "Details" : "Chi tiết"}</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td>{formatDate(row.createdAt)}</td><td><strong>{row.action}</strong><small>{row.actorRole}</small></td><td>{row.actorUid}</td><td>{row.summary}<small>{row.entityType}/{row.entityId}</small></td></tr>)}</tbody></table></div></div>}
  </>;
}
