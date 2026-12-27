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
  updateDoc,
} from "firebase/firestore";
import { CheckCircle2, Eye, RefreshCw, ShieldAlert, Trash2, XCircle } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { formatDate } from "@/lib/utils";
import { logAdminAction } from "@/lib/audit-client";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";

type DeletionRequestRow = {
  uid: string;
  email: string | null;
  status: string;
  requestCount: number;
  createdAt?: unknown;
  reviewedAt?: unknown;
  reviewerUid?: string | null;
};

type ReviewAction = "reviewing" | "rejected" | "approved";

function toTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === "object") {
    if ("toMillis" in value && typeof (value as { toMillis?: unknown }).toMillis === "function") {
      const ms = (value as { toMillis: () => number }).toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if ("seconds" in value && typeof (value as { seconds?: unknown }).seconds === "number") {
      return (value as { seconds: number }).seconds * 1000;
    }
  }
  return 0;
}

export default function AdminDeletionRequestsPage() {
  const { user, authLoading, accountReady, userRole, locale } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => {
    isEnRef.current = isEn;
  }, [isEn]);

  const isAdmin = userRole === "admin" || userRole === "super_admin";
  const isSuperAdmin = userRole === "super_admin";

  const [rows, setRows] = useState<DeletionRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "reviewing" | "approved" | "rejected">("all");
  const [confirmTarget, setConfirmTarget] = useState<{ row: DeletionRequestRow; nextStatus: ReviewAction } | null>(null);

  const load = useCallback(async () => {
    await Promise.resolve();
    if (!isAdmin || !user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError("");
    try {
      const canUseApi = await isFirebaseAdminAvailable();
      if (canUseApi) {
        const token = await user.getIdToken();
        const res = await fetch("/api/admin/deletion-requests", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (res.ok) {
          const data = (await res.json()) as { requests?: DeletionRequestRow[] };
          setRows(Array.isArray(data.requests) ? data.requests : []);
          return;
        }
        if (res.status !== 503) {
          const body = (await res.json().catch(() => null)) as { message?: string } | null;
          setLoadError(
            body?.message ||
              (isEnRef.current
                ? "Unable to load account deletion requests."
                : "Không thể tải danh sách yêu cầu xóa tài khoản."),
          );
          return;
        }
      }

      if (!db) {
        setLoadError(isEnRef.current ? "Database is unavailable." : "Cơ sở dữ liệu chưa sẵn sàng.");
        return;
      }

      let snap;
      try {
        snap = await getDocs(
          query(collection(db, "accountDeletionRequests"), orderBy("createdAt", "desc"), limit(100)),
        );
      } catch {
        snap = await getDocs(query(collection(db, "accountDeletionRequests"), limit(100)));
      }
      const nextRows = snap.docs
        .map((item) => {
          const data = item.data();
          return {
            uid: item.id,
            email: typeof data.email === "string" ? data.email : null,
            status: typeof data.status === "string" ? data.status : "pending",
            requestCount: Number.isFinite(Number(data.requestCount))
              ? Math.max(1, Math.floor(Number(data.requestCount)))
              : 1,
            createdAt: data.createdAt,
            reviewedAt: data.reviewedAt,
            reviewerUid: typeof data.reviewerUid === "string" ? data.reviewerUid : null,
          } satisfies DeletionRequestRow;
        })
        .sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
      setRows(nextRows);
    } catch {
      setLoadError(
        isEnRef.current
          ? "Unable to load account deletion requests."
          : "Không thể tải danh sách yêu cầu xóa tài khoản.",
      );
    } finally {
      setLoading(false);
    }
  }, [isAdmin, user]);

  useEffect(() => {
    if (authLoading || !accountReady) return;
    if (isAdmin && user) {
      Promise.resolve().then(() => {
        void load();
      });
    } else {
      Promise.resolve().then(() => setLoading(false));
    }
  }, [authLoading, accountReady, isAdmin, user, load]);

  async function applyStatus(row: DeletionRequestRow, nextStatus: ReviewAction) {
    if (!user || busyUid) return;
    if (nextStatus === "approved" && !isSuperAdmin) return;
    setFeedback(null);
    setBusyUid(row.uid);
    try {
      const canUseApi = await isFirebaseAdminAvailable();
      let updatedViaApi = false;
      if (canUseApi) {
        const token = await user.getIdToken();
        const res = await fetch("/api/admin/deletion-requests", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ uid: row.uid, status: nextStatus }),
          cache: "no-store",
        });
        if (res.ok) {
          updatedViaApi = true;
        } else if (res.status !== 503) {
          const body = (await res.json().catch(() => null)) as { message?: string } | null;
          setFeedback({
            kind: "error",
            text:
              body?.message ||
              (isEn ? "Unable to update request status." : "Không thể cập nhật trạng thái yêu cầu."),
          });
          return;
        }
      }

      if (!updatedViaApi) {
        if (!db) {
          setFeedback({ kind: "error", text: isEn ? "Database is unavailable." : "Cơ sở dữ liệu chưa sẵn sàng." });
          return;
        }
        await updateDoc(doc(db, "accountDeletionRequests", row.uid), {
          status: nextStatus,
          reviewedAt: serverTimestamp(),
          reviewerUid: user.uid,
        });
        void logAdminAction(
          "account_deletion.review",
          "accountDeletionRequest",
          row.uid,
          `Updated account deletion request status to ${nextStatus}.`,
        );
      }

      setRows((current) =>
        current.map((item) =>
          item.uid === row.uid
            ? { ...item, status: nextStatus, reviewedAt: new Date().toISOString(), reviewerUid: user.uid }
            : item,
        ),
      );
      setFeedback({
        kind: "success",
        text: isEn
          ? `Updated request status to "${nextStatus}".`
          : `Đã cập nhật trạng thái yêu cầu thành "${statusLabel(nextStatus)}".`,
      });
    } catch {
      setFeedback({
        kind: "error",
        text: isEn ? "Unable to update request status." : "Không thể cập nhật trạng thái yêu cầu.",
      });
    } finally {
      setBusyUid(null);
      setConfirmTarget(null);
    }
  }

  function statusLabel(status: string): string {
    switch (status) {
      case "pending":
        return isEn ? "Pending" : "Chờ duyệt";
      case "reviewing":
        return isEn ? "Reviewing" : "Đang xem xét";
      case "approved":
        return isEn ? "Approved" : "Đã duyệt xóa";
      case "rejected":
        return isEn ? "Rejected" : "Đã từ chối";
      case "processing":
        return isEn ? "Processing" : "Đang xử lý";
      case "failed":
        return isEn ? "Failed" : "Lỗi xử lý";
      default:
        return status;
    }
  }

  function statusBadgeClass(status: string): string {
    if (status === "approved") return "badge badge-green";
    if (status === "rejected" || status === "failed") return "badge badge-red";
    if (status === "reviewing" || status === "processing") return "badge badge-amber";
    return "badge";
  }

  const filteredRows = rows.filter((row) => statusFilter === "all" || row.status === statusFilter);

  if (authLoading || !accountReady) {
    return (
      <div className="page">
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="page">
        <PageHeading
          eyebrow="ADMIN"
          title={isEn ? "Account deletion requests" : "Yêu cầu xóa tài khoản"}
          description={isEn ? "Administrator access required." : "Chỉ quản trị viên mới có thể truy cập trang này."}
        />
        <EmptyState
          icon={ShieldAlert}
          title={isEn ? "Access restricted" : "Không có quyền truy cập"}
          description={isEn ? "Please sign in with an administrator account." : "Vui lòng đăng nhập bằng tài khoản quản trị viên."}
        />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeading
        eyebrow="ADMIN REVIEW"
        title={isEn ? "Account deletion requests" : "Yêu cầu xóa tài khoản"}
        description={
          isEn
            ? "Review, reject, or approve member account deletion requests."
            : "Xem xét, từ chối hoặc duyệt các yêu cầu xóa tài khoản từ thành viên."
        }
        action={
          <button type="button" className="btn btn-outline" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={15} />
            {isEn ? "Refresh" : "Tải lại"}
          </button>
        }
      />

      <div className="toolbar" style={{ marginBottom: 16, flexWrap: "wrap" }}>
        {(["all", "pending", "reviewing", "approved", "rejected"] as const).map((filterKey) => (
          <button
            key={filterKey}
            type="button"
            className={`btn ${statusFilter === filterKey ? "btn-primary" : "btn-outline"}`}
            onClick={() => setStatusFilter(filterKey)}
          >
            {filterKey === "all" ? (isEn ? "All" : "Tất cả") : statusLabel(filterKey)}
          </button>
        ))}
      </div>

      {feedback && (
        <div className={`alert ${feedback.kind === "success" ? "success" : ""}`} role="status" style={{ marginBottom: 16 }}>
          {feedback.text}
        </div>
      )}

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : loadError ? (
        <ErrorState
          title={isEn ? "Unable to load requests" : "Không thể tải danh sách"}
          description={loadError}
          retry={() => void load()}
          retryLabel={isEn ? "Try again" : "Thử lại"}
        />
      ) : filteredRows.length === 0 ? (
        <EmptyState
          icon={Trash2}
          title={isEn ? "No deletion requests" : "Chưa có yêu cầu xóa tài khoản"}
          description={
            isEn
              ? "There are no requests matching the selected filter."
              : "Không có yêu cầu nào khớp với bộ lọc hiện tại."
          }
        />
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          {filteredRows.map((row) => {
            const locked = row.status === "approved" || row.status === "processing";
            const busy = busyUid === row.uid;
            return (
              <article key={row.uid} className="card card-pad">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                  <div style={{ minWidth: 220, flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
                      <strong>{row.email || (isEn ? "(No email)" : "(Không có email)")}</strong>
                      <span className={statusBadgeClass(row.status)}>{statusLabel(row.status)}</span>
                    </div>
                    <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                      UID: <code>{row.uid}</code>
                      {" · "}
                      {isEn ? `Submissions: ${row.requestCount}` : `Số lần gửi: ${row.requestCount}`}
                    </p>
                    <p className="muted" style={{ fontSize: 12, marginTop: 4, marginBottom: 0 }}>
                      {isEn ? "Submitted:" : "Ngày gửi:"} {formatDate(row.createdAt, locale)}
                      {row.reviewedAt ? ` · ${isEn ? "Reviewed:" : "Cập nhật:"} ${formatDate(row.reviewedAt, locale)}` : ""}
                    </p>
                  </div>

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={busy || locked || row.status === "reviewing"}
                      onClick={() => void applyStatus(row, "reviewing")}
                    >
                      <Eye size={14} />
                      {isEn ? "Reviewing" : "Đang xem xét"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={busy || locked || row.status === "rejected"}
                      onClick={() => setConfirmTarget({ row, nextStatus: "rejected" })}
                    >
                      <XCircle size={14} />
                      {isEn ? "Reject" : "Từ chối"}
                    </button>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={busy || locked}
                        onClick={() => setConfirmTarget({ row, nextStatus: "approved" })}
                      >
                        <CheckCircle2 size={14} />
                        {isEn ? "Approve deletion" : "Duyệt xóa"}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.nextStatus === "approved"
            ? (isEn ? "Approve account deletion?" : "Duyệt xóa tài khoản?")
            : (isEn ? "Reject account deletion request?" : "Từ chối yêu cầu xóa tài khoản?")
        }
        description={
          confirmTarget?.nextStatus === "approved"
            ? (isEn
                ? `Approve deletion for ${confirmTarget?.row.email || confirmTarget?.row.uid}? Processing scripts will act on approved requests.`
                : `Xác nhận duyệt yêu cầu xóa cho ${confirmTarget?.row.email || confirmTarget?.row.uid}? Trạng thái sẽ chuyển sang đã duyệt xóa.`)
            : (isEn
                ? `Reject deletion request for ${confirmTarget?.row.email || confirmTarget?.row.uid}? The user may submit a new request later.`
                : `Từ chối yêu cầu xóa cho ${confirmTarget?.row.email || confirmTarget?.row.uid}? Người dùng có thể gửi lại sau nếu cần.`)
        }
        confirmLabel={
          confirmTarget?.nextStatus === "approved"
            ? (isEn ? "Approve deletion" : "Duyệt xóa")
            : (isEn ? "Reject" : "Từ chối")
        }
        cancelLabel={isEn ? "Cancel" : "Hủy"}
        tone={confirmTarget?.nextStatus === "approved" ? "danger" : "primary"}
        busy={Boolean(confirmTarget && busyUid === confirmTarget.row.uid)}
        onClose={() => setConfirmTarget(null)}
        onConfirm={() => {
          if (confirmTarget) {
            void applyStatus(confirmTarget.row, confirmTarget.nextStatus);
          }
        }}
      />
    </div>
  );
}
