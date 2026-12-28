"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collection, deleteDoc, deleteField, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, startAfter, Timestamp, updateDoc, where, writeBatch, type DocumentData, type QueryDocumentSnapshot } from "firebase/firestore";
import { BadgeCheck, Check, Copy, Crown, ExternalLink, List, Pause, Pencil, Play, RefreshCw, Search, ShieldAlert, TicketPlus, Trash2, Users, X, XCircle } from "lucide-react";
import { auth, db } from "@/lib/firebase/client";
import {
  USER_RANK,
  VERIFICATION_STATUS,
  formatMemberId,
  isFallbackStudentId,
  isOfficialStudentVerifiedStatus,
  isPermissionDeniedError,
  normalizeUserRank,
  type UserRank,
} from "@/lib/firebase/onboarding-helpers.mjs";
import { logAdminAction } from "@/lib/audit-client";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";
import { normalizeSearchText } from "@/lib/search-index.mjs";
import {
  REDEEM_CODE_MAX_LENGTH,
  REDEEM_DURATION_OPTIONS,
  REDEEM_EXPIRY_OPTIONS,
  computeGrantedPremiumExpiresAtMs,
  getRedeemDurationOption,
  getRedeemExpiryOption,
  isRedeemCodeExpired,
  isValidRedeemCode,
  normalizeRedeemCodeInput,
  parseRedeemSlots,
  resolveEffectiveUserRank,
  toMillisOrNull,
  type RedeemDurationKey,
  type RedeemExpiryKey,
} from "@/lib/redeem-code.mjs";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { PremiumTick } from "@/components/ui/rank-badge";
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
  role: string;
  status: string;
  rank: UserRank;
  premiumExpiresAtMs: number | null;
  studentIdMasked: string;
  verificationStatus: string;
  studentVerified: boolean;
  hasSelfDeclaredStudentId: boolean;
  createdAt: string | null;
};
type UpgradeRequestRow = {
  uid: string;
  memberId: string;
  fullName: string;
  email: string;
  transferNote: string;
  amountVnd: number;
  status: "pending" | "approved" | "rejected";
  createdAt: string | null;
};
type RedeemCodeRow = {
  id: string;
  code: string;
  durationKey: string;
  durationSeconds: number | null;
  expiryKey: string;
  expiresAtMs: number | null;
  maxSlots: number;
  usedSlots: number;
  active: boolean;
  createdAtMs: number | null;
};
type StatusFilter = "all" | "active" | "suspended";

export default function AdminUsersPage() {
  const { user, authLoading, accountReady, locale, userRole } = useApp();
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const [rows, setRows] = useState<Member[]>([]);
  const [upgradeRequests, setUpgradeRequests] = useState<UpgradeRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [pendingSuspend, setPendingSuspend] = useState<Member | null>(null);
  const [pendingPermanentPremium, setPendingPermanentPremium] = useState<Member | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [redeemCodes, setRedeemCodes] = useState<RedeemCodeRow[]>([]);
  const [redeemModalOpen, setRedeemModalOpen] = useState(false);
  const [codeModalTab, setCodeModalTab] = useState<"create" | "list">("create");
  const [newCode, setNewCode] = useState("");
  const [newDurationKey, setNewDurationKey] = useState<RedeemDurationKey>("1d");
  const [newExpiryKey, setNewExpiryKey] = useState<RedeemExpiryKey>("1w");
  const [newSlots, setNewSlots] = useState("30");
  const [editingCodeId, setEditingCodeId] = useState<string | null>(null);
  const [editDurationKey, setEditDurationKey] = useState<RedeemDurationKey>("1d");
  const [editExpiryMode, setEditExpiryMode] = useState<"keep" | RedeemExpiryKey>("keep");
  const [editSlots, setEditSlots] = useState("30");
  const [editActive, setEditActive] = useState(true);
  const [redeemSaving, setRedeemSaving] = useState(false);
  const [redeemError, setRedeemError] = useState("");
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [pendingDeleteCode, setPendingDeleteCode] = useState<RedeemCodeRow | null>(null);
  const lookedUpIdsRef = useRef<Set<string>>(new Set());
  const syncedCounterKeyRef = useRef<string | null>(null);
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
      if (db) {
        try {
          const reqSnap = await getDocs(query(collection(db, "upgradeRequests"), limit(100)));
          const reqRows = reqSnap.docs
            .map((item) => {
              const data = item.data();
              const rawStatus = String(data.status || "pending");
              const status: UpgradeRequestRow["status"] =
                rawStatus === "approved" || rawStatus === "rejected" ? rawStatus : "pending";
              return {
                uid: item.id,
                memberId: String(data.memberId || ""),
                fullName: String(data.fullName || ""),
                email: String(data.email || ""),
                transferNote: String(data.transferNote || ""),
                amountVnd: Number(data.amountVnd || 15000),
                status,
                createdAt: toIso(data.createdAt),
              };
            })
            .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
          setUpgradeRequests(reqRows);
        } catch {
          setUpgradeRequests([]);
        }
        try {
          const codeSnap = await getDocs(query(collection(db, "redeemCodes"), limit(50)));
          const codeRows: RedeemCodeRow[] = codeSnap.docs
            .map((item) => {
              const data = item.data();
              return {
                id: item.id,
                code: String(data.code || item.id),
                durationKey: String(data.durationKey || "1d"),
                durationSeconds: typeof data.durationSeconds === "number" ? data.durationSeconds : null,
                expiryKey: String(data.expiryKey || "unlimited"),
                expiresAtMs: toMillisOrNull(data.expiresAt),
                maxSlots: Number(data.maxSlots || 1),
                usedSlots: Number(data.usedSlots || 0),
                active: data.active !== false,
                createdAtMs: toMillisOrNull(data.createdAt),
              };
            })
            .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
          setRedeemCodes(codeRows);
        } catch {
          setRedeemCodes([]);
        }
      }
      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      if (useServerApi) {
        const token = await auth.currentUser.getIdToken();
        response = await fetch("/api/admin/users/list?limit=100", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      }
      if ((!response || response.status === 503) && db) {
        const database = db;
        let snap;
        try {
          snap = await getDocs(query(collection(database, "users"), orderBy("createdAt", "desc"), limit(100)));
          orderedClientSupportedRef.current = true;
          lastClientDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
          setHasMore(snap.docs.length === 100);
        } catch {
          snap = await getDocs(query(collection(database, "users"), limit(100)));
          orderedClientSupportedRef.current = false;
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
              role: String(data.role || "member"),
              status: String(data.status || "active"),
              rank: resolveEffectiveUserRank(data.rank, data.premiumExpiresAt),
              premiumExpiresAtMs: toMillisOrNull(data.premiumExpiresAt),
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
      setRows(
        Array.isArray(data.users)
          ? data.users.map((entry: Member & { rank?: unknown; role?: unknown; premiumExpiresAt?: unknown }) => ({
              ...entry,
              role: typeof entry.role === "string" ? entry.role : "member",
              rank: resolveEffectiveUserRank(entry.rank, entry.premiumExpiresAt),
              premiumExpiresAtMs: toMillisOrNull(entry.premiumExpiresAt),
            }))
          : [],
      );
      setHasMore(Boolean(data.hasMore && data.nextCursor));
      setNextCursor(typeof data.nextCursor === "string" ? data.nextCursor : null);
    } catch (err) { setLoadError(err instanceof Error ? err.message : (isEnRef.current ? "Unable to load users." : "Không thể tải thành viên.")); }
    finally { setLoading(false); }
  }, []);

  const loadMore = useCallback(async () => {
    if (!auth?.currentUser || !hasMore || loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      if (useServerApi && nextCursor) {
        const token = await auth.currentUser.getIdToken();
        response = await fetch(`/api/admin/users/list?limit=100&cursor=${encodeURIComponent(nextCursor)}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
      }
      if ((!response || response.status === 503) && db && lastClientDocRef.current && orderedClientSupportedRef.current) {
        const database = db;
        const snap = await getDocs(
          query(collection(database, "users"), orderBy("createdAt", "desc"), startAfter(lastClientDocRef.current), limit(100)),
        );
        lastClientDocRef.current = snap.docs[snap.docs.length - 1] ?? lastClientDocRef.current;
        setHasMore(snap.docs.length === 100);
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
            } catch { /* email optional */ }
            return {
              uid: item.id,
              email,
              fullName: String(data.fullName || ""),
              username: String(data.username || ""),
              memberId: String(data.memberId || ""),
              role: String(data.role || "member"),
              status: String(data.status || "active"),
              rank: resolveEffectiveUserRank(data.rank, data.premiumExpiresAt),
              premiumExpiresAtMs: toMillisOrNull(data.premiumExpiresAt),
              studentIdMasked: String(data.studentIdMasked || ""),
              verificationStatus,
              studentVerified: data.studentVerified === true || isOfficialStudentVerifiedStatus(verificationStatus),
              hasSelfDeclaredStudentId: rawStudentId.length >= 5 && !isFallbackStudentId(rawStudentId),
              createdAt: toIso(data.createdAt),
            } satisfies Member;
          }),
        );
        setRows((current) => {
          const seen = new Set(current.map((entry) => entry.uid));
          return [...current, ...members.filter((entry) => !seen.has(entry.uid))];
        });
        return;
      }
      if (!response) return;
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Request failed");
      const appended: Member[] = Array.isArray(data.users)
        ? data.users.map((entry: Member & { rank?: unknown; role?: unknown; premiumExpiresAt?: unknown }) => ({
            ...entry,
            role: typeof entry.role === "string" ? entry.role : "member",
            rank: resolveEffectiveUserRank(entry.rank, entry.premiumExpiresAt),
            premiumExpiresAtMs: toMillisOrNull(entry.premiumExpiresAt),
          }))
        : [];
      setRows((current) => {
        const seen = new Set(current.map((entry) => entry.uid));
        return [...current, ...appended.filter((entry) => !seen.has(entry.uid))];
      });
      setHasMore(Boolean(data.hasMore && data.nextCursor));
      setNextCursor(typeof data.nextCursor === "string" ? data.nextCursor : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : (isEnRef.current ? "Unable to load more members." : "Không thể tải thêm thành viên."));
    } finally {
      setLoadingMore(false);
    }
  }, [hasMore, loadingMore, nextCursor]);

  useEffect(() => {
    if (authLoading || !accountReady) return;
    if (userRole === "super_admin") Promise.resolve().then(() => { void load(); });
    else Promise.resolve().then(() => setLoading(false));
  }, [authLoading, accountReady, userRole, load]);

  useEffect(() => {
    if (userRole !== "super_admin" || !db || loading || rows.length === 0) return;
    const activeCount = rows.filter((entry) => entry.status === "active").length;
    let maxSeqId = 0;
    for (const entry of rows) {
      if (/^[0-9]{6}$/.test(entry.memberId) && entry.memberId !== "000000") {
        const parsed = Number.parseInt(entry.memberId, 10);
        if (Number.isInteger(parsed) && parsed >= 1 && parsed <= activeCount + 50) {
          maxSeqId = Math.max(maxSeqId, parsed);
        }
      }
    }
    const targetCount = Math.min(999_999, Math.max(activeCount, maxSeqId));
    if (targetCount <= 0) return;

    const syncKey = `${rows.length}:${targetCount}`;
    if (syncedCounterKeyRef.current === syncKey) return;
    syncedCounterKeyRef.current = syncKey;

    const database = db;
    void (async () => {
      try {
        const counterRef = doc(database, "counters", "memberId");
        const counterSnap = await getDoc(counterRef);
        const currentNum =
          counterSnap.exists() && typeof counterSnap.data()?.current === "number"
            ? Math.floor(counterSnap.data()!.current)
            : 0;
        if (!counterSnap.exists() || currentNum < targetCount) {
          await setDoc(counterRef, {
            current: targetCount,
            lastMemberId: formatMemberId(targetCount),
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Non-fatal if counter sync is skipped or fails transiently.
      }
    })();
  }, [userRole, loading, rows]);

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
                role: String(data.role || "member"),
                status: String(data.status || "active"),
                rank: resolveEffectiveUserRank(data.rank, data.premiumExpiresAt),
                premiumExpiresAtMs: toMillisOrNull(data.premiumExpiresAt),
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
    if (member.uid === auth.currentUser.uid) {
      setError(isEn ? "You cannot suspend your own account." : "Bạn không thể tự tạm khóa tài khoản của chính mình.");
      return;
    }
    setBusy(member.uid); setError(""); setNotice("");
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      if (useServerApi) {
        const token = await auth.currentUser.getIdToken();
        response = await fetch("/api/admin/users/status", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ uid: member.uid, status }) });
      }
      if ((!response || response.status === 503) && db) {
        await updateDoc(doc(db, "users", member.uid), { status, updatedAt: serverTimestamp() });
        await logAdminAction(
          status === "suspended" ? "account.suspend" : "account.activate",
          "user",
          member.uid,
          `${status === "suspended" ? "Tạm khóa" : "Mở khóa"} tài khoản ${member.fullName || member.username || member.uid}`,
        );
        setRows((current) => current.map((row) => row.uid === member.uid ? { ...row, status } : row));
        setNotice(
          status === "suspended"
            ? (isEn
              ? `Suspended ${member.fullName || member.username || member.uid} in Firestore. Existing Auth tokens are not revoked without Firebase Admin.`
              : `Đã tạm khóa ${member.fullName || member.username || member.uid} trên Firestore (thu hồi phiên Auth đang mở cần Firebase Admin).`)
            : (isEn ? `Reactivated ${member.fullName || member.username || member.uid}.` : `Đã mở khóa tài khoản ${member.fullName || member.username || member.uid}.`),
        );
        return;
      }
      if (!response) throw new Error(isEn ? "Unable to update account." : "Không thể cập nhật tài khoản.");
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Request failed");
      setRows((current) => current.map((row) => row.uid === member.uid ? { ...row, status } : row));
      setNotice(
        status === "suspended"
          ? (isEn ? `Suspended ${member.fullName || member.username || member.uid}.` : `Đã tạm khóa tài khoản ${member.fullName || member.username || member.uid}.`)
          : (isEn ? `Reactivated ${member.fullName || member.username || member.uid}.` : `Đã mở khóa tài khoản ${member.fullName || member.username || member.uid}.`),
      );
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        setError(
          isEn
            ? "Permission denied updating account status. Protected admin accounts cannot be suspended from the client, and your account must be an active Super Admin in admins/{uid}."
            : "Không đủ quyền đổi trạng thái tài khoản. Không thể tạm khóa tài khoản quản trị viên, và tài khoản thực hiện cần có quyền Super Admin hợp lệ trong admins/{uid}.",
        );
      } else {
        setError(err instanceof Error ? err.message : (isEn ? "Unable to update account." : "Không thể cập nhật tài khoản."));
      }
    } finally {
      setPendingSuspend(null);
      setBusy(null);
    }
  }

  async function setStudentVerification(member: Member, verified: boolean) {
    if (!auth?.currentUser) return;
    setBusy(member.uid); setError(""); setNotice("");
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
        const [privateSnap, userSnap] = await Promise.all([
          getDoc(doc(db, "privateUsers", member.uid)),
          getDoc(doc(db, "users", member.uid)),
        ]);
        if (!privateSnap.exists() || !userSnap.exists()) {
          throw new Error(
            isEn
              ? "Member records are incomplete. Ask the member to sign in again first."
              : "Hồ sơ thành viên chưa đầy đủ. Hãy yêu cầu thành viên đăng nhập lại trước.",
          );
        }
        const resolvedMemberId =
          typeof userSnap.data()?.memberId === "string"
            && /^\d{6}$/.test(userSnap.data()!.memberId)
            && userSnap.data()!.memberId !== "000000"
            ? userSnap.data()!.memberId
            : member.memberId;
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
        if (/^\d{6}$/.test(resolvedMemberId) && resolvedMemberId !== "000000") {
          const publicSnap = await getDoc(doc(db, "publicProfiles", resolvedMemberId));
          if (publicSnap.exists() && publicSnap.data()?.uid === member.uid) {
            batch.update(doc(db, "publicProfiles", resolvedMemberId), {
              studentVerified: verified,
              updatedAt: serverTimestamp(),
            });
          }
        }
        await batch.commit();
        await logAdminAction(
          verified ? "account.verify_student" : "account.unverify_student",
          "user",
          member.uid,
          `${verified ? "Xác minh sinh viên" : "Hủy xác minh sinh viên"} cho ${member.fullName || member.username || member.uid}`,
        );
        setRows((current) => current.map((row) => row.uid === member.uid ? { ...row, studentVerified: verified, verificationStatus: nextStatus } : row));
        setNotice(verified
          ? (isEn ? "Student verification granted." : "Đã xác minh sinh viên.")
          : (isEn ? "Student verification revoked." : "Đã hủy xác minh sinh viên."));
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
      setNotice(verified
        ? (isEn ? "Student verification granted." : "Đã xác minh sinh viên.")
        : (isEn ? "Student verification revoked." : "Đã hủy xác minh sinh viên."));
    } catch (err) {
      setError(err instanceof Error ? err.message : (isEn ? "Unable to update student verification." : "Không thể cập nhật xác minh sinh viên."));
    } finally {
      setBusy(null);
    }
  }

  async function setMemberRank(
    targetUid: string,
    memberId: string,
    nextRank: UserRank,
    requestAction?: "approve" | "reject",
    durationMode: "monthly" | "permanent" = "monthly",
  ) {
    if (!auth?.currentUser) return;
    const effectiveDurationMode: "monthly" | "permanent" =
      requestAction === "approve"
        ? "monthly"
        : durationMode === "permanent"
          ? "permanent"
          : "monthly";
    setBusy(targetUid);
    setError("");
    setNotice("");
    try {
      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      if (useServerApi) {
        const token = await auth.currentUser.getIdToken();
        response = await fetch("/api/admin/users/rank", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            uid: targetUid,
            rank: nextRank,
            ...(requestAction ? { requestAction } : {}),
            ...(nextRank === USER_RANK.PREMIUM && requestAction !== "reject" ? { durationMode: effectiveDurationMode } : {}),
          }),
        });
      }
      if ((!response || response.status === 503) && db && user) {
        const batch = writeBatch(db);
        if (requestAction === "reject") {
          const reqSnap = await getDoc(doc(db, "upgradeRequests", targetUid));
          if (!reqSnap.exists()) {
            throw new Error(isEn ? "Upgrade request no longer exists." : "Yêu cầu nâng cấp không còn tồn tại.");
          }
          batch.update(doc(db, "upgradeRequests", targetUid), {
            status: "rejected",
            reviewedAt: serverTimestamp(),
            reviewerUid: user.uid,
          });
          await batch.commit();
          await logAdminAction("upgrade_request.reject", "upgradeRequest", targetUid, `Từ chối yêu cầu nâng cấp Premium của ${targetUid}`);
          setUpgradeRequests((current) => current.map((req) => (req.uid === targetUid ? { ...req, status: "rejected" } : req)));
          setNotice(isEn ? "Rejected Premium upgrade request." : "Đã từ chối yêu cầu nâng cấp Premium.");
          return;
        }
        const userSnap = await getDoc(doc(db, "users", targetUid));
        if (!userSnap.exists()) {
          throw new Error(
            isEn
              ? "Member profile document is missing. Ask the member to sign in again first."
              : "Không tìm thấy hồ sơ thành viên. Hãy yêu cầu thành viên đăng nhập lại trước.",
          );
        }
        const targetData = userSnap.data();
        const effectiveMemberId =
          typeof targetData?.memberId === "string"
            && /^\d{6}$/.test(targetData.memberId)
            && targetData.memberId !== "000000"
            ? targetData.memberId
            : memberId;

        let nextExpiresAtMs: number | null = null;
        let appliedLabelVi = nextRank.toUpperCase();
        let appliedLabelEn = nextRank.toUpperCase();
        const userUpdate: Record<string, unknown> = {
          rank: nextRank,
          updatedAt: serverTimestamp(),
        };

        if (nextRank === USER_RANK.FREE) {
          userUpdate.premiumExpiresAt = deleteField();
          nextExpiresAtMs = null;
        } else if (effectiveDurationMode === "permanent") {
          userUpdate.premiumExpiresAt = deleteField();
          nextExpiresAtMs = null;
          appliedLabelVi = "PREMIUM (Vĩnh viễn)";
          appliedLabelEn = "PREMIUM (Lifetime)";
        } else {
          const existingRank = String(targetData?.rank || "").trim().toLowerCase();
          const existingExpiresAt = targetData?.premiumExpiresAt;
          const existingExpiresAtMs = toMillisOrNull(existingExpiresAt);
          if (existingRank === USER_RANK.PREMIUM && existingExpiresAtMs === null) {
            nextExpiresAtMs = null;
            appliedLabelVi = "PREMIUM (giữ nguyên vĩnh viễn)";
            appliedLabelEn = "PREMIUM (kept existing lifetime)";
          } else {
            nextExpiresAtMs = computeGrantedPremiumExpiresAtMs({
              currentRank: existingRank,
              currentExpiresAt: existingExpiresAt,
              durationSeconds: 30 * 86400,
            });
            if (nextExpiresAtMs === null) {
              throw new Error(isEn ? "Unable to calculate 30-day expiry." : "Không thể tính hạn 30 ngày.");
            }
            userUpdate.premiumExpiresAt = Timestamp.fromMillis(nextExpiresAtMs);
            appliedLabelVi = `PREMIUM (+30 ngày, đến ${formatExpiryDisplay(nextExpiresAtMs)})`;
            appliedLabelEn = `PREMIUM (+30 days, until ${formatExpiryDisplay(nextExpiresAtMs)})`;
          }
        }

        batch.update(doc(db, "users", targetUid), userUpdate);
        if (/^\d{6}$/.test(effectiveMemberId) && effectiveMemberId !== "000000") {
          const publicSnap = await getDoc(doc(db, "publicProfiles", effectiveMemberId));
          if (publicSnap.exists() && publicSnap.data()?.uid === targetUid) {
            batch.update(doc(db, "publicProfiles", effectiveMemberId), {
              rank: nextRank,
              updatedAt: serverTimestamp(),
            });
          }
        }
        const hasReq = upgradeRequests.some((req) => req.uid === targetUid);
        if (nextRank === USER_RANK.PREMIUM && (requestAction === "approve" || hasReq)) {
          const reqSnap = await getDoc(doc(db, "upgradeRequests", targetUid));
          if (reqSnap.exists()) {
            batch.update(doc(db, "upgradeRequests", targetUid), {
              status: "approved",
              reviewedAt: serverTimestamp(),
              reviewerUid: user.uid,
            });
          }
        }
        await batch.commit();
        await logAdminAction(
          requestAction === "approve"
            ? "upgrade_request.approve"
            : effectiveDurationMode === "permanent" && nextRank === USER_RANK.PREMIUM
              ? "account.rank_grant_permanent"
              : "account.rank_update",
          "user",
          targetUid,
          `Cập nhật gói tài khoản ${targetUid} sang ${appliedLabelVi}`,
        );
        setRows((current) => current.map((row) => (
          row.uid === targetUid ? { ...row, rank: nextRank, premiumExpiresAtMs: nextExpiresAtMs } : row
        )));
        if (nextRank === USER_RANK.PREMIUM) {
          setUpgradeRequests((current) => current.map((req) => (req.uid === targetUid ? { ...req, status: "approved" } : req)));
        }
        setNotice(isEn ? `Updated member tier to ${appliedLabelEn}.` : `Đã cập nhật gói tài khoản sang ${appliedLabelVi}.`);
        return;
      }
      if (!response) throw new Error(isEn ? "Unable to update member rank." : "Không thể cập nhật gói tài khoản.");
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Request failed");
      if (requestAction === "reject") {
        setUpgradeRequests((current) => current.map((req) => (req.uid === targetUid ? { ...req, status: "rejected" } : req)));
        setNotice(isEn ? "Rejected Premium upgrade request." : "Đã từ chối yêu cầu nâng cấp Premium.");
      } else {
        const resolvedRank = normalizeUserRank(data.rank ?? nextRank);
        const resolvedExpiryMs = toMillisOrNull(data.premiumExpiresAtMs);
        setRows((current) => current.map((row) => (
          row.uid === targetUid ? { ...row, rank: resolvedRank, premiumExpiresAtMs: resolvedExpiryMs } : row
        )));
        if (data.requestStatus === "approved" || resolvedRank === USER_RANK.PREMIUM) {
          setUpgradeRequests((current) => current.map((req) => (req.uid === targetUid ? { ...req, status: "approved" } : req)));
        }
        const suffixVi =
          resolvedRank !== USER_RANK.PREMIUM
            ? ""
            : data.durationMode === "monthly_30d" && resolvedExpiryMs !== null
              ? ` (+30 ngày, đến ${formatExpiryDisplay(resolvedExpiryMs)})`
              : data.durationMode === "permanent"
                ? " (Vĩnh viễn)"
                : data.durationMode === "already_unlimited"
                  ? " (giữ nguyên vĩnh viễn)"
                  : "";
        const suffixEn =
          resolvedRank !== USER_RANK.PREMIUM
            ? ""
            : data.durationMode === "monthly_30d" && resolvedExpiryMs !== null
              ? ` (+30 days, until ${formatExpiryDisplay(resolvedExpiryMs)})`
              : data.durationMode === "permanent"
                ? " (Lifetime)"
                : data.durationMode === "already_unlimited"
                  ? " (kept existing lifetime)"
                  : "";
        setNotice(
          isEn
            ? `Updated member tier to ${resolvedRank.toUpperCase()}${suffixEn}.`
            : `Đã cập nhật gói tài khoản sang ${resolvedRank.toUpperCase()}${suffixVi}.`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : (isEn ? "Unable to update member rank." : "Không thể cập nhật gói tài khoản."));
    } finally {
      setBusy(null);
      setPendingPermanentPremium(null);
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

  function openCodeModal(initialTab: "create" | "list" = "create") {
    setRedeemError("");
    setNewCode("");
    setNewDurationKey("1d");
    setNewExpiryKey("1w");
    setNewSlots("30");
    setEditingCodeId(null);
    setCodeModalTab(initialTab);
    setRedeemModalOpen(true);
  }

  function startEditRedeemCode(row: RedeemCodeRow) {
    setRedeemError("");
    setEditingCodeId(row.id);
    const validDuration = getRedeemDurationOption(row.durationKey);
    setEditDurationKey((validDuration?.key || "1d") as RedeemDurationKey);
    setEditExpiryMode("keep");
    setEditSlots(String(row.maxSlots));
    setEditActive(row.active);
    setCodeModalTab("list");
  }

  function cancelEditRedeemCode() {
    setRedeemError("");
    setEditingCodeId(null);
  }

  async function handleCreateRedeemCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !user || redeemSaving) return;
    setRedeemError("");
    const code = normalizeRedeemCodeInput(newCode);
    if (!isValidRedeemCode(code)) {
      setRedeemError(
        isEn
          ? `Code must be 1-${REDEEM_CODE_MAX_LENGTH} characters using A-Z, 0-9, '-' or '_'.`
          : `Mã code cần từ 1 đến ${REDEEM_CODE_MAX_LENGTH} ký tự (chữ A-Z, số 0-9, dấu '-' hoặc '_').`,
      );
      return;
    }
    const durationOpt = getRedeemDurationOption(newDurationKey);
    const expiryOpt = getRedeemExpiryOption(newExpiryKey);
    const parsedSlots = parseRedeemSlots(newSlots);
    if (!durationOpt || !expiryOpt) {
      setRedeemError(isEn ? "Invalid duration or expiry option." : "Thời gian duy trì hoặc hết hạn không hợp lệ.");
      return;
    }
    if (!parsedSlots) {
      setRedeemError(isEn ? "Slots must be a whole number between 1 and 100,000." : "Số slot phải là số nguyên từ 1 đến 100.000.");
      return;
    }

    setRedeemSaving(true);
    try {
      const codeRef = doc(db, "redeemCodes", code);
      const existingSnap = await getDoc(codeRef);
      if (existingSnap.exists()) {
        setRedeemError(isEn ? `Code "${code}" already exists.` : `Mã code "${code}" đã tồn tại. Vui lòng chọn mã khác.`);
        return;
      }
      const expiresAtMs = expiryOpt.seconds === null ? null : Date.now() + expiryOpt.seconds * 1000;
      const expiresAtVal = expiresAtMs === null ? null : Timestamp.fromMillis(expiresAtMs);

      await setDoc(codeRef, {
        code,
        reward: "premium",
        durationKey: durationOpt.key,
        durationSeconds: durationOpt.seconds,
        expiryKey: expiryOpt.key,
        expiresAt: expiresAtVal,
        maxSlots: parsedSlots,
        usedSlots: 0,
        active: true,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAdminAction(
        "redeem_code.create",
        "redeemCode",
        code,
        `Tạo redeem code ${code} (${durationOpt.labelVi}, hết hạn: ${expiryOpt.labelVi}, ${parsedSlots} slot)`,
      ).catch(() => undefined);

      setRedeemCodes((current) => [
        {
          id: code,
          code,
          durationKey: durationOpt.key,
          durationSeconds: durationOpt.seconds,
          expiryKey: expiryOpt.key,
          expiresAtMs,
          maxSlots: parsedSlots,
          usedSlots: 0,
          active: true,
          createdAtMs: Date.now(),
        },
        ...current.filter((item) => item.id !== code),
      ]);
      setNewCode("");
      setCodeModalTab("list");
      setNotice(
        isEn
          ? `Created redeem code "${code}" (${durationOpt.labelEn}, ${parsedSlots} slots).`
          : `Đã tạo mã code "${code}" (${durationOpt.labelVi}, ${parsedSlots} slot).`,
      );
    } catch (err) {
      setRedeemError(
        isPermissionDeniedError(err)
          ? (isEn ? "You do not have permission to create redeem codes." : "Không đủ quyền tạo mã code.")
          : (isEn ? "Could not create redeem code. Please try again." : "Không thể tạo mã code. Vui lòng thử lại."),
      );
    } finally {
      setRedeemSaving(false);
    }
  }

  async function handleUpdateRedeemCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !editingCodeId || redeemSaving) return;
    const currentRow = redeemCodes.find((item) => item.id === editingCodeId);
    if (!currentRow) return;
    setRedeemError("");

    const durationOpt = getRedeemDurationOption(editDurationKey);
    if (!durationOpt) {
      setRedeemError(isEn ? "Invalid duration option." : "Thời gian duy trì không hợp lệ.");
      return;
    }
    const parsedSlots = parseRedeemSlots(editSlots);
    if (!parsedSlots) {
      setRedeemError(isEn ? "Slots must be a whole number between 1 and 100,000." : "Số slot phải là số nguyên từ 1 đến 100.000.");
      return;
    }
    if (parsedSlots < currentRow.usedSlots) {
      setRedeemError(
        isEn
          ? `Slots cannot be lower than already redeemed (${currentRow.usedSlots}).`
          : `Số slot không được nhỏ hơn số lượt đã dùng (${currentRow.usedSlots}).`,
      );
      return;
    }

    let nextExpiryKey = currentRow.expiryKey;
    let nextExpiresAtMs = currentRow.expiresAtMs;
    const updatePayload: Record<string, unknown> = {
      durationKey: durationOpt.key,
      durationSeconds: durationOpt.seconds,
      maxSlots: parsedSlots,
      active: editActive,
      updatedAt: serverTimestamp(),
    };
    if (editExpiryMode !== "keep") {
      const expiryOpt = getRedeemExpiryOption(editExpiryMode);
      if (!expiryOpt) {
        setRedeemError(isEn ? "Invalid expiry option." : "Thời gian hết hạn không hợp lệ.");
        return;
      }
      nextExpiryKey = expiryOpt.key;
      nextExpiresAtMs = expiryOpt.seconds === null ? null : Date.now() + expiryOpt.seconds * 1000;
      updatePayload.expiryKey = expiryOpt.key;
      updatePayload.expiresAt = nextExpiresAtMs === null ? null : Timestamp.fromMillis(nextExpiresAtMs);
    }

    setRedeemSaving(true);
    try {
      await updateDoc(doc(db, "redeemCodes", currentRow.id), updatePayload);
      await logAdminAction(
        "redeem_code.update",
        "redeemCode",
        currentRow.id,
        `Cập nhật redeem code ${currentRow.code} (${durationOpt.labelVi}, ${parsedSlots} slot, ${editActive ? "Hoạt động" : "Tạm ngưng"})`,
      ).catch(() => undefined);

      setRedeemCodes((current) =>
        current.map((item) =>
          item.id === currentRow.id
            ? {
                ...item,
                durationKey: durationOpt.key,
                durationSeconds: durationOpt.seconds,
                expiryKey: nextExpiryKey,
                expiresAtMs: nextExpiresAtMs,
                maxSlots: parsedSlots,
                active: editActive,
              }
            : item,
        ),
      );
      setEditingCodeId(null);
      setNotice(isEn ? `Updated redeem code "${currentRow.code}".` : `Đã cập nhật mã code "${currentRow.code}".`);
    } catch (err) {
      setRedeemError(
        isPermissionDeniedError(err)
          ? (isEn ? "You do not have permission to edit redeem codes." : "Không đủ quyền chỉnh sửa mã code.")
          : (isEn ? "Could not update redeem code. Please try again." : "Không thể cập nhật mã code. Vui lòng thử lại."),
      );
    } finally {
      setRedeemSaving(false);
    }
  }

  async function toggleRedeemCodeActive(row: RedeemCodeRow) {
    if (!db || busy) return;
    setBusy(`code:${row.id}`);
    setError("");
    setNotice("");
    try {
      const nextActive = !row.active;
      await updateDoc(doc(db, "redeemCodes", row.id), {
        active: nextActive,
        updatedAt: serverTimestamp(),
      });
      setRedeemCodes((current) => current.map((item) => (item.id === row.id ? { ...item, active: nextActive } : item)));
      setNotice(
        nextActive
          ? (isEn ? `Re-enabled code "${row.code}".` : `Đã bật lại mã "${row.code}".`)
          : (isEn ? `Paused code "${row.code}".` : `Đã tạm ngưng mã "${row.code}".`),
      );
    } catch {
      setError(isEn ? "Could not update redeem code status." : "Không thể cập nhật trạng thái mã code.");
    } finally {
      setBusy(null);
    }
  }

  async function deleteRedeemCode(row: RedeemCodeRow) {
    if (!db) return;
    setBusy(`code:${row.id}`);
    setError("");
    setNotice("");
    try {
      const redemptionsCol = collection(db, "redeemCodes", row.id, "redemptions");
      while (true) {
        const redemptionSnap = await getDocs(query(redemptionsCol, limit(400)));
        if (redemptionSnap.empty) break;
        const batch = writeBatch(db);
        redemptionSnap.docs.forEach((docSnap) => batch.delete(docSnap.ref));
        await batch.commit();
        if (redemptionSnap.size < 400) break;
      }
      await deleteDoc(doc(db, "redeemCodes", row.id));
      await logAdminAction("redeem_code.delete", "redeemCode", row.id, `Xóa redeem code ${row.code}`).catch(() => undefined);
      setRedeemCodes((current) => current.filter((item) => item.id !== row.id));
      setNotice(isEn ? `Deleted code "${row.code}".` : `Đã xóa mã code "${row.code}".`);
    } catch {
      setError(isEn ? "Could not delete redeem code." : "Không thể xóa mã code.");
    } finally {
      setPendingDeleteCode(null);
      setBusy(null);
    }
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCodeId(code);
      window.setTimeout(() => setCopiedCodeId((curr) => (curr === code ? null : curr)), 1600);
    } catch {
      setError(isEn ? "Could not copy code." : "Không thể sao chép mã code.");
    }
  }

  function formatExpiryDisplay(expiresAtMs: number | null) {
    if (expiresAtMs === null) return isEn ? "No expiry" : "Không giới hạn";
    return new Date(expiresAtMs).toLocaleString(isEn ? "en-US" : "vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  if (authLoading || !accountReady) return <LoadingSkeleton rows={4} label={isEn ? "Checking permissions" : "Đang kiểm tra quyền"}/>;
  if (userRole !== "super_admin") return <section className="card card-pad"><EmptyState icon={ShieldAlert} title={isEn ? "Super admin only" : "Chỉ Super Admin"} description={isEn ? "Only a super administrator can manage member accounts." : "Chỉ Super Admin mới được xem và quản lý trạng thái thành viên."}/></section>;

  return <>
    <PageHeading
      eyebrow="ADMIN ACCESS"
      title={isEn ? "Member management" : "Quản lý thành viên"}
      description={isEn ? "Search by member ID or name, suspend or reactivate accounts, and review official student verification." : "Tìm kiếm thành viên theo mã ID hoặc tên, quản lý trạng thái tài khoản và duyệt xác minh sinh viên."}
      action={
        <div className="toolbar" style={{ gap: 8 }}>
          <button type="button" className="btn btn-primary" onClick={() => openCodeModal("create")}>
            <TicketPlus size={14} aria-hidden="true" />
            Code
          </button>
          <button className="btn btn-outline" onClick={() => void load()}>
            <RefreshCw size={14}/>{isEn ? "Refresh" : "Tải lại"}
          </button>
        </div>
      }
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
    {notice && !loading && <div className="alert success" role="status">{notice}</div>}
    {error && !loading && <div className="alert" role="status">{error}</div>}
    {loadError && !loading && rows.length > 0 && <div className="alert" role="status">{loadError}</div>}
    {!loading && upgradeRequests.some((req) => req.status === "pending") && (
      <section className="card card-pad" style={{ marginBottom: 18 }}>
        <div className="panel-head" style={{ marginBottom: 12 }}>
          <div>
            <h2 className="section-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Crown size={17} aria-hidden="true" />
              {isEn ? "Pending Premium upgrade requests" : "Yêu cầu nâng cấp Premium chờ duyệt"}
            </h2>
            <p className="section-subtitle">
              {isEn ? "Confirm MoMo transfer and approve Premium rank (15,000 VND/month)." : "Kiểm tra nội dung chuyển khoản MoMo (15.000 đ/tháng) và duyệt nâng cấp gói Premium cho thành viên."}
            </p>
          </div>
        </div>
        <div className="grid">
          {upgradeRequests.filter((req) => req.status === "pending").map((req) => (
            <article className="card item-card" key={`req-${req.uid}`} style={{ boxShadow: "none" }}>
              <div className="item-meta">
                <span className="badge badge-amber">{isEn ? "Pending transfer" : "Chờ duyệt chuyển khoản"}</span>
                <span className="badge tool-premium-badge">{req.amountVnd.toLocaleString("vi-VN")} đ</span>
                <span>#{req.memberId || "—"}</span>
              </div>
              <h3>{req.fullName || req.email || req.uid}</h3>
              <p className="muted">
                {req.email ? `${req.email} · ` : ""}
                {isEn ? "Transfer note:" : "Nội dung CK:"} <strong>{req.transferNote || "—"}</strong>
              </p>
              <div className="toolbar" style={{ marginTop: 12 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy === req.uid}
                  onClick={() => void setMemberRank(req.uid, req.memberId, USER_RANK.PREMIUM, "approve", "monthly")}
                >
                  <Crown size={14} aria-hidden="true" />
                  {isEn ? "Approve +30 days" : "Duyệt +30 ngày (Tháng)"}
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={busy === req.uid}
                  onClick={() => void setMemberRank(req.uid, req.memberId, USER_RANK.FREE, "reject")}
                >
                  <XCircle size={14} aria-hidden="true" />
                  {isEn ? "Reject" : "Từ chối"}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    )}
    {loading ? (
      <LoadingSkeleton rows={5} label={isEn ? "Loading members" : "Đang tải thành viên"}/>
    ) : loadError && rows.length === 0 ? (
      <ErrorState title={isEn ? "Members could not be loaded" : "Không thể tải thành viên"} description={loadError} retry={() => void load()} retryLabel={isEn ? "Try again" : "Thử lại"}/>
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
      <>
        <div className="grid">
        {filteredRows.map((member) => {
          const verification = verificationLabel(member);
          const isPremium = member.rank === USER_RANK.PREMIUM;
          const isSelfRow = member.uid === user?.uid;
          const isProtectedAdmin = member.role === "super_admin" || member.role === "admin";
          return (
            <article className="card item-card" key={member.uid}>
              <div className="item-meta">
                <span className={`badge ${member.status === "suspended" ? "badge-red" : member.status === "pending_email" ? "badge-amber" : "badge-green"}`}>
                  {member.status === "suspended"
                    ? (isEn ? "Suspended" : "Đã tạm khóa")
                    : member.status === "pending_email"
                      ? (isEn ? "Pending email" : "Chờ xác minh email")
                      : (isEn ? "Active" : "Hoạt động")}
                </span>
                <span className={`badge ${isPremium ? "tool-premium-badge" : ""}`}>
                  {isPremium
                    ? (member.premiumExpiresAtMs !== null
                      ? `Premium · ${formatExpiryDisplay(member.premiumExpiresAtMs)}`
                      : (isEn ? "Premium · Lifetime" : "Premium · Vĩnh viễn"))
                    : "Free"}
                </span>
                {isProtectedAdmin && (
                  <span className="badge badge-blue">
                    {member.role === "super_admin" ? "Super Admin" : "Admin"}
                  </span>
                )}
                {isSelfRow && (
                  <span className="badge">{isEn ? "You" : "Bạn"}</span>
                )}
                <span className={`badge ${verification.tone}`}>{verification.text}</span>
                <span>#{member.memberId || "—"}</span>
              </div>
              <h3 className="inline-author-name">
                {member.fullName || member.email}
                {isPremium && <PremiumTick isEn={isEn} size={15} />}
              </h3>
              <p className="muted">
                @{member.username || "—"} · {member.email || member.uid}
                {member.studentIdMasked ? ` · MSSV ${member.studentIdMasked}` : ""}
              </p>
              <div className="toolbar" style={{ marginTop: 12 }}>
                {member.status !== "suspended" ? (
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={busy === member.uid || isSelfRow || isProtectedAdmin}
                    title={isSelfRow
                      ? (isEn ? "You cannot suspend your own account." : "Không thể tự tạm khóa tài khoản của chính mình.")
                      : isProtectedAdmin
                        ? (isEn ? "Protected administrator account." : "Không thể tạm khóa tài khoản quản trị viên.")
                        : undefined}
                    onClick={() => setPendingSuspend(member)}
                  >
                    {isEn ? "Suspend" : "Tạm khóa"}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy === member.uid || isSelfRow || isProtectedAdmin}
                    onClick={() => void setStatus(member, "active")}
                  >
                    {isEn ? "Reactivate" : "Mở khóa"}
                  </button>
                )}
                {isPremium ? (
                  <>
                    {member.premiumExpiresAtMs !== null && (
                      <>
                        <button
                          type="button"
                          className="btn btn-outline"
                          disabled={busy === member.uid}
                          onClick={() => void setMemberRank(member.uid, member.memberId, USER_RANK.PREMIUM, undefined, "monthly")}
                        >
                          <Crown size={14} aria-hidden="true" />
                          {isEn ? "+30 days" : "+30 ngày"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline"
                          disabled={busy === member.uid}
                          onClick={() => setPendingPermanentPremium(member)}
                        >
                          <Crown size={14} aria-hidden="true" />
                          {isEn ? "Permanent" : "Cấp vĩnh viễn"}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={busy === member.uid}
                      onClick={() => void setMemberRank(member.uid, member.memberId, USER_RANK.FREE)}
                    >
                      <Crown size={14} aria-hidden="true" />
                      {isEn ? "Set Free" : "Hạ về Free"}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={busy === member.uid}
                      onClick={() => void setMemberRank(member.uid, member.memberId, USER_RANK.PREMIUM, undefined, "monthly")}
                    >
                      <Crown size={14} aria-hidden="true" />
                      {isEn ? "+30 days" : "Cấp +30 ngày"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={busy === member.uid}
                      onClick={() => setPendingPermanentPremium(member)}
                    >
                      <Crown size={14} aria-hidden="true" />
                      {isEn ? "Permanent" : "Cấp vĩnh viễn"}
                    </button>
                  </>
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
      {hasMore && (
        <div className="admin-load-more-row">
          <button
            type="button"
            className="btn btn-outline"
            disabled={loadingMore}
            onClick={() => void loadMore()}
          >
            {loadingMore ? (isEn ? "Loading more..." : "Đang tải thêm...") : (isEn ? "Load more members" : "Tải thêm thành viên")}
          </button>
        </div>
      )}
    </>
    )}
    <ConfirmModal
      open={Boolean(pendingSuspend)}
      eyebrow="ADMIN SECURITY"
      title={isEn ? "Suspend member account?" : "Tạm khóa tài khoản thành viên?"}
      description={
        pendingSuspend
          ? (isEn
              ? `Account ${pendingSuspend.fullName || pendingSuspend.username || pendingSuspend.uid} will immediately lose access to workspace features until reactivated.`
              : `Tài khoản ${pendingSuspend.fullName || pendingSuspend.username || pendingSuspend.uid} sẽ bị chặn truy cập các tính năng trên STP cho đến khi được mở khóa lại.`)
          : ""
      }
      confirmLabel={isEn ? "Confirm suspend" : "Xác nhận tạm khóa"}
      cancelLabel={isEn ? "Cancel" : "Hủy"}
      tone="danger"
      busy={Boolean(pendingSuspend && busy === pendingSuspend.uid)}
      onClose={() => setPendingSuspend(null)}
      onConfirm={async () => {
        if (pendingSuspend) {
          await setStatus(pendingSuspend, "suspended");
        }
      }}
    />
    <ConfirmModal
      open={Boolean(pendingPermanentPremium)}
      eyebrow="PREMIUM LIFETIME"
      title={isEn ? "Grant permanent Premium?" : "Cấp Premium vĩnh viễn?"}
      description={
        pendingPermanentPremium
          ? (isEn
              ? `Account ${pendingPermanentPremium.fullName || pendingPermanentPremium.username || pendingPermanentPremium.uid} will receive unlimited Premium with no expiration date. Use "+30 days" instead for monthly 15,000 VND renewals.`
              : `Tài khoản ${pendingPermanentPremium.fullName || pendingPermanentPremium.username || pendingPermanentPremium.uid} sẽ được cấp Premium không thời hạn. Với gói 15.000đ/tháng, vui lòng dùng nút "Cấp +30 ngày" hoặc "Duyệt +30 ngày (Tháng)".`)
          : ""
      }
      confirmLabel={isEn ? "Grant permanent" : "Xác nhận cấp vĩnh viễn"}
      cancelLabel={isEn ? "Cancel" : "Hủy"}
      busy={Boolean(pendingPermanentPremium && busy === pendingPermanentPremium.uid)}
      onClose={() => setPendingPermanentPremium(null)}
      onConfirm={async () => {
        if (pendingPermanentPremium) {
          await setMemberRank(
            pendingPermanentPremium.uid,
            pendingPermanentPremium.memberId,
            USER_RANK.PREMIUM,
            undefined,
            "permanent",
          );
        }
      }}
    />
    {redeemModalOpen && (
      <div
        className="forum-modal-backdrop"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget && !redeemSaving && !pendingDeleteCode) {
            setEditingCodeId(null);
            setRedeemModalOpen(false);
          }
        }}
      >
        <section
          className="forum-composer-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="redeem-modal-title"
          style={{ width: codeModalTab === "list" && !editingCodeId ? "min(680px, 100%)" : "min(540px, 100%)", maxHeight: "90vh", overflowY: "auto" }}
        >
          <div className="forum-composer-head">
            <div>
              <span className="eyebrow">STP PREMIUM CODE</span>
              <h2 id="redeem-modal-title">
                {editingCodeId
                  ? (isEn ? `Edit code: ${editingCodeId}` : `Chỉnh sửa mã: ${editingCodeId}`)
                  : (isEn ? "Redeem codes" : "Quản lý mã Code")}
              </h2>
              <p className="muted" style={{ margin: "4px 0 0", fontSize: 12 }}>
                {isEn
                  ? "Create, edit, or delete Premium redeem codes."
                  : "Chọn tạo mã mới hoặc xem, chỉnh sửa và xóa các mã đã tạo."}
              </p>
            </div>
            <button
              type="button"
              className="forum-modal-close"
              disabled={redeemSaving}
              onClick={() => {
                setEditingCodeId(null);
                setRedeemModalOpen(false);
              }}
              aria-label={isEn ? "Close" : "Đóng"}
            >
              <X size={19} aria-hidden="true" />
            </button>
          </div>

          <div className="toolbar" role="tablist" aria-label={isEn ? "Code modal tabs" : "Chức năng quản lý code"} style={{ gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
            <button
              type="button"
              role="tab"
              aria-selected={codeModalTab === "create"}
              className={`btn ${codeModalTab === "create" ? "btn-primary" : "btn-outline"}`}
              disabled={redeemSaving}
              onClick={() => {
                setRedeemError("");
                setEditingCodeId(null);
                setCodeModalTab("create");
              }}
            >
              <TicketPlus size={15} aria-hidden="true" />
              {isEn ? "Create code" : "Tạo code"}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={codeModalTab === "list"}
              className={`btn ${codeModalTab === "list" ? "btn-primary" : "btn-outline"}`}
              disabled={redeemSaving}
              onClick={() => {
                setRedeemError("");
                setEditingCodeId(null);
                setCodeModalTab("list");
              }}
            >
              <List size={15} aria-hidden="true" />
              {isEn ? `Code list (${redeemCodes.length})` : `Danh sách code (${redeemCodes.length})`}
            </button>
          </div>

          {codeModalTab === "create" ? (
            <form className="forum-composer-form" onSubmit={(event) => void handleCreateRedeemCode(event)}>
              {redeemError && <div className="alert" role="alert">{redeemError}</div>}
              <div className="field">
                <label htmlFor="redeem-code-input">
                  {isEn ? `Redeem code (max ${REDEEM_CODE_MAX_LENGTH} chars)` : `Mã code tạo (tối đa ${REDEEM_CODE_MAX_LENGTH} ký tự)`}
                </label>
                <input
                  id="redeem-code-input"
                  type="text"
                  maxLength={REDEEM_CODE_MAX_LENGTH}
                  value={newCode}
                  onChange={(event) => setNewCode(event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, REDEEM_CODE_MAX_LENGTH))}
                  placeholder="VD: STP2026"
                  required
                  autoFocus
                  style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontWeight: 700, letterSpacing: "0.06em" }}
                />
                <small className="muted">
                  {isEn
                    ? `${newCode.length}/${REDEEM_CODE_MAX_LENGTH} · Letters A-Z, digits 0-9, '-' or '_'.`
                    : `${newCode.length}/${REDEEM_CODE_MAX_LENGTH} ký tự · Chữ cái không dấu A-Z, số 0-9, dấu '-' hoặc '_'.`}
                </small>
              </div>

              <div className="redeem-modal-grid">
                <div className="field">
                  <label htmlFor="redeem-duration-select">
                    {isEn ? "Reward duration" : "Thời gian duy trì"}
                  </label>
                  <select
                    id="redeem-duration-select"
                    value={newDurationKey}
                    onChange={(event) => setNewDurationKey(event.target.value as RedeemDurationKey)}
                  >
                    {REDEEM_DURATION_OPTIONS.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {isEn ? opt.labelEn : opt.labelVi}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="redeem-expiry-select">
                    {isEn ? "Code expiration" : "Thời gian hết hạn"}
                  </label>
                  <select
                    id="redeem-expiry-select"
                    value={newExpiryKey}
                    onChange={(event) => setNewExpiryKey(event.target.value as RedeemExpiryKey)}
                  >
                    {REDEEM_EXPIRY_OPTIONS.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {isEn ? opt.labelEn : opt.labelVi}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field">
                <label htmlFor="redeem-slots-input">
                  {isEn ? "Slots" : "Số slot"}
                </label>
                <input
                  id="redeem-slots-input"
                  type="number"
                  min={1}
                  max={100000}
                  step={1}
                  value={newSlots}
                  onChange={(event) => setNewSlots(event.target.value)}
                  placeholder="30"
                  required
                />
              </div>

              <div className="toolbar" style={{ justifyContent: "flex-end", marginTop: 6 }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={redeemSaving}
                  onClick={() => setRedeemModalOpen(false)}
                >
                  {isEn ? "Cancel" : "Hủy"}
                </button>
                <button type="submit" className="btn btn-primary" disabled={redeemSaving}>
                  <TicketPlus size={15} aria-hidden="true" />
                  {redeemSaving ? (isEn ? "Creating..." : "Đang tạo...") : (isEn ? "Create code" : "Tạo code")}
                </button>
              </div>
            </form>
          ) : editingCodeId ? (() => {
            const editingRow = redeemCodes.find((item) => item.id === editingCodeId);
            if (!editingRow) return null;
            return (
              <form className="forum-composer-form" onSubmit={(event) => void handleUpdateRedeemCode(event)}>
                {redeemError && <div className="alert" role="alert">{redeemError}</div>}
                <div className="redeem-code-meta" style={{ marginBottom: 4 }}>
                  <span className="redeem-code-mono">{editingRow.code}</span>
                  <span className="badge">{editingRow.usedSlots}/{editingRow.maxSlots} slot</span>
                </div>

                <div className="redeem-modal-grid">
                  <div className="field">
                    <label htmlFor="edit-redeem-duration-select">
                      {isEn ? "Reward duration" : "Thời gian duy trì"}
                    </label>
                    <select
                      id="edit-redeem-duration-select"
                      value={editDurationKey}
                      onChange={(event) => setEditDurationKey(event.target.value as RedeemDurationKey)}
                    >
                      {REDEEM_DURATION_OPTIONS.map((opt) => (
                        <option key={opt.key} value={opt.key}>
                          {isEn ? opt.labelEn : opt.labelVi}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="edit-redeem-expiry-select">
                      {isEn ? "Code expiration" : "Thời gian hết hạn"}
                    </label>
                    <select
                      id="edit-redeem-expiry-select"
                      value={editExpiryMode}
                      onChange={(event) => setEditExpiryMode(event.target.value as "keep" | RedeemExpiryKey)}
                    >
                      <option value="keep">
                        {isEn
                          ? `Keep current (${formatExpiryDisplay(editingRow.expiresAtMs)})`
                          : `Giữ nguyên (${formatExpiryDisplay(editingRow.expiresAtMs)})`}
                      </option>
                      {REDEEM_EXPIRY_OPTIONS.map((opt) => (
                        <option key={opt.key} value={opt.key}>
                          {isEn ? `Reset from now: ${opt.labelEn}` : `Đặt lại từ bây giờ: ${opt.labelVi}`}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="redeem-modal-grid">
                  <div className="field">
                    <label htmlFor="edit-redeem-slots-input">
                      {isEn ? `Slots (min ${Math.max(1, editingRow.usedSlots)})` : `Số slot (tối thiểu ${Math.max(1, editingRow.usedSlots)})`}
                    </label>
                    <input
                      id="edit-redeem-slots-input"
                      type="number"
                      min={Math.max(1, editingRow.usedSlots)}
                      max={100000}
                      step={1}
                      value={editSlots}
                      onChange={(event) => setEditSlots(event.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="edit-redeem-status-select">
                      {isEn ? "Status" : "Trạng thái"}
                    </label>
                    <select
                      id="edit-redeem-status-select"
                      value={editActive ? "active" : "paused"}
                      onChange={(event) => setEditActive(event.target.value === "active")}
                    >
                      <option value="active">{isEn ? "Active" : "Đang hoạt động"}</option>
                      <option value="paused">{isEn ? "Paused" : "Tạm ngưng"}</option>
                    </select>
                  </div>
                </div>

                <div className="toolbar" style={{ justifyContent: "flex-end", marginTop: 6 }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={redeemSaving}
                    onClick={cancelEditRedeemCode}
                  >
                    {isEn ? "Back" : "Quay lại"}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={redeemSaving}>
                    <Check size={15} aria-hidden="true" />
                    {redeemSaving ? (isEn ? "Saving..." : "Đang lưu...") : (isEn ? "Save changes" : "Lưu thay đổi")}
                  </button>
                </div>
              </form>
            );
          })() : redeemCodes.length === 0 ? (
            <EmptyState
              icon={TicketPlus}
              title={isEn ? "No redeem codes yet" : "Chưa có mã code nào"}
              description={isEn ? "Switch to Create code to add your first code." : "Chuyển sang mục Tạo code để tạo mã đầu tiên."}
            />
          ) : (
            <div className="grid" style={{ gap: 12 }}>
              {redeemError && <div className="alert" role="alert">{redeemError}</div>}
              {redeemCodes.map((row) => {
                const expired = isRedeemCodeExpired(row.expiresAtMs);
                const full = row.usedSlots >= row.maxSlots;
                const durationOpt = getRedeemDurationOption(row.durationKey);
                const statusLabel = !row.active
                  ? { text: isEn ? "Paused" : "Tạm ngưng", tone: "badge-amber" }
                  : expired
                    ? { text: isEn ? "Expired" : "Đã hết hạn", tone: "badge-red" }
                    : full
                      ? { text: isEn ? "Full" : "Hết slot", tone: "badge-red" }
                      : { text: isEn ? "Active" : "Đang hoạt động", tone: "badge-green" };
                return (
                  <article className="card item-card" key={`code-${row.id}`} style={{ boxShadow: "none" }}>
                    <div className="redeem-code-meta">
                      <span className="redeem-code-mono">{row.code}</span>
                      <span className={`badge ${statusLabel.tone}`}>{statusLabel.text}</span>
                      <span className="badge tool-premium-badge">
                        {isEn ? (durationOpt?.labelEn || row.durationKey) : (durationOpt?.labelVi || row.durationKey)}
                      </span>
                      <span className="badge">
                        {row.usedSlots}/{row.maxSlots} slot
                      </span>
                    </div>
                    <p className="muted" style={{ margin: "8px 0 0", fontSize: 12 }}>
                      {isEn ? "Code expires:" : "Hạn sử dụng code:"} <strong>{formatExpiryDisplay(row.expiresAtMs)}</strong>
                    </p>
                    <div className="toolbar" style={{ marginTop: 10, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => void copyCode(row.code)}
                      >
                        {copiedCodeId === row.code ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                        {copiedCodeId === row.code ? (isEn ? "Copied" : "Đã chép") : (isEn ? "Copy" : "Chép mã")}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={busy === `code:${row.id}`}
                        onClick={() => startEditRedeemCode(row)}
                      >
                        <Pencil size={14} aria-hidden="true" />
                        {isEn ? "Edit" : "Chỉnh sửa"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={busy === `code:${row.id}`}
                        onClick={() => void toggleRedeemCodeActive(row)}
                      >
                        {row.active ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                        {row.active ? (isEn ? "Pause" : "Tạm ngưng") : (isEn ? "Enable" : "Bật lại")}
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={busy === `code:${row.id}`}
                        onClick={() => setPendingDeleteCode(row)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        {isEn ? "Delete" : "Xóa"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    )}
    <ConfirmModal
      open={Boolean(pendingDeleteCode)}
      eyebrow="REDEEM CODE"
      title={isEn ? "Delete redeem code?" : "Xóa mã redeem code?"}
      description={
        pendingDeleteCode
          ? (isEn
              ? `Code "${pendingDeleteCode.code}" will be permanently removed and can no longer be redeemed.`
              : `Mã "${pendingDeleteCode.code}" sẽ bị xóa khỏi danh sách và không thể nhập nhận thưởng được nữa.`)
          : ""
      }
      confirmLabel={isEn ? "Delete code" : "Xác nhận xóa"}
      cancelLabel={isEn ? "Cancel" : "Hủy"}
      tone="danger"
      busy={Boolean(pendingDeleteCode && busy === `code:${pendingDeleteCode.id}`)}
      onClose={() => setPendingDeleteCode(null)}
      onConfirm={async () => {
        if (pendingDeleteCode) {
          await deleteRedeemCode(pendingDeleteCode);
        }
      }}
    />
  </>;
}

