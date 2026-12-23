"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collection, getDocs, limit, orderBy, query, startAfter, Timestamp, where, writeBatch, type DocumentData, type QueryDocumentSnapshot } from "firebase/firestore";
import { ClipboardList, RefreshCw, Search, ShieldAlert, X } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { AUDIT_LOG_RETENTION_DAYS, isOlderThanRetentionDays } from "@/lib/donate/transparency-core.mjs";
import { isPermissionDeniedError } from "@/lib/firebase/onboarding-helpers.mjs";
import { formatDateTime } from "@/lib/utils";

type AuditRow = {
  id: string;
  actorUid: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt?: unknown;
};
type AuditScopeFilter = "all" | "account" | "content" | "report" | "donate";
const AUDIT_PAGE_SIZE = 50;

function auditTimeMs(val: unknown): number {
  if (val && typeof val === "object" && "toMillis" in val && typeof (val as { toMillis?: unknown }).toMillis === "function") {
    try { return (val as { toMillis: () => number }).toMillis(); } catch { return 0; }
  }
  if (val && typeof val === "object" && "toDate" in val && typeof (val as { toDate?: unknown }).toDate === "function") {
    try { return (val as { toDate: () => Date }).toDate().getTime(); } catch { return 0; }
  }
  if (typeof val === "string") {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export default function AdminAuditPage() {
  const { authLoading, accountReady, userRole, locale } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const isAdmin = userRole === "admin" || userRole === "super_admin";
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [scopeFilter, setScopeFilter] = useState<AuditScopeFilter>("all");
  const lastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const orderedSupportedRef = useRef(true);

  const load = useCallback(async () => {
    await Promise.resolve();
    if (!db || !isAdmin) { setLoading(false); return; }
    setLoading(true);
    setError("");
    lastDocRef.current = null;
    setHasMore(false);
    try {
      let snap;
      try {
        snap = await getDocs(query(collection(db, "auditLogs"), orderBy("createdAt", "desc"), limit(AUDIT_PAGE_SIZE)));
        orderedSupportedRef.current = true;
        lastDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
      } catch (orderedErr) {
        if (isPermissionDeniedError(orderedErr)) throw orderedErr;
        snap = await getDocs(query(collection(db, "auditLogs"), limit(AUDIT_PAGE_SIZE)));
        orderedSupportedRef.current = false;
      }
      const mapped = snap.docs
        .map((item) => ({ id: item.id, ...item.data() } as AuditRow))
        .filter((item) => !isOlderThanRetentionDays(item.createdAt, AUDIT_LOG_RETENTION_DAYS))
        .sort((a, b) => auditTimeMs(b.createdAt) - auditTimeMs(a.createdAt));
      if (orderedSupportedRef.current) {
        setHasMore(snap.docs.length === AUDIT_PAGE_SIZE && mapped.length > 0);
      }
      setRows(mapped);
      void (async () => {
        if (!db) return;
        try {
          const cutoff = Timestamp.fromMillis(
            Date.now() - AUDIT_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000,
          );
          for (let batchIndex = 0; batchIndex < 5; batchIndex += 1) {
            const expiredSnap = await getDocs(
              query(collection(db, "auditLogs"), where("createdAt", "<", cutoff), limit(25)),
            );
            if (expiredSnap.empty) break;
            const batch = writeBatch(db);
            for (const docSnap of expiredSnap.docs) {
              batch.delete(docSnap.ref);
            }
            await batch.commit();
            if (expiredSnap.size < 25) break;
          }
        } catch {
          // Non-fatal; Firestore rules still reject deleting logs <= 90 days old.
        }
      })();
    } catch (caught) {
      if (isPermissionDeniedError(caught)) {
        setError(
          isEnRef.current
            ? "Permission denied reading auditLogs. Ensure this admin account is registered in Firestore admins/{uid} or uses a bootstrapped super-admin email."
            : "Không đủ quyền đọc nhật ký hoạt động (auditLogs). Hãy bảo đảm tài khoản quản trị có bản ghi hợp lệ trong collection admins/{uid}.",
        );
      } else {
        setError(isEnRef.current ? "Unable to load the audit log." : "Không thể tải nhật ký hoạt động.");
      }
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  const loadMore = useCallback(async () => {
    if (!db || !isAdmin || !lastDocRef.current || !orderedSupportedRef.current || loadingMore) return;
    setLoadingMore(true);
    try {
      const snap = await getDocs(
        query(collection(db, "auditLogs"), orderBy("createdAt", "desc"), startAfter(lastDocRef.current), limit(AUDIT_PAGE_SIZE)),
      );
      lastDocRef.current = snap.docs[snap.docs.length - 1] ?? lastDocRef.current;
      const nextRows = snap.docs
        .map((item) => ({ id: item.id, ...item.data() } as AuditRow))
        .filter((item) => !isOlderThanRetentionDays(item.createdAt, AUDIT_LOG_RETENTION_DAYS));
      setHasMore(snap.docs.length === AUDIT_PAGE_SIZE && nextRows.length > 0);
      if (nextRows.length > 0) {
        setRows((current) => {
          const seen = new Set(current.map((entry) => entry.id));
          const appended = nextRows.filter((entry) => !seen.has(entry.id));
          return appended.length > 0 ? [...current, ...appended] : current;
        });
      }
    } catch {
      setError(isEnRef.current ? "Unable to load more audit events." : "Không thể tải thêm nhật ký.");
    } finally {
      setLoadingMore(false);
    }
  }, [isAdmin, loadingMore]);

  useEffect(() => {
    if (authLoading || !accountReady) return;
    if (isAdmin) Promise.resolve().then(() => { void load(); });
    else Promise.resolve().then(() => setLoading(false));
  }, [authLoading, accountReady, isAdmin, load]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase("vi-VN");
    return rows.filter((row) => {
      if (scopeFilter === "account" && !/^(account|upgrade_request)\./.test(row.action || "")) return false;
      if (scopeFilter === "content" && !/^(news|opportunity|opportunities|tool|tools|material|materials|notification|forum(?:_post|_comment)?)\./.test(row.action || "")) return false;
      if (scopeFilter === "report" && !/^report\./.test(row.action || "")) return false;
      if (scopeFilter === "donate" && !/^donate\./.test(row.action || "")) return false;
      if (!q) return true;
      const haystack = `${row.action} ${row.actorRole} ${row.actorUid} ${row.entityType} ${row.entityId} ${row.summary}`.toLocaleLowerCase("vi-VN");
      return haystack.includes(q);
    });
  }, [rows, searchQuery, scopeFilter]);

  if (authLoading || !accountReady) return <LoadingSkeleton rows={4} label={isEn ? "Checking permissions" : "Đang kiểm tra quyền"} />;
  if (!isAdmin) return <section className="card card-pad"><EmptyState icon={ShieldAlert} title={isEn ? "Administrator only" : "Chỉ dành cho quản trị viên"} description={isEn ? "This area is restricted to verified STP administrators." : "Khu vực này chỉ dành cho quản trị viên STP đã xác minh."} /></section>;

  return (
    <>
      <PageHeading
        eyebrow="ADMIN SECURITY"
        title={isEn ? "Audit log" : "Nhật ký hoạt động"}
        description={
          isEn
            ? `Record of administrative actions across accounts, moderation, and content. Logs older than ${AUDIT_LOG_RETENTION_DAYS} days are automatically deleted.`
            : `Lịch sử thao tác quản trị đối với tài khoản, kiểm duyệt và nội dung. Nhật ký quá ${AUDIT_LOG_RETENTION_DAYS} ngày sẽ tự động xóa.`
        }
        action={
          <button className="btn btn-outline" onClick={() => void load()}>
            <RefreshCw size={14} aria-hidden="true" />
            {isEn ? "Refresh" : "Tải lại"}
          </button>
        }
      />
      {!loading && rows.length > 0 && (
        <div className="toolbar search-sort-row" style={{ marginBottom: 16 }} role="search">
          <div className="search-wrap">
            <Search size={16} aria-hidden="true" />
            <input
              className="search-input"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={isEn ? "Filter by action, UID, entity ID, or summary..." : "Lọc theo hành động, UID, đối tượng hoặc mô tả..."}
              aria-label={isEn ? "Filter audit events" : "Lọc nhật ký hoạt động"}
            />
          </div>
          <select
            className="search-input"
            style={{ width: "auto", minWidth: 165 }}
            value={scopeFilter}
            onChange={(event) => setScopeFilter(event.target.value as AuditScopeFilter)}
            aria-label={isEn ? "Filter by action group" : "Lọc theo nhóm thao tác"}
          >
            <option value="all">{isEn ? "All actions" : "Tất cả thao tác"}</option>
            <option value="account">{isEn ? "Accounts & roles" : "Tài khoản & quyền"}</option>
            <option value="content">{isEn ? "Content & notices" : "Nội dung & thông báo"}</option>
            <option value="report">{isEn ? "Reports" : "Báo cáo vi phạm"}</option>
            <option value="donate">{isEn ? "Donations" : "Minh bạch quỹ"}</option>
          </select>
          {(searchQuery || scopeFilter !== "all") && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => { setSearchQuery(""); setScopeFilter("all"); }}
            >
              <X size={14} aria-hidden="true" />{isEn ? "Clear" : "Xóa lọc"}
            </button>
          )}
        </div>
      )}
      {loading ? (
        <LoadingSkeleton rows={5} label={isEn ? "Loading audit log" : "Đang tải nhật ký"} />
      ) : error && rows.length === 0 ? (
        <ErrorState title={isEn ? "Audit log could not be loaded" : "Không thể tải nhật ký"} description={error} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"} />
      ) : rows.length === 0 ? (
        <section className="card">
          <EmptyState icon={ClipboardList} title={isEn ? "No audit events" : "Chưa có nhật ký"} description={isEn ? "New admin events will be recorded here." : "Các hoạt động quản trị mới sẽ được ghi lại tại đây."} />
        </section>
      ) : filteredRows.length === 0 ? (
        <section className="card card-pad">
          <EmptyState icon={Search} title={isEn ? "No matching audit events" : "Không có nhật ký phù hợp"} description={isEn ? "Try adjusting your search query or action filter." : "Thử thay đổi từ khóa tìm kiếm hoặc bộ lọc nhóm thao tác."} />
        </section>
      ) : (
        <>
          {error && <div className="alert" role="status">{error}</div>}
          <div className="card">
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{isEn ? "Time" : "Thời gian"}</th>
                    <th>{isEn ? "Action" : "Hành động"}</th>
                    <th>{isEn ? "Actor" : "Người thực hiện"}</th>
                    <th>{isEn ? "Details" : "Chi tiết"}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => (
                    <tr key={row.id}>
                      <td>{formatDateTime(row.createdAt, isEn ? "en-US" : "vi-VN")}</td>
                      <td>
                        <strong>{row.action}</strong>
                        <small>{row.actorRole}</small>
                      </td>
                      <td><code>{row.actorUid}</code></td>
                      <td>
                        {row.summary}
                        <small>
                          {row.entityType}{row.entityId ? `/${row.entityId}` : ""}
                        </small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {hasMore && (
            <div className="admin-load-more-row">
              <button type="button" className="btn btn-outline" disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? (isEn ? "Loading more..." : "Đang tải thêm...") : isEn ? "Load older audit events" : "Tải thêm nhật ký"}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
