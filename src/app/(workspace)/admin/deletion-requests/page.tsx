"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { collection, doc, getDocs, limit, orderBy, query, serverTimestamp, startAfter, updateDoc, where, type DocumentData, type QueryDocumentSnapshot } from "firebase/firestore";
import { Check, Clock3, RefreshCw, ShieldAlert, X, AlertTriangle } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { useApp } from "@/components/providers/app-provider";
import { auth, db } from "@/lib/firebase/client";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";
import { logAdminAction } from "@/lib/audit-client";
import { formatDate } from "@/lib/utils";

type RequestRow = { id: string; uid: string; email: string; status: string; createdAt: string | null; reviewedAt: string | null; reviewerUid: string | null };
type Filter = "pending" | "reviewing" | "approved" | "failed" | "processing" | "rejected";

function toIso(val: unknown): string | null {
  if (val && typeof val === "object" && "toDate" in val && typeof (val as { toDate?: unknown }).toDate === "function") {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return typeof val === "string" ? val : null;
}

export default function AdminDeletionRequestsPage() {
  const { authLoading, accountReady, locale, userRole } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const [filter, setFilter] = useState<Filter>("pending");
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const [pendingApprove, setPendingApprove] = useState<RequestRow | null>(null);
  const lastClientDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const orderedClientSupportedRef = useRef(true);

  const load = useCallback(async () => {
    await Promise.resolve();
    if (!auth?.currentUser) { setLoading(false); setLoadError(isEnRef.current ? "Sign in again to continue." : "Vui lòng đăng nhập lại."); return; }
    setLoading(true); setLoadError(""); setError("");
    lastClientDocRef.current = null;
    setHasMore(false);
    setNextCursor(null);
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      if (useServerApi) {
        const token = await auth.currentUser.getIdToken();
        response = await fetch(`/api/admin/deletion-requests?status=${filter}&limit=50`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      }
      if ((!response || response.status === 503) && db) {
        let snap;
        try {
          snap = await getDocs(query(collection(db, "accountDeletionRequests"), where("status", "==", filter), orderBy("createdAt", "desc"), limit(50)));
          orderedClientSupportedRef.current = true;
          lastClientDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
          setHasMore(snap.docs.length === 50);
        } catch {
          snap = await getDocs(query(collection(db, "accountDeletionRequests"), where("status", "==", filter), limit(50)));
          orderedClientSupportedRef.current = false;
        }
        const list = snap.docs
          .map((item) => {
            const d = item.data();
            return {
              id: item.id,
              uid: String(d.uid || item.id),
              email: String(d.email || ""),
              status: String(d.status || filter),
              createdAt: toIso(d.createdAt),
              reviewedAt: toIso(d.reviewedAt),
              reviewerUid: typeof d.reviewerUid === "string" ? d.reviewerUid : null,
            } satisfies RequestRow;
          })
          .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
        setRows(list);
        return;
      }
      if (!response) throw new Error("Request failed");
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Request failed");
      setRows(Array.isArray(data.requests) ? data.requests : []);
      setHasMore(Boolean(data.hasMore && data.nextCursor));
      setNextCursor(typeof data.nextCursor === "string" ? data.nextCursor : null);
    } catch (err) { setLoadError(err instanceof Error ? err.message : (isEnRef.current ? "Unable to load requests." : "Không thể tải yêu cầu.")); }
    finally { setLoading(false); }
  }, [filter]);

  const loadMore = useCallback(async () => {
    if (!auth?.currentUser || !hasMore || loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      if (useServerApi && nextCursor) {
        const token = await auth.currentUser.getIdToken();
        response = await fetch(`/api/admin/deletion-requests?status=${filter}&limit=50&cursor=${encodeURIComponent(nextCursor)}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
      }
      if ((!response || response.status === 503) && db && lastClientDocRef.current && orderedClientSupportedRef.current) {
        const snap = await getDocs(
          query(collection(db, "accountDeletionRequests"), where("status", "==", filter), orderBy("createdAt", "desc"), startAfter(lastClientDocRef.current), limit(50)),
        );
        lastClientDocRef.current = snap.docs[snap.docs.length - 1] ?? lastClientDocRef.current;
        setHasMore(snap.docs.length === 50);
        const appended = snap.docs.map((item) => {
          const d = item.data();
          return {
            id: item.id,
            uid: String(d.uid || item.id),
            email: String(d.email || ""),
            status: String(d.status || filter),
            createdAt: toIso(d.createdAt),
            reviewedAt: toIso(d.reviewedAt),
            reviewerUid: typeof d.reviewerUid === "string" ? d.reviewerUid : null,
          } satisfies RequestRow;
        });
        setRows((current) => {
          const seen = new Set(current.map((entry) => entry.id));
          return [...current, ...appended.filter((entry) => !seen.has(entry.id))];
        });
        return;
      }
      if (!response) return;
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Request failed");
      const appended: RequestRow[] = Array.isArray(data.requests) ? data.requests : [];
      setRows((current) => {
        const seen = new Set(current.map((entry) => entry.id));
        return [...current, ...appended.filter((entry) => !seen.has(entry.id))];
      });
      setHasMore(Boolean(data.hasMore && data.nextCursor));
      setNextCursor(typeof data.nextCursor === "string" ? data.nextCursor : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : (isEnRef.current ? "Unable to load more requests." : "Không thể tải thêm yêu cầu."));
    } finally {
      setLoadingMore(false);
    }
  }, [filter, hasMore, loadingMore, nextCursor]);
  useEffect(() => {
    if (authLoading || !accountReady) return;
    if (userRole === "admin" || userRole === "super_admin") Promise.resolve().then(() => { void load(); });
    else Promise.resolve().then(() => setLoading(false));
  }, [authLoading, accountReady, load, userRole]);

  async function updateStatus(item: RequestRow, status: "reviewing" | "rejected" | "approved") {
    if (status === "approved") {
      if (userRole !== "super_admin") return;
      setPendingApprove(item);
      return;
    }
    await executeUpdateStatus(item, status);
  }

  async function executeUpdateStatus(item: RequestRow, status: "reviewing" | "rejected" | "approved") {
    if (status === "approved" && userRole !== "super_admin") return;
    if (!auth?.currentUser) return;
    setBusy(item.id); setError(""); setMessage("");
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      if (useServerApi) {
        const token = await auth.currentUser.getIdToken();
        response = await fetch("/api/admin/deletion-requests", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ id: item.id, status }) });
      }
      if ((!response || response.status === 503) && db) {
        await updateDoc(doc(db, "accountDeletionRequests", item.id), {
          status,
          reviewedAt: serverTimestamp(),
          reviewerUid: auth.currentUser.uid,
        });
        await logAdminAction(
          `account.deletion_request.${status}`,
          "accountDeletionRequest",
          item.id,
          `Updated account deletion request status to ${status}.`,
        );
        setRows(current => current.filter(row => row.id !== item.id));
        setPendingApprove(null);
        setMessage(
          status === "approved"
            ? (isEn
              ? "Marked as approved in Firestore. Permanent deletion requires running the server worker with Firebase Admin credentials."
              : "Đã chuyển trạng thái sang Đã duyệt trên Firestore. Việc xóa vĩnh viễn Auth và dữ liệu cần chạy worker máy chủ có quyền Firebase Admin.")
            : (isEn ? "Request status updated." : "Đã cập nhật trạng thái yêu cầu."),
        );
        return;
      }
      if (!response) throw new Error("Request failed");
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Request failed");
      setRows(current => current.filter(row => row.id !== item.id));
      setPendingApprove(null);
      setMessage(isEn ? "Request status updated." : "Đã cập nhật trạng thái yêu cầu.");
    } catch (err) {
      setPendingApprove(null);
      setError(err instanceof Error ? err.message : (isEn ? "Unable to update request." : "Không thể cập nhật yêu cầu."));
    }
    finally { setBusy(null); }
  }

  if (authLoading || !accountReady) return <LoadingSkeleton rows={4} label={isEn ? "Checking permissions" : "Đang kiểm tra quyền"}/>;
  if (userRole !== "admin" && userRole !== "super_admin") return <section className="card card-pad"><EmptyState icon={ShieldAlert} title={isEn ? "Administrator only" : "Chỉ dành cho quản trị viên"} description={isEn ? "You do not have permission to review account requests." : "Bạn không có quyền xem yêu cầu tài khoản."}/></section>;
  const labels: Record<Filter, string> = { pending: isEn ? "Pending" : "Chờ xử lý", reviewing: isEn ? "Reviewing" : "Đang xem xét", approved: isEn ? "Approved" : "Đã duyệt", failed: isEn ? "Failed" : "Thực thi lỗi", processing: isEn ? "Processing" : "Đang xóa", rejected: isEn ? "Rejected" : "Từ chối" };
  return <>
    <PageHeading eyebrow="ACCOUNT OPERATIONS" title={isEn ? "Account deletion requests" : "Yêu cầu xóa tài khoản"} description={isEn ? "Review requests here. A Super Admin approval queues an irreversible server-side deletion worker." : "Xem xét yêu cầu tại đây. Super Admin duyệt sẽ đưa yêu cầu vào tiến trình xóa tài khoản phía máy chủ, không thể hoàn tác."} action={<button type="button" className="btn btn-outline" disabled={loading} onClick={() => void load()}><RefreshCw size={15}/>{isEn ? "Refresh" : "Tải lại"}</button>}/>
    <div className="settings-note"><AlertTriangle size={17}/><span>{isEn ? "Only a Super Admin can approve. The approved worker permanently deletes the account and owned data; keep a verified backup before approving." : "Chỉ Super Admin được duyệt. Worker sẽ xóa vĩnh viễn tài khoản và dữ liệu thuộc tài khoản; hãy bảo đảm có bản sao lưu đã xác minh trước khi duyệt."}</span></div>
    <div className="toolbar report-filters" style={{ margin: "16px 0" }} role="group" aria-label={isEn ? "Deletion request filters" : "Lọc yêu cầu xóa tài khoản"}>{(Object.keys(labels) as Filter[]).map(key => <button key={key} type="button" aria-pressed={filter === key} className={`btn ${filter === key ? "btn-primary" : "btn-outline"}`} onClick={() => setFilter(key)}>{labels[key]}</button>)}</div>
    {error && !loading && <div className="alert" role="status">{error}</div>}{loadError && !loading && rows.length > 0 && <div className="alert" role="status">{loadError}</div>}{message && <div className="alert success" role="status">{message}</div>}
    {loading ? <LoadingSkeleton rows={5} label={isEn ? "Loading deletion requests" : "Đang tải yêu cầu xóa tài khoản"}/> : loadError && rows.length === 0 ? <ErrorState title={isEn ? "Requests could not be loaded" : "Không thể tải yêu cầu"} description={loadError} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"}/> : rows.length === 0 ? <section className="card"><EmptyState icon={Clock3} title={isEn ? "No requests" : "Không có yêu cầu"} description={isEn ? "Requests in this status will appear here." : "Các yêu cầu ở trạng thái này sẽ xuất hiện tại đây."}/></section> : <><section className="card report-table-card"><div className="table-wrap"><table className="data-table report-table"><thead><tr><th>{isEn ? "Member" : "Thành viên"}</th><th>UID</th><th>{isEn ? "Submitted" : "Gửi lúc"}</th><th>{isEn ? "Status" : "Trạng thái"}</th><th>{isEn ? "Actions" : "Thao tác"}</th></tr></thead><tbody>{rows.map(item => <tr key={item.id}><td><strong>{item.email || (isEn ? "No email" : "Không có email")}</strong><small>#{item.id}</small></td><td><code>{item.uid}</code></td><td>{formatDate(item.createdAt)}</td><td><span className={`badge ${item.status === "approved" ? "badge-green" : item.status === "rejected" || item.status === "failed" ? "badge-red" : "badge-blue"}`}>{labels[item.status as Filter] || item.status}</span></td><td><div className="report-row-actions">{item.status === "pending" && <button type="button" className="report-action-btn" title={isEn ? "Start review" : "Bắt đầu xem xét"} aria-label={isEn ? "Start review" : "Bắt đầu xem xét"} disabled={busy === item.id} onClick={() => void updateStatus(item, "reviewing")}><Clock3 size={16} aria-hidden="true"/></button>}{["pending", "reviewing", "failed"].includes(item.status) && <button type="button" className="report-action-btn" title={isEn ? "Reject request" : "Từ chối yêu cầu"} aria-label={isEn ? "Reject request" : "Từ chối yêu cầu"} disabled={busy === item.id} onClick={() => void updateStatus(item, "rejected")}><X size={16} aria-hidden="true"/></button>}{userRole === "super_admin" && ["pending", "reviewing", "failed"].includes(item.status) && <button type="button" className="report-action-btn is-success" title={isEn ? "Approve deletion" : "Duyệt xóa tài khoản"} aria-label={isEn ? "Approve deletion" : "Duyệt xóa tài khoản"} disabled={busy === item.id} onClick={() => void updateStatus(item, "approved")}><Check size={16} aria-hidden="true"/></button>}</div></td></tr>)}</tbody></table></div></section>{hasMore && <div className="admin-load-more-row"><button type="button" className="btn btn-outline" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? (isEn ? "Loading more..." : "Đang tải thêm...") : (isEn ? "Load more requests" : "Tải thêm yêu cầu")}</button></div>}</>}
    <ConfirmModal
      open={Boolean(pendingApprove)}
      eyebrow={isEn ? "IRREVERSIBLE ACTION" : "THAO TÁC KHÔNG THỂ HOÀN TÁC"}
      title={isEn ? "Approve irreversible account deletion?" : "Duyệt xóa tài khoản vĩnh viễn?"}
      description={isEn
        ? `Approve irreversible account deletion for ${pendingApprove?.email || pendingApprove?.uid || "this member"}? The worker will delete their account, profile and owned content.`
        : `Duyệt xóa tài khoản không thể hoàn tác cho ${pendingApprove?.email || pendingApprove?.uid || "thành viên này"}? Worker sẽ xóa tài khoản, hồ sơ và nội dung thuộc thành viên này.`}
      confirmLabel={pendingApprove && busy === pendingApprove.id ? (isEn ? "Approving..." : "Đang duyệt...") : (isEn ? "Approve deletion" : "Duyệt xóa tài khoản")}
      cancelLabel={isEn ? "Cancel" : "Hủy"}
      tone="danger"
      busy={Boolean(pendingApprove && busy === pendingApprove.id)}
      onConfirm={() => { if (pendingApprove) void executeUpdateStatus(pendingApprove, "approved"); }}
      onClose={() => { if (!busy) setPendingApprove(null); }}
    />
  </>;
}
