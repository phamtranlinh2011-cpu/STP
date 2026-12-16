"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  updateDoc,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { Check, Eye, Flag, RefreshCw, ShieldAlert } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { formatDate } from "@/lib/utils";
import { logAdminAction } from "@/lib/audit-client";

type Report = { id: string; reporterId: string; targetId: string; targetType: string; reason: string; status: string; createdAt?: unknown };
const REPORTS_PAGE_SIZE = 50;

export default function AdminReportsPage() {
  const { authLoading, accountReady, userRole, locale } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const isAdmin = userRole === "admin" || userRole === "super_admin";
  const [rows, setRows] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"open" | "reviewing" | "resolved">("open");
  const lastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const orderedCursorSupportedRef = useRef(true);

  const load = useCallback(async () => {
    await Promise.resolve();
    if (!db || !isAdmin) { setLoading(false); return; }
    setLoading(true);
    setLoadError("");
    setError("");
    lastDocRef.current = null;
    setHasMore(false);
    try {
      let snap;
      try {
        snap = await getDocs(
          query(
            collection(db, "reports"),
            where("status", "==", statusFilter),
            orderBy("createdAt", "desc"),
            limit(REPORTS_PAGE_SIZE),
          ),
        );
        orderedCursorSupportedRef.current = true;
        lastDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
        setHasMore(snap.docs.length === REPORTS_PAGE_SIZE);
      } catch {
        snap = await getDocs(query(collection(db, "reports"), where("status", "==", statusFilter), limit(REPORTS_PAGE_SIZE)));
        orderedCursorSupportedRef.current = false;
      }
      setRows(snap.docs.map((item) => ({ id: item.id, ...item.data() } as Report)));
    } catch {
      setLoadError(isEnRef.current ? "Unable to load reports." : "Không thể tải báo cáo.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, isAdmin]);

  const loadMore = useCallback(async () => {
    if (!db || !isAdmin || !lastDocRef.current || !orderedCursorSupportedRef.current || loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const snap = await getDocs(
        query(
          collection(db, "reports"),
          where("status", "==", statusFilter),
          orderBy("createdAt", "desc"),
          startAfter(lastDocRef.current),
          limit(REPORTS_PAGE_SIZE),
        ),
      );
      lastDocRef.current = snap.docs[snap.docs.length - 1] ?? lastDocRef.current;
      setHasMore(snap.docs.length === REPORTS_PAGE_SIZE);
      const nextRows = snap.docs.map((item) => ({ id: item.id, ...item.data() } as Report));
      if (nextRows.length > 0) {
        setRows((current) => {
          const seen = new Set(current.map((entry) => entry.id));
          const appended = nextRows.filter((entry) => !seen.has(entry.id));
          return appended.length > 0 ? [...current, ...appended] : current;
        });
      }
    } catch {
      setError(isEnRef.current ? "Unable to load more reports." : "Không thể tải thêm báo cáo.");
    } finally {
      setLoadingMore(false);
    }
  }, [isAdmin, loadingMore, statusFilter]);

  useEffect(() => {
    if (authLoading || !accountReady) return;
    if (isAdmin) Promise.resolve().then(() => { void load(); });
    else Promise.resolve().then(() => setLoading(false));
  }, [authLoading, accountReady, isAdmin, load]);

  async function updateStatus(item: Report, status: "reviewing" | "resolved") {
    if (!db) return;
    setBusy(item.id);
    setError("");
    try {
      await updateDoc(doc(db, "reports", item.id), { status, updatedAt: serverTimestamp() });
      if (status !== statusFilter) setRows((current) => current.filter((row) => row.id !== item.id));
      else setRows((current) => current.map((row) => (row.id === item.id ? { ...row, status } : row)));
      await logAdminAction(`report.${status}`, "report", item.id, `Report ${status}: ${item.targetType}/${item.targetId}`);
    } catch {
      setError(isEn ? "Unable to update report." : "Không thể cập nhật báo cáo.");
    } finally {
      setBusy(null);
    }
  }

  const statusLabel = (status: string) =>
    status === "open" ? (isEn ? "New" : "Mới") : status === "reviewing" ? (isEn ? "Reviewing" : "Đang xử lý") : isEn ? "Resolved" : "Đã xử lý";
  const targetLabel = (type: string) =>
    type === "forumPost" ? (isEn ? "Forum post" : "Bài viết Forum") : type === "profile" ? (isEn ? "Member profile" : "Hồ sơ thành viên") : type;

  if (authLoading || !accountReady) return <LoadingSkeleton rows={4} label={isEn ? "Checking permissions" : "Đang kiểm tra quyền"} />;
  if (!isAdmin) return <section className="card card-pad"><EmptyState icon={ShieldAlert} title={isEn ? "Administrator only" : "Chỉ dành cho quản trị viên"} description={isEn ? "This area is restricted to verified STP administrators." : "Khu vực này chỉ dành cho quản trị viên STP đã xác minh."} /></section>;

  return (
    <>
      <PageHeading
        eyebrow="ADMIN MODERATION"
        title={isEn ? "Reports" : "Báo cáo vi phạm"}
        description={isEn ? "Review community reports in one moderation table." : "Theo dõi và xử lý báo cáo của cộng đồng trong một bảng quản lý."}
        action={
          <button className="btn btn-outline" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} />
            {isEn ? "Refresh" : "Tải lại"}
          </button>
        }
      />
      <div className="toolbar report-filters" style={{ marginBottom: 16 }} role="group" aria-label={isEn ? "Report status filters" : "Lọc trạng thái báo cáo"}>
        {(["open", "reviewing", "resolved"] as const).map((status) => (
          <button type="button" key={status} aria-pressed={statusFilter === status} className={`btn ${statusFilter === status ? "btn-primary" : "btn-outline"}`} onClick={() => setStatusFilter(status)}>
            {statusLabel(status)}
          </button>
        ))}
      </div>
      {error && !loading && <div className="alert" role="status">{error}</div>}
      {loading ? (
        <LoadingSkeleton rows={5} label={isEn ? "Loading reports" : "Đang tải báo cáo"} />
      ) : loadError ? (
        <ErrorState title={isEn ? "Reports could not be loaded" : "Không thể tải báo cáo"} description={loadError} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"} />
      ) : rows.length === 0 ? (
        <section className="card">
          <EmptyState icon={Flag} title={isEn ? "No reports in this status" : "Không có báo cáo ở trạng thái này"} description={isEn ? "New reports will appear here." : "Báo cáo mới sẽ xuất hiện tại đây."} />
        </section>
      ) : (
        <>
          <section className="card report-table-card">
            <div className="report-table-heading">
              <div>
                <h2>{isEn ? "Community reports" : "Danh sách báo cáo"}</h2>
                <p>{isEn ? "Paginated community reports by status" : "Danh sách báo cáo theo trạng thái"}</p>
              </div>
              <span className="badge badge-blue">
                {rows.length} {isEn ? "reports" : "báo cáo"}
              </span>
            </div>
            <div className="table-wrap">
              <table className="data-table report-table">
                <thead>
                  <tr>
                    <th>{isEn ? "Report" : "Nội dung báo cáo"}</th>
                    <th>{isEn ? "Reported item" : "Đối tượng"}</th>
                    <th>{isEn ? "Reporter" : "Người gửi"}</th>
                    <th>{isEn ? "Submitted" : "Thời gian"}</th>
                    <th>{isEn ? "Status" : "Trạng thái"}</th>
                    <th>{isEn ? "Action" : "Thao tác"}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.reason}</strong>
                        <small>#{item.id}</small>
                      </td>
                      <td>
                        <strong>{targetLabel(item.targetType)}</strong>
                        <small>ID: {item.targetId}</small>
                      </td>
                      <td>{item.reporterId}</td>
                      <td>{formatDate(item.createdAt)}</td>
                      <td>
                        <span className={`badge ${item.status === "resolved" ? "badge-green" : item.status === "reviewing" ? "badge-blue" : "badge-red"}`}>
                          {statusLabel(item.status)}
                        </span>
                      </td>
                      <td>
                        <div className="report-row-actions">
                          {item.status === "open" && (
                            <button type="button" className="report-action-btn" title={isEn ? "Start review" : "Bắt đầu xử lý"} aria-label={isEn ? "Start review" : "Bắt đầu xử lý"} disabled={busy === item.id} onClick={() => void updateStatus(item, "reviewing")}>
                              <Eye size={16} aria-hidden="true" />
                            </button>
                          )}
                          {item.status !== "resolved" && (
                            <button type="button" className="report-action-btn is-success" title={isEn ? "Mark resolved" : "Đánh dấu đã xử lý"} aria-label={isEn ? "Mark resolved" : "Đánh dấu đã xử lý"} disabled={busy === item.id} onClick={() => void updateStatus(item, "resolved")}>
                              <Check size={16} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          {hasMore && (
            <div className="admin-load-more-row">
              <button type="button" className="btn btn-outline" disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? (isEn ? "Loading more..." : "Đang tải thêm...") : isEn ? "Load older reports" : "Tải thêm báo cáo"}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
