"use client";

import { useCallback, useEffect, useState } from "react";
import { collection, doc, getDocs, limit, orderBy, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { Flag, RefreshCw } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { formatDate } from "@/lib/utils";
import { logAdminAction } from "@/lib/audit-client";

type Report = { id: string; reporterId: string; targetId: string; targetType: string; reason: string; status: string; createdAt?: unknown };
export default function AdminReportsPage() {
  const { locale } = useApp();
  const [rows, setRows] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"open" | "reviewing" | "resolved">("open");
  const load = useCallback(async () => {
    if (!db) { setLoading(false); return; }
    setLoading(true); setError("");
    try {
      let snap;
      try { snap = await getDocs(query(collection(db, "reports"), where("status", "==", statusFilter), orderBy("createdAt", "desc"), limit(100))); }
      catch { snap = await getDocs(query(collection(db, "reports"), where("status", "==", statusFilter), limit(100))); }
      setRows(snap.docs.map((item) => ({ id: item.id, ...item.data() } as Report)));
    } catch { setError(locale === "en" ? "Unable to load reports." : "Không thể tải báo cáo."); }
    finally { setLoading(false); }
  }, [statusFilter, locale]);
  useEffect(() => { void load(); }, [load]);
  async function updateStatus(item: Report, status: "reviewing" | "resolved") {
    if (!db) return;
    setBusy(item.id); setError("");
    try {
      await updateDoc(doc(db, "reports", item.id), { status, updatedAt: serverTimestamp() });
      if (status !== statusFilter) setRows((current) => current.filter((row) => row.id !== item.id));
      else setRows((current) => current.map((row) => row.id === item.id ? { ...row, status } : row));
      await logAdminAction(`report.${status}`, "report", item.id, `Report ${status}: ${item.targetType}/${item.targetId}`);
    } catch { setError(locale === "en" ? "Unable to update report." : "Không thể cập nhật báo cáo."); }
    finally { setBusy(null); }
  }
  return <>
    <PageHeading eyebrow="ADMIN MODERATION" title={locale === "en" ? "Reports" : "Báo cáo vi phạm"} description={locale === "en" ? "Review community reports and resolve inappropriate content." : "Xem xét báo cáo từ thành viên và xử lý nội dung không phù hợp."} action={<button className="btn btn-outline" onClick={() => void load()}><RefreshCw size={14}/>{locale === "en" ? "Refresh" : "Tải lại"}</button>} />
    <div className="toolbar" style={{marginBottom:16}}>{(["open", "reviewing", "resolved"] as const).map((status) => <button key={status} className={`btn ${statusFilter === status ? "btn-primary" : "btn-outline"}`} onClick={() => setStatusFilter(status)}>{status === "open" ? (locale === "en" ? "Open" : "Mới") : status === "reviewing" ? (locale === "en" ? "Reviewing" : "Đang xử lý") : (locale === "en" ? "Resolved" : "Đã xử lý")}</button>)}</div>
    {error && <div className="alert">{error}</div>}
    {loading ? <section className="card card-pad">{locale === "en" ? "Loading..." : "Đang tải..."}</section> : rows.length === 0 ? <section className="card"><EmptyState icon={Flag} title={locale === "en" ? "No reports in this status" : "Không có báo cáo ở trạng thái này"} description={locale === "en" ? "New reports will appear here." : "Báo cáo mới sẽ xuất hiện tại đây."}/></section> : <div className="grid">{rows.map((item) => <article className="card item-card" key={item.id}><div className="item-meta"><span className="badge badge-blue">{item.targetType}</span><span>{formatDate(item.createdAt)}</span></div><h3>{item.reason}</h3><p className="muted">{locale === "en" ? "Target" : "Đối tượng"}: {item.targetId} · {locale === "en" ? "Reporter" : "Người báo cáo"}: {item.reporterId}</p><div className="toolbar">{item.status === "open" && <button className="btn btn-outline" disabled={busy === item.id} onClick={() => void updateStatus(item, "reviewing")}>{locale === "en" ? "Mark reviewing" : "Đang xử lý"}</button>}{item.status !== "resolved" && <button className="btn btn-primary" disabled={busy === item.id} onClick={() => void updateStatus(item, "resolved")}>{locale === "en" ? "Resolve" : "Đã xử lý"}</button>}</div></article>)}</div>}
  </>;
}
