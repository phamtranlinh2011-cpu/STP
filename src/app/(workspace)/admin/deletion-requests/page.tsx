"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Clock3, RefreshCw, ShieldAlert, X } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { useApp } from "@/components/providers/app-provider";
import { auth } from "@/lib/firebase/client";
import { formatDate } from "@/lib/utils";

type RequestRow = { id: string; uid: string; email: string; status: string; createdAt: string | null; reviewedAt: string | null; reviewerUid: string | null };
type Filter = "pending" | "reviewing" | "rejected" | "processed";

export default function AdminDeletionRequestsPage() {
  const { locale, userRole } = useApp();
  const isEn = locale === "en";
  const [filter, setFilter] = useState<Filter>("pending");
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    if (!auth?.currentUser) { setLoading(false); setError(isEn ? "Sign in again to continue." : "Vui lòng đăng nhập lại."); return; }
    setLoading(true); setError("");
    try {
      const token = await auth.currentUser.getIdToken();
      const response = await fetch(`/api/admin/deletion-requests?status=${filter}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Request failed");
      setRows(Array.isArray(data.requests) ? data.requests : []);
    } catch (err) { setError(err instanceof Error ? err.message : (isEn ? "Unable to load requests." : "Không thể tải yêu cầu.")); }
    finally { setLoading(false); }
  }, [filter, isEn]);
  useEffect(() => { if (userRole === "admin" || userRole === "super_admin") void load(); else setLoading(false); }, [load, userRole]);

  async function updateStatus(item: RequestRow, status: "reviewing" | "rejected" | "processed") {
    if (!auth?.currentUser) return;
    setBusy(item.id); setError(""); setMessage("");
    try {
      const token = await auth.currentUser.getIdToken();
      const response = await fetch("/api/admin/deletion-requests", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ id: item.id, status }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Request failed");
      setRows(current => current.filter(row => row.id !== item.id));
      setMessage(isEn ? "Request status updated." : "Đã cập nhật trạng thái yêu cầu.");
    } catch (err) { setError(err instanceof Error ? err.message : (isEn ? "Unable to update request." : "Không thể cập nhật yêu cầu.")); }
    finally { setBusy(null); }
  }

  if (userRole !== "admin" && userRole !== "super_admin") return <section className="card card-pad"><EmptyState icon={ShieldAlert} title={isEn ? "Administrator only" : "Chỉ dành cho quản trị viên"} description={isEn ? "You do not have permission to review account requests." : "Bạn không có quyền xem yêu cầu tài khoản."}/></section>;
  const labels: Record<Filter, string> = { pending: isEn ? "Pending" : "Chờ xử lý", reviewing: isEn ? "Reviewing" : "Đang xem xét", rejected: isEn ? "Rejected" : "Từ chối", processed: isEn ? "Processed" : "Đã xử lý" };
  return <>
    <PageHeading eyebrow="ACCOUNT OPERATIONS" title={isEn ? "Account deletion requests" : "Yêu cầu xóa tài khoản"} description={isEn ? "Review and track member requests. This queue does not erase Firebase accounts or content automatically." : "Xem xét và theo dõi yêu cầu của thành viên. Danh sách này không tự động xóa tài khoản Firebase hoặc nội dung."} action={<button type="button" className="btn btn-outline" disabled={loading} onClick={() => void load()}><RefreshCw size={15}/>{isEn ? "Refresh" : "Tải lại"}</button>}/>
    <div className="settings-note"><Clock3 size={17}/><span>{isEn ? "Mark a request as processed only after the approved deletion procedure has been completed outside this queue." : "Chỉ đánh dấu đã xử lý sau khi quy trình xóa dữ liệu được phê duyệt đã hoàn tất bên ngoài danh sách này."}</span></div>
    <div className="toolbar report-filters" style={{ margin: "16px 0" }}>{(Object.keys(labels) as Filter[]).map(key => <button key={key} type="button" className={`btn ${filter === key ? "btn-primary" : "btn-outline"}`} onClick={() => setFilter(key)}>{labels[key]}</button>)}</div>
    {error && <div className="alert" role="status">{error}</div>}{message && <div className="alert success" role="status">{message}</div>}
    {loading ? <section className="card card-pad">{isEn ? "Loading..." : "Đang tải..."}</section> : rows.length === 0 ? <section className="card"><EmptyState icon={Clock3} title={isEn ? "No requests" : "Không có yêu cầu"} description={isEn ? "Requests in this status will appear here." : "Các yêu cầu ở trạng thái này sẽ xuất hiện tại đây."}/></section> : <section className="card report-table-card"><div className="table-wrap"><table className="data-table report-table"><thead><tr><th>{isEn ? "Member" : "Thành viên"}</th><th>UID</th><th>{isEn ? "Submitted" : "Gửi lúc"}</th><th>{isEn ? "Status" : "Trạng thái"}</th><th>{isEn ? "Actions" : "Thao tác"}</th></tr></thead><tbody>{rows.map(item => <tr key={item.id}><td><strong>{item.email || (isEn ? "No email" : "Không có email")}</strong><small>#{item.id}</small></td><td><code>{item.uid}</code></td><td>{formatDate(item.createdAt)}</td><td><span className={`badge ${item.status === "processed" ? "badge-green" : item.status === "rejected" ? "badge-red" : "badge-blue"}`}>{labels[item.status as Filter] || item.status}</span></td><td><div className="report-row-actions">{item.status === "pending" && <button type="button" className="report-action-btn" title={isEn ? "Start review" : "Bắt đầu xem xét"} aria-label={isEn ? "Start review" : "Bắt đầu xem xét"} disabled={busy === item.id} onClick={() => void updateStatus(item, "reviewing")}><Clock3 size={16}/></button>}{!(["rejected", "processed"].includes(item.status)) && <><button type="button" className="report-action-btn is-success" title={isEn ? "Mark processed" : "Đánh dấu đã xử lý"} aria-label={isEn ? "Mark processed" : "Đánh dấu đã xử lý"} disabled={busy === item.id} onClick={() => void updateStatus(item, "processed")}><Check size={16}/></button><button type="button" className="report-action-btn" title={isEn ? "Reject request" : "Từ chối yêu cầu"} aria-label={isEn ? "Reject request" : "Từ chối yêu cầu"} disabled={busy === item.id} onClick={() => void updateStatus(item, "rejected")}><X size={16}/></button></>}</div></td></tr>)}</tbody></table></div></section>}
  </>;
}
