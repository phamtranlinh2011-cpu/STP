"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collection, deleteField, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, updateDoc, where, writeBatch } from "firebase/firestore";
import { BadgeCheck, ExternalLink, RefreshCw, Search, ShieldAlert, Users, X } from "lucide-react";
import { auth, db } from "@/lib/firebase/client";
import {
  VERIFICATION_STATUS,
  isFallbackStudentId,
  isOfficialStudentVerifiedStatus,
} from "@/lib/firebase/onboarding-helpers.mjs";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";
import { normalizeSearchText } from "@/lib/search-index.mjs";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { useApp } from "@/components/providers/app-provider";

function toIso(val: unknown): string | null {
  if (val && typeof val === "object" && "toDate" in val && typeof (val as { toDate?: unknown }).toDate === "function") {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return typeof val === "string" ? val : null;
}

type Member = {
  uid: string;
  email: string;
  fullName: string;
  username: string;
  memberId: string;
  status: string;
  studentIdMasked: string;
  verificationStatus: string;
  studentVerified: boolean;
  hasSelfDeclaredStudentId: boolean;
  createdAt: string | null;
};
type StatusFilter = "all" | "active" | "suspended";

export default function AdminUsersPage() {
  const { user, authLoading, accountReady, locale, userRole } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const [rows, setRows] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const lookedUpIdsRef = useRef<Set<string>>(new Set());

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
          snap = await getDocs(query(collection(database, "users"), orderBy("createdAt", "desc"), limit(200)));
        } catch {
          snap = await getDocs(query(collection(database, "users"), limit(200)));
        }
        const members = await Promise.all(
          snap.docs.map(async (item) => {
            const data = item.data();
            let email = "";
            let verificationStatus = "pending";
            let rawStudentId = "";
            try {
              const privateSnap = await getDoc(doc(database, "privateUsers", item.id));
              if (privateSnap.exists()) {
                email = String(privateSnap.data()?.email || "");
                verificationStatus = String(privateSnap.data()?.verificationStatus || "pending");
                rawStudentId = String(privateSnap.data()?.studentId || "").trim();
              }
            } catch { /* email optional if privateUsers doc missing */ }
            return {
              uid: item.id,
              email,
              fullName: String(data.fullName || ""),
              username: String(data.username || ""),
              memberId: String(data.memberId || ""),
              status: String(data.status || "active"),
              studentIdMasked: String(data.studentIdMasked || ""),
              verificationStatus,
              studentVerified: data.studentVerified === true || isOfficialStudentVerifiedStatus(verificationStatus),
              hasSelfDeclaredStudentId: rawStudentId.length >= 5 && !isFallbackStudentId(rawStudentId),
              createdAt: toIso(data.createdAt),
            } satisfies Member;
          }),
        );
        lookedUpIdsRef.current.clear();
        setRows(members);
        return;
      }
      if (!response) throw new Error(isEnRef.current ? "Unable to load users." : "Không thể tải thành viên.");
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Request failed");
      lookedUpIdsRef.current.clear();
      setRows(Array.isArray(data.users) ? data.users : []);
    } catch (err) { setError(err instanceof Error ? err.message : (isEnRef.current ? "Unable to load users." : "Không thể tải thành viên.")); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if (authLoading || !accountReady) return;
    if (userRole === "super_admin") Promise.resolve().then(() => { void load(); });
    else Promise.resolve().then(() => setLoading(false));
  }, [authLoading, accountReady, userRole, load]);

  useEffect(() => {
    if (userRole !== "super_admin" || !db || loading) return;
    const rawDigits = searchQuery.trim().replace(/^#/, "");
    if (!/^\d{1,6}$/.test(rawDigits)) return;
    const paddedId = rawDigits.padStart(6, "0");
    if (paddedId === "000000" || rows.some(row => row.memberId === paddedId) || lookedUpIdsRef.current.has(paddedId)) {
      return;
    }
    lookedUpIdsRef.current.add(paddedId);
    let active = true;
    const database = db;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const snap = await getDocs(query(collection(database, "users"), where("memberId", "==", paddedId), limit(5)));
          if (!active || snap.empty) return;
          const extras = await Promise.all(
            snap.docs.map(async (item) => {
              const data = item.data();
              let email = "";
              let verificationStatus = "pending";
              let rawStudentId = "";
              try {
                const privateSnap = await getDoc(doc(database, "privateUsers", item.id));
                if (privateSnap.exists()) {
                  email = String(privateSnap.data()?.email || "");
                  verificationStatus = String(privateSnap.data()?.verificationStatus || "pending");
                  rawStudentId = String(privateSnap.data()?.studentId || "").trim();
                }
              } catch { /* email optional */ }
              return {
                uid: item.id,
                email,
                fullName: String(data.fullName || ""),
                username: String(data.username || ""),
                memberId: String(data.memberId || ""),
                status: String(data.status || "active"),
                studentIdMasked: String(data.studentIdMasked || ""),
                verificationStatus,
                studentVerified: data.studentVerified === true || isOfficialStudentVerifiedStatus(verificationStatus),
                hasSelfDeclaredStudentId: rawStudentId.length >= 5 && !isFallbackStudentId(rawStudentId),
                createdAt: toIso(data.createdAt),
              } satisfies Member;
            }),
          );
          if (!active) return;
          setRows((current) => {
            const seen = new Set(current.map(entry => entry.uid));
            const additions = extras.filter(entry => !seen.has(entry.uid));
            return additions.length > 0 ? [...additions, ...current] : current;
          });
        } catch {
          // Non-fatal if exact ID query cannot run.
        }
      })();
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery, userRole, loading, rows]);

  const filteredRows = useMemo(() => {
    const trimmed = searchQuery.trim();
    const lowerQuery = trimmed.toLocaleLowerCase("vi-VN");
    const normalizedQuery = normalizeSearchText(trimmed);
    const idDigits = trimmed.replace(/^#/, "");
    const isNumericIdQuery = /^\d{1,6}$/.test(idDigits);
    const paddedIdQuery = isNumericIdQuery ? idDigits.padStart(6, "0") : "";

    return rows.filter((member) => {
      if (statusFilter !== "all" && member.status !== statusFilter) return false;
      if (!trimmed) return true;

      if (isNumericIdQuery) {
        if (member.memberId === paddedIdQuery || member.memberId.includes(idDigits)) {
          return true;
        }
      }

      const rawHaystack = `${member.memberId} #${member.memberId} ${member.fullName} ${member.username} ${member.email} ${member.uid}`.toLocaleLowerCase("vi-VN");
      if (rawHaystack.includes(lowerQuery)) return true;

      if (normalizedQuery) {
        const normalizedName = normalizeSearchText(`${member.fullName} ${member.username}`);
        if (normalizedName.includes(normalizedQuery)) return true;
      }

      return false;
    });
  }, [rows, searchQuery, statusFilter]);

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

  async function setStudentVerification(member: Member, verified: boolean) {
    if (!auth?.currentUser) return;
    setBusy(member.uid); setError("");
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      if (useServerApi) {
        const token = await auth.currentUser.getIdToken();
        response = await fetch("/api/admin/users/verify-student", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ uid: member.uid, verified }),
        });
      }
      if ((!response || response.status === 503) && db && user) {
        const nextStatus = verified
          ? VERIFICATION_STATUS.STUDENT_VERIFIED
          : member.hasSelfDeclaredStudentId
            ? VERIFICATION_STATUS.PENDING_REVIEW
            : VERIFICATION_STATUS.EMAIL_VERIFIED;
        const batch = writeBatch(db);
        batch.update(doc(db, "privateUsers", member.uid), {
          verificationStatus: nextStatus,
          ...(verified
            ? { studentVerifiedAt: serverTimestamp(), studentVerifiedBy: user.uid }
            : { studentVerifiedAt: deleteField(), studentVerifiedBy: deleteField() }),
        });
        batch.update(doc(db, "users", member.uid), {
          studentVerified: verified,
          updatedAt: serverTimestamp(),
        });
        if (/^\d{6}$/.test(member.memberId) && member.memberId !== "000000") {
          batch.update(doc(db, "publicProfiles", member.memberId), {
            studentVerified: verified,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        setRows((current) => current.map((row) => row.uid === member.uid ? { ...row, studentVerified: verified, verificationStatus: nextStatus } : row));
        return;
      }
      if (!response) throw new Error(isEn ? "Unable to update student verification." : "Không thể cập nhật xác minh sinh viên.");
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Request failed");
      setRows((current) => current.map((row) => row.uid === member.uid ? {
        ...row,
        studentVerified: data.studentVerified === true,
        verificationStatus: typeof data.verificationStatus === "string" ? data.verificationStatus : row.verificationStatus,
      } : row));
    } catch (err) {
      setError(err instanceof Error ? err.message : (isEn ? "Unable to update student verification." : "Không thể cập nhật xác minh sinh viên."));
    } finally {
      setBusy(null);
    }
  }

  function verificationLabel(member: Member) {
    if (member.studentVerified || isOfficialStudentVerifiedStatus(member.verificationStatus)) {
      return { text: isEn ? "Verified student" : "Đã xác minh sinh viên", tone: "badge-green" };
    }
    if (member.verificationStatus === VERIFICATION_STATUS.PENDING_REVIEW) {
      return { text: isEn ? "Pending ID review" : "Chờ duyệt MSSV", tone: "badge-amber" };
    }
    if (member.verificationStatus === VERIFICATION_STATUS.EMAIL_VERIFIED) {
      return { text: isEn ? "Email verified only" : "Đã xác minh email", tone: "" };
    }
    return { text: isEn ? "Pending" : "Chờ xác minh", tone: "badge-red" };
  }

  if (authLoading || !accountReady) return <LoadingSkeleton rows={4} label={isEn ? "Checking permissions" : "Đang kiểm tra quyền"}/>;
  if (userRole !== "super_admin") return <section className="card card-pad"><EmptyState icon={ShieldAlert} title={isEn ? "Super admin only" : "Chỉ Super Admin"} description={isEn ? "Only a super administrator can manage member accounts." : "Chỉ Super Admin mới được xem và quản lý trạng thái thành viên."}/></section>;

  return <>
    <PageHeading
      eyebrow="ADMIN ACCESS"
      title={isEn ? "Member management" : "Quản lý thành viên"}
      description={isEn ? "Search by member ID or name, suspend or reactivate accounts, and review official student verification." : "Tìm kiếm thành viên theo mã ID hoặc tên, quản lý trạng thái tài khoản và duyệt xác minh sinh viên."}
      action={<button className="btn btn-outline" onClick={() => void load()}><RefreshCw size={14}/>{isEn ? "Refresh" : "Tải lại"}</button>}
    />
    {!loading && rows.length > 0 && (
      <div className="toolbar search-sort-row" style={{ marginBottom: 16 }} role="search">
        <div className="search-wrap">
          <Search size={16} aria-hidden="true"/>
          <input
            className="search-input"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder={isEn ? "Search by member ID (e.g. 000001), name, username, or email..." : "Tìm theo mã ID (vd: 000001), tên, username hoặc email..."}
            aria-label={isEn ? "Search members by ID or name" : "Tìm kiếm thành viên theo ID hoặc tên"}
          />
        </div>
        <select
          className="search-input"
          style={{ width: "auto", minWidth: 165 }}
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
          aria-label={isEn ? "Filter by account status" : "Lọc theo trạng thái tài khoản"}
        >
          <option value="all">{isEn ? "All statuses" : "Tất cả trạng thái"}</option>
          <option value="active">{isEn ? "Active" : "Đang hoạt động"}</option>
          <option value="suspended">{isEn ? "Suspended" : "Đã tạm khóa"}</option>
        </select>
        {(searchQuery || statusFilter !== "all") && (
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => { setSearchQuery(""); setStatusFilter("all"); }}
          >
            <X size={14} aria-hidden="true"/>{isEn ? "Clear" : "Xóa lọc"}
          </button>
        )}
      </div>
    )}
    {!loading && rows.length > 0 && (
      <p className="muted" style={{ margin: "0 0 12px", fontSize: 12 }}>
        {isEn
          ? `Showing ${filteredRows.length} of ${rows.length} loaded members`
          : `Đang hiển thị ${filteredRows.length} / ${rows.length} thành viên`}
      </p>
    )}
    {error && !loading && rows.length > 0 && <div className="alert" role="status">{error}</div>}
    {loading ? (
      <LoadingSkeleton rows={5} label={isEn ? "Loading members" : "Đang tải thành viên"}/>
    ) : error ? (
      <ErrorState title={isEn ? "Members could not be loaded" : "Không thể tải thành viên"} description={error} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"}/>
    ) : rows.length === 0 ? (
      <section className="card"><EmptyState icon={Users} title={isEn ? "No members found" : "Không có thành viên"} description={isEn ? "Verified member profiles will appear here." : "Thành viên đã đăng ký sẽ xuất hiện tại đây."}/></section>
    ) : filteredRows.length === 0 ? (
      <section className="card card-pad">
        <EmptyState
          icon={Search}
          title={isEn ? "No matching members" : "Không tìm thấy thành viên phù hợp"}
          description={isEn ? "Try searching with another member ID, name, username, or email." : "Hãy thử lại với mã thành viên, họ tên, username hoặc email khác."}
        />
        <div className="profile-center-action">
          <button type="button" className="btn btn-outline" onClick={() => { setSearchQuery(""); setStatusFilter("all"); }}>
            {isEn ? "Reset search" : "Hiển thị tất cả thành viên"}
          </button>
        </div>
      </section>
    ) : (
      <div className="grid">
        {filteredRows.map((member) => {
          const verification = verificationLabel(member);
          return (
            <article className="card item-card" key={member.uid}>
              <div className="item-meta">
                <span className={`badge ${member.status === "active" ? "badge-green" : "badge-red"}`}>{member.status}</span>
                <span className={`badge ${verification.tone}`}>{verification.text}</span>
                <span>#{member.memberId || "—"}</span>
              </div>
              <h3>{member.fullName || member.email}</h3>
              <p className="muted">
                @{member.username || "—"} · {member.email || member.uid}
                {member.studentIdMasked ? ` · MSSV ${member.studentIdMasked}` : ""}
              </p>
              <div className="toolbar" style={{ marginTop: 12 }}>
                {member.status === "active" ? (
                  <button className="btn btn-danger" disabled={busy === member.uid} onClick={() => void setStatus(member, "suspended")}>
                    {isEn ? "Suspend" : "Tạm khóa"}
                  </button>
                ) : (
                  <button className="btn btn-primary" disabled={busy === member.uid} onClick={() => void setStatus(member, "active")}>
                    {isEn ? "Reactivate" : "Mở khóa"}
                  </button>
                )}
                {member.studentVerified ? (
                  <button
                    className="btn btn-outline"
                    disabled={busy === member.uid}
                    onClick={() => void setStudentVerification(member, false)}
                  >
                    <BadgeCheck size={14} aria-hidden="true"/>
                    {isEn ? "Revoke student badge" : "Hủy xác minh SV"}
                  </button>
                ) : (
                  <button
                    className="btn btn-outline"
                    disabled={busy === member.uid || !member.hasSelfDeclaredStudentId}
                    title={!member.hasSelfDeclaredStudentId
                      ? (isEn ? "Account uses a temporary fallback ID without a declared student ID." : "Tài khoản đang dùng mã tạm thời, chưa khai báo mã sinh viên.")
                      : undefined}
                    onClick={() => void setStudentVerification(member, true)}
                  >
                    <BadgeCheck size={14} aria-hidden="true"/>
                    {isEn ? "Verify student" : "Xác minh SV"}
                  </button>
                )}
                {member.memberId && (
                  <Link className="btn btn-outline" href={`/profile/${member.memberId}`}>
                    <ExternalLink size={14} aria-hidden="true"/>{isEn ? "Profile" : "Xem hồ sơ"}
                  </Link>
                )}
              </div>
            </article>
          );
        })}
      </div>
    )}
  </>;
}

