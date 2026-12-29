"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { EmailAuthProvider, reauthenticateWithCredential, signOut, updatePassword } from "firebase/auth";
import { Timestamp, doc, getDoc, runTransaction, serverTimestamp, setDoc, writeBatch } from "firebase/firestore";
import {
  Bell, BookOpen, Check, ChevronRight, Eye, EyeOff, Globe2, HelpCircle, KeyRound,
  Languages, LogOut, Monitor, Moon, Palette, ShieldCheck, SlidersHorizontal,
  Sun, Ticket, Trash2, UserRound, Users, Zap,
} from "lucide-react";
import { auth, db } from "@/lib/firebase/client";
import {
  ClientClaimConflictError,
  MemberAccountGateError,
  ensureVerifiedMemberActor,
} from "@/lib/firebase/onboarding";
import {
  VERIFICATION_STATUS,
  isFallbackStudentId,
  isOfficialStudentVerifiedStatus,
  maskStudentId,
} from "@/lib/firebase/onboarding-helpers.mjs";
import { classifyDeletionRequestState } from "@/lib/account-deletion.mjs";
import { useApp } from "@/components/providers/app-provider";
import { PageHeading } from "@/components/ui/page-heading";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";
import { isPermissionDeniedError } from "@/lib/firebase/onboarding-helpers.mjs";
import {
  REDEEM_CODE_MAX_LENGTH,
  computeGrantedPremiumExpiresAtMs,
  getRedeemDurationOption,
  isRedeemCodeExpired,
  isValidRedeemCode,
  normalizeRedeemCodeInput,
  toMillisOrNull,
} from "@/lib/redeem-code.mjs";

const sections = ["account", "experience", "redeem", "support"] as const;

function SettingRow({ icon, title, description, control }: { icon: ReactNode; title: string; description: string; control: ReactNode }) {
  return <div className="settings-row"><div className="settings-row-icon" aria-hidden="true">{icon}</div><div className="settings-row-copy"><strong>{title}</strong><p>{description}</p></div><div className="settings-row-control">{control}</div></div>;
}

function Toggle({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-label={label} aria-checked={checked} disabled={disabled} className={`settings-switch ${checked ? "is-on" : ""}`} onClick={() => onChange(!checked)}><span/></button>;
}
type Section = typeof sections[number];
type ProfileVisibility = "members" | "private";

export default function SettingsPage() {
  const router = useRouter();
  const { user, accountReady, memberId, avatarUrl, theme, locale, preferences, setTheme, setLocale, updatePreferences } = useApp();
  const [brokenAvatarUrl, setBrokenAvatarUrl] = useState<string | null>(null);
  const showAvatarImage = Boolean(user && avatarUrl && brokenAvatarUrl !== avatarUrl);
  const isEn = locale === "en";
  const isEnRef = useRef(isEn);
  useEffect(() => { isEnRef.current = isEn; }, [isEn]);
  const [section, setSection] = useState<Section>("account");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [forcePasswordChange, setForcePasswordChange] = useState(false);
  const [completionPending, setCompletionPending] = useState(false);
  const [profileVisibility, setProfileVisibility] = useState<ProfileVisibility>("members");
  const [privacyLoaded, setPrivacyLoaded] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState<string>("");
  const [studentVerified, setStudentVerified] = useState(false);
  const [studentIdSummary, setStudentIdSummary] = useState<string>("");
  const [deletionPhrase, setDeletionPhrase] = useState("");
  const [deletionRequestStatus, setDeletionRequestStatus] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<"revoke" | "delete" | null>(null);
  const [reauthPassword, setReauthPassword] = useState("");
  const [reauthError, setReauthError] = useState("");
  const [showReauthPassword, setShowReauthPassword] = useState(false);
  const [redeemInput, setRedeemInput] = useState("");
  const [redeemBusy, setRedeemBusy] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadAccountSettings() {
      await Promise.resolve();
      if (!accountReady) return;
      if (!user || !user.emailVerified || !db) {
        if (active) setPrivacyLoaded(true);
        return;
      }
      try {
        const [snap, privateSnap, deletionSnap] = await Promise.all([
          getDoc(doc(db, "users", user.uid)),
          getDoc(doc(db, "privateUsers", user.uid)),
          getDoc(doc(db, "accountDeletionRequests", user.uid)).catch(() => null),
        ]);
        if (active && snap.exists()) {
          setProfileVisibility(snap.data().profileVisibility === "private" ? "private" : "members");
          if (snap.data().studentVerified === true) setStudentVerified(true);
        }
        if (active && privateSnap.exists()) {
          const pData = privateSnap.data();
          const vStatus = typeof pData.verificationStatus === "string" ? pData.verificationStatus : "";
          setVerificationStatus(vStatus);
          if (isOfficialStudentVerifiedStatus(vStatus)) setStudentVerified(true);
          const rawStudentId = typeof pData.studentId === "string" ? pData.studentId.trim() : "";
          if (rawStudentId.length >= 5 && !isFallbackStudentId(rawStudentId)) {
            setStudentIdSummary(maskStudentId(rawStudentId));
          }
        }
        if (active) {
          if (deletionSnap?.exists()) {
            const rawStatus = deletionSnap.data()?.status;
            setDeletionRequestStatus(typeof rawStatus === "string" ? rawStatus.trim().toLowerCase() : "unknown");
          } else if (deletionSnap) {
            setDeletionRequestStatus(null);
          }
        }
      } catch {
        if (active) setFeedback({ kind: "error", text: isEnRef.current ? "Could not load privacy settings." : "Không thể tải cài đặt quyền riêng tư." });
      } finally { if (active) setPrivacyLoaded(true); }
    }
    void loadAccountSettings();
    return () => { active = false; };
  }, [user, accountReady]);

  useEffect(() => {
    let active = true;
    async function checkForcedChange() {
      const current = auth?.currentUser;
      if (!current) return;
      try {
        const result = await current.getIdTokenResult(true);
        const required = result.claims.mustChangePassword === true;
        if (active) setForcePasswordChange(required || new URLSearchParams(window.location.search).get("forcePasswordChange") === "1");
      } catch { /* Normal account settings remain available. */ }
    }
    void checkForcedChange();
    return () => { active = false; };
  }, [user]);

  const providerIds = user?.providerData.map(item => item.providerId) || [];
  const hasPasswordProvider = providerIds.includes("password");
  const providerNames = providerIds.includes("google.com") && hasPasswordProvider
    ? (isEn ? "Google + Email/password" : "Google + Email/mật khẩu")
    : providerIds.includes("google.com") ? "Google"
      : hasPasswordProvider ? (isEn ? "Email and password" : "Email và mật khẩu")
        : (isEn ? "Unknown provider" : "Không xác định");

  function notify(kind: "success" | "error", text: string) { setFeedback({ kind, text }); }

  async function finishForcedChange() {
    if (!auth?.currentUser) return;
    if (!(await isFirebaseAdminAvailable())) {
      throw new Error(
        isEn
          ? "Security claim confirmation requires server Admin credentials."
          : "Xác nhận đổi mật khẩu khởi tạo cần cấu hình Firebase Admin trên máy chủ.",
      );
    }
    const token = await auth.currentUser.getIdToken(true);
    const response = await fetch("/api/account/complete-password-change", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    if (response.status === 503) {
      throw new Error(
        isEn
          ? "Security claim confirmation requires server Admin credentials."
          : "Xác nhận đổi mật khẩu khởi tạo cần cấu hình Firebase Admin trên máy chủ.",
      );
    }
    if (!response.ok) throw new Error(isEn ? "New password has not been confirmed on Firebase." : "Mật khẩu mới chưa được xác nhận trên Firebase.");
    await auth.currentUser.getIdToken(true);
    setForcePasswordChange(false);
    setCompletionPending(false);
    window.history.replaceState({}, "", "/settings");
  }

  async function changePassword() {
    if (!auth?.currentUser || password.length < 10 || password !== confirmPassword) {
      notify("error", password.length < 10 ? (isEn ? "Password must be at least 10 characters." : "Mật khẩu cần ít nhất 10 ký tự.") : (isEn ? "Passwords do not match." : "Hai mật khẩu không khớp."));
      return;
    }
    setBusy(true);
    let updated = false;
    try {
      await updatePassword(auth.currentUser, password);
      updated = true;
      setPassword(""); setConfirmPassword("");
      if (forcePasswordChange) { setCompletionPending(true); await finishForcedChange(); }
      notify("success", isEn ? "Password updated." : "Đã cập nhật mật khẩu.");
    } catch {
      notify("error", updated ? (isEn ? "Password changed, but the security confirmation is pending. Retry the confirmation." : "Mật khẩu đã đổi, nhưng bước xác nhận bảo mật còn chờ. Hãy thử hoàn tất lại.") : (isEn ? "Could not update password. Sign in again if your session is old." : "Không thể đổi mật khẩu. Nếu phiên đăng nhập đã cũ, hãy đăng nhập lại rồi thử."));
    } finally { setBusy(false); }
  }

  async function saveVisibility(value: ProfileVisibility) {
    if (!user || !db) return;
    setBusy(true); setFeedback(null);
    try {
      const actor = await ensureVerifiedMemberActor(db, user, isEn, { requireMemberId: false });
      const targetMemberId = memberId || actor.memberId;
      const batch = writeBatch(db);
      batch.update(doc(db, "users", user.uid), { profileVisibility: value, updatedAt: serverTimestamp() });
      if (/^[0-9]{6}$/.test(targetMemberId) && targetMemberId !== "000000") {
        const publicSnap = await getDoc(doc(db, "publicProfiles", targetMemberId)).catch(() => null);
        if (publicSnap?.exists() && publicSnap.data()?.uid === user.uid) {
          batch.update(doc(db, "publicProfiles", targetMemberId), { profileVisibility: value, updatedAt: serverTimestamp() });
        }
      }
      await batch.commit();
      setProfileVisibility(value);
      notify("success", isEn ? "Profile visibility updated." : "Đã cập nhật chế độ hiển thị hồ sơ.");
    } catch (err) {
      notify(
        "error",
        err instanceof MemberAccountGateError || err instanceof ClientClaimConflictError
          ? err.message
          : (isEn ? "Unable to update profile visibility." : "Không thể cập nhật chế độ hiển thị hồ sơ."),
      );
    } finally { setBusy(false); }
  }

  async function togglePref(key: "notifyLikes" | "notifyComments" | "notifyFollows" | "notifyAnnouncements" | "reducedMotion" | "compactMode", value: boolean) {
    setFeedback(null);
    try { await updatePreferences({ [key]: value }); notify("success", isEn ? "Preference saved." : "Đã lưu tùy chọn."); }
    catch { notify("error", isEn ? "Could not save this preference. Your previous value was restored." : "Không thể lưu tùy chọn. Giá trị trước đó đã được khôi phục."); }
  }

  async function verifyCurrentPasswordIfNeeded(): Promise<boolean> {
    if (!hasPasswordProvider) return true;
    const current = auth?.currentUser;
    if (!current || !current.email) {
      setReauthError(isEn ? "Session expired. Please sign in again." : "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
      return false;
    }
    if (!reauthPassword) {
      setReauthError(isEn ? "Please enter your current password to confirm." : "Vui lòng nhập mật khẩu hiện tại để xác nhận.");
      return false;
    }
    try {
      const credential = EmailAuthProvider.credential(current.email, reauthPassword);
      await reauthenticateWithCredential(current, credential);
      return true;
    } catch (err) {
      const code = typeof err === "object" && err && "code" in err ? String((err as { code?: unknown }).code || "") : "";
      if (code === "auth/too-many-requests") {
        setReauthError(isEn ? "Too many failed attempts. Please wait and try again." : "Bạn nhập sai quá nhiều lần. Vui lòng chờ một lát rồi thử lại.");
      } else {
        setReauthError(isEn ? "Incorrect password. Please try again." : "Mật khẩu không chính xác. Vui lòng kiểm tra lại.");
      }
      return false;
    }
  }

  function closeConfirmModal() {
    if (busy) return;
    setConfirmAction(null);
    setReauthPassword("");
    setReauthError("");
    setShowReauthPassword(false);
  }

  function revokeSessions() {
    if (!user || !auth) return;
    setReauthPassword("");
    setReauthError("");
    setShowReauthPassword(false);
    setConfirmAction("revoke");
  }

  async function executeRevokeSessions() {
    if (!user || !auth) return;
    setBusy(true);
    setReauthError("");
    let closeAfter = true;
    try {
      const verified = await verifyCurrentPasswordIfNeeded();
      if (!verified) {
        closeAfter = false;
        return;
      }
      if (!(await isFirebaseAdminAvailable())) {
        notify("error", isEn ? "Revoking sessions on other devices requires server Admin credentials. Signing out of this device works immediately below." : "Thu hồi phiên trên thiết bị khác cần cấu hình máy chủ Admin. Bạn có thể đăng xuất trực tiếp khỏi thiết bị này.");
        return;
      }
      const token = await user.getIdToken();
      const response = await fetch("/api/account/sessions/revoke", { method: "POST", headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      if (response.status === 503) {
        notify("error", isEn ? "Revoking sessions on other devices requires server Admin credentials. Signing out of this device works immediately below." : "Thu hồi phiên trên thiết bị khác cần cấu hình máy chủ Admin. Bạn có thể đăng xuất trực tiếp khỏi thiết bị này.");
        return;
      }
      if (!response.ok) throw new Error("revoke failed");
      await signOut(auth);
      router.replace("/login");
    } catch { notify("error", isEn ? "Could not revoke active sessions." : "Không thể thu hồi phiên đăng nhập."); }
    finally {
      setBusy(false);
      if (closeAfter) {
        setConfirmAction(null);
        setReauthPassword("");
        setReauthError("");
        setShowReauthPassword(false);
      }
    }
  }

  const deletionClassification = classifyDeletionRequestState(
    deletionRequestStatus !== null,
    deletionRequestStatus,
  );
  const deletionRequestActive = deletionRequestStatus !== null && !deletionClassification.canSubmit;

  function deletionNoticeForActive(status: string | null): string {
    if (status === "approved" || status === "processing") {
      return isEn
        ? "Your account deletion request has already been approved and is currently queued or being processed."
        : "Yêu cầu xóa tài khoản của bạn đã được duyệt và đang chờ hoặc trong quá trình xử lý.";
    }
    if (status === "reviewing") {
      return isEn
        ? "Your account deletion request is currently under administrator review."
        : "Yêu cầu xóa tài khoản của bạn hiện đang được quản trị viên xem xét.";
    }
    return isEn
      ? "Your deletion request is already recorded and awaiting administrator review."
      : "Yêu cầu xóa tài khoản của bạn đã được ghi nhận và đang chờ quản trị viên xem xét.";
  }

  function requestDeletion() {
    if (!user || deletionPhrase !== "DELETE MY ACCOUNT" || deletionRequestActive) return;
    setReauthPassword("");
    setReauthError("");
    setShowReauthPassword(false);
    setConfirmAction("delete");
  }

  async function executeRequestDeletion() {
    if (!user || deletionPhrase !== "DELETE MY ACCOUNT") return;
    setBusy(true);
    setReauthError("");
    let closeAfter = true;
    try {
      const verified = await verifyCurrentPasswordIfNeeded();
      if (!verified) {
        closeAfter = false;
        return;
      }
      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      if (useServerApi) {
        const token = await user.getIdToken();
        response = await fetch("/api/account/deletion-request", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ confirmation: deletionPhrase }), cache: "no-store" });
      }
      if ((!response || response.status === 503) && db) {
        const existingSnap = await getDoc(doc(db, "accountDeletionRequests", user.uid));
        const existingStatus = existingSnap.exists() ? existingSnap.data()?.status : null;
        const classification = classifyDeletionRequestState(existingSnap.exists(), existingStatus);
        if (classification.category === "active_review" || classification.category === "active_processing") {
          setDeletionRequestStatus(classification.status);
          setDeletionPhrase("");
          notify("success", deletionNoticeForActive(classification.status));
          return;
        }
        if (classification.category === "unknown") {
          setDeletionRequestStatus(classification.status || "unknown");
          notify("error", isEn ? "Current deletion request status cannot be overwritten automatically. Please contact an administrator." : "Trạng thái yêu cầu xóa tài khoản hiện tại không hợp lệ để tự gửi lại. Vui lòng liên hệ quản trị viên.");
          return;
        }
        await setDoc(doc(db, "accountDeletionRequests", user.uid), {
          uid: user.uid,
          email: user.email || "",
          status: "pending",
          createdAt: serverTimestamp(),
        });
        setDeletionRequestStatus("pending");
        setDeletionPhrase("");
        notify(
          "success",
          classification.category === "resubmittable"
            ? (isEn ? "Your new deletion request was resubmitted for administrator review." : "Đã gửi lại yêu cầu xóa tài khoản để quản trị viên xem xét.")
            : (isEn ? "Your request was received for administrator review." : "Đã nhận yêu cầu. Quản trị viên sẽ xem xét trước khi xử lý."),
        );
        return;
      }
      if (!response) throw new Error("request failed");
      const data = (await response.json().catch(() => null)) as { alreadyRequested?: boolean; status?: string; message?: string } | null;
      if (response.status === 409) {
        if (typeof data?.status === "string") setDeletionRequestStatus(data.status);
        notify("error", data?.message || (isEn ? "Could not resubmit deletion request in its current state." : "Không thể gửi lại yêu cầu xóa ở trạng thái hiện tại."));
        return;
      }
      if (!response.ok) throw new Error(data?.message || "request failed");
      const nextStatus = typeof data?.status === "string" ? data.status : "pending";
      setDeletionRequestStatus(nextStatus);
      setDeletionPhrase("");
      notify(
        "success",
        data?.alreadyRequested
          ? deletionNoticeForActive(nextStatus)
          : (isEn ? "Your request was received for administrator review." : "Đã nhận yêu cầu. Quản trị viên sẽ xem xét trước khi xử lý."),
      );
    } catch { notify("error", isEn ? "Could not submit the deletion request." : "Không thể gửi yêu cầu xóa tài khoản."); }
    finally {
      setBusy(false);
      if (closeAfter) {
        setConfirmAction(null);
        setReauthPassword("");
        setReauthError("");
        setShowReauthPassword(false);
      }
    }
  }

  async function handleRedeemCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || redeemBusy) return;
    setFeedback(null);
    const code = normalizeRedeemCodeInput(redeemInput);
    if (!isValidRedeemCode(code)) {
      notify(
        "error",
        isEn
          ? `Please enter a valid code (1-${REDEEM_CODE_MAX_LENGTH} characters: A-Z, 0-9, '-' or '_').`
          : `Vui lòng nhập mã code hợp lệ (1–${REDEEM_CODE_MAX_LENGTH} ký tự: chữ A-Z, số 0-9, '-' hoặc '_').`,
      );
      return;
    }

    setRedeemBusy(true);
    try {
      const showRedeemError = (errCode?: string, fallbackMessage?: string) => {
        switch (errCode) {
          case "CODE_UNAVAILABLE":
            notify("error", isEn ? "Invalid, expired, or fully used redeem code." : "Mã code không hợp lệ, đã hết hạn hoặc đã hết lượt sử dụng.");
            break;
          case "ALREADY_REDEEMED":
            notify("error", isEn ? "You have already redeemed this code." : "Bạn đã nhập mã code này rồi và không thể nhập lại.");
            break;
          case "ALREADY_UNLIMITED":
            notify("error", isEn ? "Your account already has unlimited Premium." : "Tài khoản của bạn đã có Premium không giới hạn.");
            break;
          case "USER_SUSPENDED":
            notify("error", isEn ? "Suspended accounts cannot redeem codes." : "Tài khoản đang bị tạm khóa nên không thể nhập mã.");
            break;
          case "USER_INACTIVE":
            notify("error", isEn ? "Your account is not active yet. Please refresh and try again." : "Tài khoản chưa được kích hoạt đầy đủ. Vui lòng tải lại trang và thử lại.");
            break;
          case "USER_MISSING":
            notify("error", isEn ? "Account profile not found. Please sign in again." : "Không tìm thấy hồ sơ tài khoản. Vui lòng đăng nhập lại.");
            break;
          default:
            notify(
              "error",
              fallbackMessage || (isEn ? "Could not redeem this code. Please try again." : "Không thể xử lý mã code lúc này. Vui lòng thử lại."),
            );
        }
      };

      const useServerApi = await isFirebaseAdminAvailable();
      let response: Response | null = null;
      let data: {
        ok?: boolean;
        code?: string;
        message?: string;
        durationKey?: string;
        grantedExpiresAtMs?: number | null;
      } = {};

      if (useServerApi) {
        const idToken = await user.getIdToken();
        response = await fetch("/api/account/redeem", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ code }),
          cache: "no-store",
        });
        data = (await response.json().catch(() => ({}))) as typeof data;
      }

      if (response && response.status !== 503 && (!response.ok || !data.ok)) {
        if (response.status === 429) {
          notify(
            "error",
            isEn
              ? "Too many attempts. Please wait a few minutes and try again."
              : (data.message || "Bạn đã thử nhập mã quá nhiều lần. Vui lòng chờ ít phút rồi thử lại."),
          );
          return;
        }
        showRedeemError(data.code, data.message);
        return;
      }

      if (!response || response.status === 503) {
        if (!db) {
          showRedeemError(
            "SERVICE_UNAVAILABLE",
            isEn ? "Code redemption service is temporarily unavailable." : "Dịch vụ đổi mã tạm thời chưa khả dụng. Vui lòng thử lại sau.",
          );
          return;
        }
        const database = db;
        const actor = await ensureVerifiedMemberActor(database, user, isEn, { requireMemberId: false });
        const clientOutcome = await runTransaction(database, async (tx) => {
          const codeRef = doc(database, "redeemCodes", code);
          const redemptionRef = doc(database, "redeemCodes", code, "redemptions", user.uid);
          const userRef = doc(database, "users", user.uid);

          const [codeSnap, redemptionSnap, userSnap] = await Promise.all([
            tx.get(codeRef),
            tx.get(redemptionRef),
            tx.get(userRef),
          ]);

          if (!userSnap.exists()) {
            return { ok: false as const, errorCode: "USER_MISSING" };
          }
          const userData = userSnap.data();
          if (userData.status === "suspended") {
            return { ok: false as const, errorCode: "USER_SUSPENDED" };
          }
          if (userData.status !== "active") {
            return { ok: false as const, errorCode: "USER_INACTIVE" };
          }
          if (!codeSnap.exists()) {
            return { ok: false as const, errorCode: "CODE_UNAVAILABLE" };
          }
          const codeData = codeSnap.data();
          if (codeData.active !== true || isRedeemCodeExpired(codeData.expiresAt)) {
            return { ok: false as const, errorCode: "CODE_UNAVAILABLE" };
          }
          if (redemptionSnap.exists()) {
            return { ok: false as const, errorCode: "ALREADY_REDEEMED" };
          }

          const usedSlots = Number(codeData.usedSlots);
          const maxSlots = Number(codeData.maxSlots);
          if (!Number.isInteger(usedSlots) || !Number.isInteger(maxSlots) || usedSlots < 0 || usedSlots >= maxSlots) {
            return { ok: false as const, errorCode: "CODE_UNAVAILABLE" };
          }

          const currentExpMs = toMillisOrNull(userData.premiumExpiresAt);
          if (userData.rank === "premium" && currentExpMs === null) {
            return { ok: false as const, errorCode: "ALREADY_UNLIMITED" };
          }

          const durationSeconds = typeof codeData.durationSeconds === "number" ? codeData.durationSeconds : null;
          const durationKey = typeof codeData.durationKey === "string" ? codeData.durationKey : "unlimited";
          const grantedExpiresAtMs = computeGrantedPremiumExpiresAtMs({
            currentRank: userData.rank,
            currentExpiresAt: userData.premiumExpiresAt,
            durationSeconds,
          });
          const grantedExpiresAtVal = grantedExpiresAtMs === null ? null : Timestamp.fromMillis(grantedExpiresAtMs);

          const effectiveMemberId =
            typeof userData.memberId === "string" && /^\d{6}$/.test(userData.memberId) && userData.memberId !== "000000"
              ? userData.memberId
              : actor.memberId;
          const publicRef = /^\d{6}$/.test(effectiveMemberId) && effectiveMemberId !== "000000"
            ? doc(database, "publicProfiles", effectiveMemberId)
            : null;
          const publicSnap = publicRef ? await tx.get(publicRef) : null;

          const now = serverTimestamp();
          tx.set(redemptionRef, {
            uid: user.uid,
            code,
            durationKey,
            durationSeconds,
            grantedExpiresAt: grantedExpiresAtVal,
            redeemedAt: now,
          });
          tx.update(codeRef, {
            usedSlots: usedSlots + 1,
            updatedAt: now,
          });
          tx.update(userRef, {
            rank: "premium",
            premiumExpiresAt: grantedExpiresAtVal,
            lastRedeemedCode: code,
            updatedAt: now,
          });
          if (publicRef && publicSnap?.exists() && publicSnap.data()?.uid === user.uid) {
            tx.update(publicRef, {
              rank: "premium",
              updatedAt: now,
            });
          }

          return { ok: true as const, durationKey, grantedExpiresAtMs };
        });

        if (!clientOutcome.ok) {
          showRedeemError(clientOutcome.errorCode);
          return;
        }
        data = {
          ok: true,
          durationKey: clientOutcome.durationKey,
          grantedExpiresAtMs: clientOutcome.grantedExpiresAtMs,
        };
      }

      setRedeemInput("");
      const durationKey = typeof data.durationKey === "string" ? data.durationKey : "unlimited";
      const grantedExpiresAtMs = typeof data.grantedExpiresAtMs === "number" ? data.grantedExpiresAtMs : null;
      const durationOpt = getRedeemDurationOption(durationKey);
      const durationLabel = isEn
        ? (durationOpt?.labelEn || durationKey)
        : (durationOpt?.labelVi || durationKey);
      if (grantedExpiresAtMs === null) {
        notify(
          "success",
          isEn
            ? `Redeemed successfully! You unlocked unlimited STP Premium.`
            : `Nhận thưởng thành công! Tài khoản của bạn đã được nâng cấp Premium không giới hạn.`,
        );
      } else {
        const expText = new Date(grantedExpiresAtMs).toLocaleString(isEn ? "en-US" : "vi-VN", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
        notify(
          "success",
          isEn
            ? `Redeemed successfully! Added ${durationLabel} of Premium (valid until ${expText}).`
            : `Nhận thưởng thành công! Đã cộng thêm ${durationLabel} Premium (hiệu lực đến ${expText}).`,
        );
      }
    } catch (err) {
      if (err instanceof MemberAccountGateError || err instanceof ClientClaimConflictError) {
        notify("error", err.message);
      } else {
        notify(
          "error",
          isPermissionDeniedError(err)
            ? (isEn ? "Cannot redeem this code right now. Verify your email and try again." : "Không thể nhận thưởng mã này. Hãy đảm bảo email đã xác minh và thử lại.")
            : (isEn ? "Could not redeem this code. Please try again." : "Không thể xử lý mã code lúc này. Vui lòng thử lại."),
        );
      }
    } finally {
      setRedeemBusy(false);
    }
  }

  async function logout() { if (auth) await signOut(auth); router.replace("/login"); }

  const labels: Record<Section, string> = isEn ? {
    account: "Account", experience: "Experience", redeem: "Redeem code", support: "Help & about",
  } : {
    account: "Tài khoản", experience: "Trải nghiệm", redeem: "Redeem code", support: "Hỗ trợ & thông tin",
  };
  const descriptions: Record<Section, string> = isEn ? {
    account: "Manage your identity and sign-in methods.", experience: "Personalize appearance, language, notifications, privacy and reading comfort.", redeem: "Enter a redeem code to claim your reward.", support: "Policies, help and project information.",
  } : {
    account: "Quản lý thông tin tài khoản và phương thức đăng nhập.", experience: "Tùy chỉnh giao diện, ngôn ngữ, thông báo, quyền riêng tư và khả năng đọc.", redeem: "Nhập mã code để nhận thưởng.", support: "Chính sách, trợ giúp và thông tin dự án.",
  };

  return <>
    <PageHeading eyebrow="PREFERENCES" title={isEn ? "Settings" : "Cài đặt"} description={isEn ? "One place to manage your STP account and experience." : "Quản lý tài khoản và trải nghiệm STP tại một nơi."} />
    <div className="settings-layout">
      <aside className="card settings-nav" aria-label={isEn ? "Settings categories" : "Danh mục cài đặt"}>
        {sections.map(key => <button type="button" key={key} aria-current={section === key ? "true" : undefined} className={`settings-nav-item ${section === key ? "active" : ""}`} onClick={() => { setSection(key); setFeedback(null); }}><span>{labels[key]}</span><ChevronRight size={15} aria-hidden="true"/></button>)}
      </aside>
      <section className="card settings-content">
        <div className="settings-section-heading"><div><span className="eyebrow">STP SETTINGS</span><h2>{labels[section]}</h2><p>{descriptions[section]}</p></div></div>
        {feedback && <div className={`alert ${feedback.kind === "success" ? "success" : ""}`} role="status">{feedback.text}</div>}

        {section === "account" && <div className="settings-group-stack">
          {forcePasswordChange && <div className="notice"><strong>{isEn ? "Security required:" : "Yêu cầu bảo mật:"}</strong> {isEn ? "Change your initial password before continuing." : "Bạn cần đổi mật khẩu khởi tạo trước khi tiếp tục."}</div>}
          <div className="settings-account-card"><div className="settings-account-avatar" aria-hidden="true">{showAvatarImage ? <Image src={avatarUrl!} alt="" width={48} height={48} unoptimized className="avatar-image" onError={() => setBrokenAvatarUrl(avatarUrl)} /> : <UserRound size={23}/>}</div><div className="settings-row-copy"><strong>{user?.displayName || (isEn ? "STP member" : "Thành viên STP")}</strong><p>{user?.email || (isEn ? "Not signed in" : "Chưa đăng nhập")}</p><div className="settings-inline-meta"><span className={`badge ${user?.emailVerified ? "badge-green" : "badge-red"}`}>{user?.emailVerified ? (isEn ? "Email verified" : "Email đã xác minh") : (isEn ? "Email not verified" : "Email chưa xác minh")}</span><span className={`badge ${studentVerified ? "badge-green" : ""}`}>{studentVerified ? (isEn ? "Verified student" : "Đã xác minh sinh viên") : verificationStatus === VERIFICATION_STATUS.PENDING_REVIEW ? (isEn ? "Student ID pending review" : "MSSV chờ xác minh") : (isEn ? "Community member" : "Thành viên cộng đồng")}</span><span className="badge">{providerNames}</span></div></div></div>
          <div className="settings-info-grid"><div><span>{isEn ? "Member ID" : "Mã thành viên"}</span><strong>{memberId ? `#${memberId}` : "—"}</strong></div><div><span>UID</span><strong className="settings-mono">{user?.uid || "—"}</strong></div><div><span>{isEn ? "Student ID" : "Mã sinh viên"}</span><strong>{studentIdSummary || (isEn ? "Not declared" : "Chưa khai báo")}</strong></div></div>
          {studentVerified && <div className="settings-note"><ShieldCheck size={17} aria-hidden="true"/><span>{isEn ? "Your student ID has been officially confirmed by an STP administrator." : "Mã sinh viên của bạn đã được quản trị viên STP đối chiếu và xác minh."}</span></div>}
          {hasPasswordProvider && <div className="settings-subsection"><h3><KeyRound size={17} aria-hidden="true"/>{isEn ? "Password" : "Mật khẩu"}</h3><div className="field"><label htmlFor="settings-new-password">{isEn ? "New password" : "Mật khẩu mới"}</label><div className="settings-password-field"><input id="settings-new-password" type={showPassword ? "text" : "password"} minLength={10} maxLength={64} value={password} onChange={event => setPassword(event.target.value)} placeholder={isEn ? "At least 10 characters" : "Tối thiểu 10 ký tự"} autoComplete="new-password"/><button type="button" aria-label={showPassword ? (isEn ? "Hide password" : "Ẩn mật khẩu") : (isEn ? "Show password" : "Hiện mật khẩu")} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff size={16} aria-hidden="true"/> : <Eye size={16} aria-hidden="true"/>}</button></div></div><div className="field"><label htmlFor="settings-confirm-password">{isEn ? "Confirm new password" : "Xác nhận mật khẩu mới"}</label><input id="settings-confirm-password" type={showPassword ? "text" : "password"} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} autoComplete="new-password"/></div><button type="button" className="btn btn-primary" disabled={busy || password.length < 10 || password !== confirmPassword} onClick={() => void changePassword()}>{isEn ? "Update password" : "Cập nhật mật khẩu"}</button>{completionPending && <button className="btn btn-outline" type="button" onClick={() => void finishForcedChange()}>{isEn ? "Retry security confirmation" : "Thử hoàn tất bước bảo mật"}</button>}</div>}
          <div className="settings-subsection"><h3><ShieldCheck size={17} aria-hidden="true"/>{isEn ? "Active sessions" : "Phiên đăng nhập"}</h3><p>{isEn ? "Sign out this account on all devices. You will need to sign in again here." : "Đăng xuất tài khoản trên tất cả thiết bị. Bạn sẽ cần đăng nhập lại trên thiết bị hiện tại."}</p><button type="button" className="btn btn-outline" disabled={busy} onClick={() => void revokeSessions()}><LogOut size={15} aria-hidden="true"/>{isEn ? "Sign out all devices" : "Đăng xuất mọi thiết bị"}</button></div>
          <div className="settings-danger-zone">
            <h3><Trash2 size={17} aria-hidden="true"/>{isEn ? "Delete account" : "Yêu cầu xóa tài khoản"}</h3>
            <p>{isEn ? "This submits a request for administrator review; it does not immediately erase your account or data." : "Thao tác này gửi yêu cầu để quản trị viên xem xét, chưa xóa ngay tài khoản hoặc dữ liệu."}</p>
            {deletionRequestStatus && (
              <div className="settings-note" style={{ marginBottom: 12 }}>
                <span className={`badge ${
                  deletionRequestStatus === "rejected" || deletionRequestStatus === "failed"
                    ? "badge-red"
                    : deletionRequestStatus === "approved" || deletionRequestStatus === "processing"
                      ? "badge-amber"
                      : "badge-blue"
                }`}>
                  {deletionRequestStatus === "pending"
                    ? (isEn ? "Pending review" : "Đang chờ xem xét")
                    : deletionRequestStatus === "reviewing"
                      ? (isEn ? "Under review" : "Đang xem xét")
                      : deletionRequestStatus === "approved"
                        ? (isEn ? "Approved" : "Đã duyệt")
                        : deletionRequestStatus === "processing"
                          ? (isEn ? "Processing" : "Đang xử lý")
                          : deletionRequestStatus === "rejected"
                            ? (isEn ? "Rejected" : "Đã bị từ chối")
                            : deletionRequestStatus === "failed"
                              ? (isEn ? "Failed" : "Xử lý thất bại")
                              : deletionRequestStatus}
                </span>
                <span>
                  {deletionClassification.category === "resubmittable"
                    ? (deletionRequestStatus === "rejected"
                      ? (isEn ? "Your previous request was rejected. You can submit a new request below." : "Yêu cầu trước đã bị từ chối. Bạn có thể gửi lại yêu cầu mới bên dưới.")
                      : (isEn ? "Your previous deletion job failed. You can submit a new request below." : "Tiến trình xóa trước đó gặp lỗi. Bạn có thể gửi lại yêu cầu bên dưới."))
                    : deletionClassification.category === "unknown"
                      ? (isEn ? "Deletion request has an unrecognized status. Please contact an administrator." : "Yêu cầu xóa tài khoản đang ở trạng thái không xác định. Vui lòng liên hệ quản trị viên.")
                      : deletionNoticeForActive(deletionRequestStatus)}
                </span>
              </div>
            )}
            <input value={deletionPhrase} disabled={busy || deletionRequestActive} onChange={event => setDeletionPhrase(event.target.value)} placeholder="DELETE MY ACCOUNT" aria-label={isEn ? "Confirmation phrase" : "Cụm từ xác nhận"}/>
            <button type="button" className="btn btn-danger" disabled={busy || deletionRequestActive || deletionPhrase !== "DELETE MY ACCOUNT"} onClick={() => void requestDeletion()}>
              {deletionClassification.category === "resubmittable"
                ? (isEn ? "Resubmit deletion request" : "Gửi lại yêu cầu xóa")
                : (isEn ? "Submit deletion request" : "Gửi yêu cầu xóa")}
            </button>
          </div>
          <button type="button" className="btn btn-outline" onClick={() => void logout()}><LogOut size={15} aria-hidden="true"/>{isEn ? "Sign out" : "Đăng xuất"}</button>
        </div>}

        {section === "experience" && <div className="settings-group-stack">
          <div className="settings-subsection"><h3><Palette size={17} aria-hidden="true"/>{isEn ? "Theme" : "Chủ đề"}</h3><div className="settings-choice-grid">{([{value:"light",label:isEn?"Light":"Sáng",icon:<Sun size={18} aria-hidden="true"/>},{value:"dark",label:isEn?"Dark":"Tối",icon:<Moon size={18} aria-hidden="true"/>},{value:"system",label:isEn?"System":"Theo hệ thống",icon:<Monitor size={18} aria-hidden="true"/>} ] as const).map(choice => <button type="button" key={choice.value} aria-pressed={theme === choice.value} className={`settings-choice ${theme === choice.value ? "selected" : ""}`} onClick={() => void setTheme(choice.value).catch(() => notify("error", isEn ? "Could not save theme." : "Không thể lưu giao diện."))}>{choice.icon}<span>{choice.label}</span>{theme === choice.value && <Check size={15} aria-hidden="true"/>}</button>)}</div></div>
          <div className="settings-subsection"><h3><Languages size={17} aria-hidden="true"/>{isEn ? "Language" : "Ngôn ngữ"}</h3><div className="settings-choice-grid"><button className={`settings-choice ${locale === "vi" ? "selected" : ""}`} type="button" aria-pressed={locale === "vi"} onClick={() => void setLocale("vi").catch(() => notify("error", isEn ? "Could not save language." : "Không thể lưu ngôn ngữ."))}><Globe2 size={18} aria-hidden="true"/><span>Tiếng Việt</span>{locale === "vi" && <Check size={15} aria-hidden="true"/>}</button><button className={`settings-choice ${locale === "en" ? "selected" : ""}`} type="button" aria-pressed={locale === "en"} onClick={() => void setLocale("en").catch(() => notify("error", "Could not save language."))}><Globe2 size={18} aria-hidden="true"/><span>English</span>{locale === "en" && <Check size={15} aria-hidden="true"/>}</button></div><p className="settings-hint">{isEn ? "Interface labels follow this preference. User-generated posts and documents remain in their original language." : "Nhãn giao diện sẽ đổi theo tùy chọn này. Bài viết và tài liệu do thành viên tạo vẫn giữ ngôn ngữ gốc."}</p></div>
          <SettingRow icon={<Users size={18}/>} title={isEn ? "New followers" : "Người theo dõi mới"} description={isEn ? "When another member starts following you." : "Khi có thành viên mới bắt đầu theo dõi bạn."} control={<Toggle label={isEn ? "New follower notifications" : "Thông báo người theo dõi mới"} checked={preferences.notifyFollows} onChange={value => void togglePref("notifyFollows", value)}/>}/>
          <SettingRow icon={<HeartIcon/>} title={isEn ? "Likes on your posts" : "Lượt thích bài viết"} description={isEn ? "When someone likes one of your Forum posts." : "Khi có người thích bài viết Forum của bạn."} control={<Toggle label={isEn ? "Like notifications" : "Thông báo lượt thích"} checked={preferences.notifyLikes} onChange={value => void togglePref("notifyLikes", value)}/>}/>
          <SettingRow icon={<BookOpen size={18}/>} title={isEn ? "Comments on your posts" : "Bình luận bài viết"} description={isEn ? "When someone comments on your Forum posts." : "Khi có người bình luận bài viết Forum của bạn."} control={<Toggle label={isEn ? "Comment notifications" : "Thông báo bình luận"} checked={preferences.notifyComments} onChange={value => void togglePref("notifyComments", value)}/>}/>
          <SettingRow icon={<Bell size={18}/>} title={isEn ? "STP announcements" : "Thông báo hệ thống STP"} description={isEn ? "Product updates and administrator announcements." : "Cập nhật sản phẩm và thông báo từ quản trị viên."} control={<Toggle label={isEn ? "STP announcements" : "Thông báo hệ thống STP"} checked={preferences.notifyAnnouncements} onChange={value => void togglePref("notifyAnnouncements", value)}/>}/>
          <div className="settings-subsection"><h3><Eye size={17} aria-hidden="true"/>{isEn ? "Profile visibility" : "Hiển thị hồ sơ"}</h3><p>{isEn ? "Profiles are available to active, verified STP members by default. Private profiles hide their details and activity from other members. Profile and Forum images are served through short-lived signed links after server-side access checks." : "Mặc định hồ sơ chỉ hiển thị với thành viên STP đang hoạt động và đã xác minh. Hồ sơ riêng tư ẩn thông tin và hoạt động với thành viên khác. Ảnh hồ sơ và Forum được phân phối bằng liên kết ký số có thời hạn sau khi máy chủ kiểm tra quyền truy cập."}</p><div className="settings-choice-grid"><button type="button" aria-pressed={profileVisibility === "members"} className={`settings-choice ${profileVisibility === "members" ? "selected" : ""}`} disabled={!privacyLoaded || !accountReady || busy} onClick={() => void saveVisibility("members")}><Users size={18} aria-hidden="true"/><span>{isEn ? "STP members" : "Thành viên STP"}</span>{profileVisibility === "members" && <Check size={15} aria-hidden="true"/>}</button><button type="button" aria-pressed={profileVisibility === "private"} className={`settings-choice ${profileVisibility === "private" ? "selected" : ""}`} disabled={!privacyLoaded || !accountReady || busy} onClick={() => void saveVisibility("private")}><EyeOff size={18} aria-hidden="true"/><span>{isEn ? "Only me" : "Chỉ mình tôi"}</span>{profileVisibility === "private" && <Check size={15} aria-hidden="true"/>}</button></div></div>
          <div className="settings-note"><ShieldCheck size={18} aria-hidden="true"/><span>{isEn ? "Your student ID, verification documents and private account records are never displayed on your public profile." : "Mã sinh viên, giấy tờ xác minh và dữ liệu riêng tư không được hiển thị trên hồ sơ công khai."}</span></div>
          <SettingRow icon={<Zap size={18}/>} title={isEn ? "Reduce motion" : "Giảm hiệu ứng chuyển động"} description={isEn ? "Limit page and component animations." : "Hạn chế hoạt ảnh chuyển trang và hiệu ứng thành phần."} control={<Toggle label={isEn ? "Reduce motion" : "Giảm hiệu ứng chuyển động"} checked={preferences.reducedMotion} onChange={value => void togglePref("reducedMotion", value)}/>}/>
          <SettingRow icon={<SlidersHorizontal size={18}/>} title={isEn ? "Compact layout" : "Chế độ hiển thị gọn"} description={isEn ? "Use tighter spacing for content lists." : "Thu gọn khoảng cách để xem được nhiều nội dung hơn."} control={<Toggle label={isEn ? "Compact layout" : "Chế độ hiển thị gọn"} checked={preferences.compactMode} onChange={value => void togglePref("compactMode", value)}/>}/>
          <div className="settings-subsection"><h3><BookOpen size={17} aria-hidden="true"/>{isEn ? "Text size" : "Cỡ chữ"}</h3><div className="settings-choice-grid">{([{value:"small",label:isEn?"Small":"Nhỏ"},{value:"normal",label:isEn?"Default":"Mặc định"},{value:"large",label:isEn?"Large":"Lớn"}] as const).map(choice => <button key={choice.value} aria-pressed={preferences.fontScale === choice.value} className={`settings-choice ${preferences.fontScale === choice.value ? "selected" : ""}`} type="button" onClick={() => void updatePreferences({fontScale:choice.value}).then(() => notify("success", isEn ? "Text size saved." : "Đã lưu cỡ chữ.")).catch(() => notify("error", isEn ? "Could not save text size." : "Không thể lưu cỡ chữ."))}>{choice.label}{preferences.fontScale === choice.value && <Check size={15} aria-hidden="true"/>}</button>)}</div></div>
        </div>}

        {section === "redeem" && <div className="settings-group-stack">
          <form className="settings-subsection" onSubmit={(event) => void handleRedeemCode(event)}>
            <div className="redeem-form-row">
              <input
                id="settings-redeem-input"
                type="text"
                maxLength={REDEEM_CODE_MAX_LENGTH}
                value={redeemInput}
                disabled={redeemBusy || !user}
                onChange={(event) => setRedeemInput(event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, REDEEM_CODE_MAX_LENGTH))}
                placeholder={isEn ? "Enter code (e.g. STP2026)" : "Nhập mã code (vd: STP2026)"}
                aria-label="Redeem code"
                autoComplete="off"
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={redeemBusy || !user || redeemInput.trim().length === 0}
              >
                <Ticket size={15} aria-hidden="true" />
                {redeemBusy ? (isEn ? "Redeeming..." : "Đang kiểm tra...") : (isEn ? "Redeem" : "Nhận thưởng")}
              </button>
            </div>
          </form>
        </div>}

        {section === "support" && <div className="settings-group-stack">
          <Link href="/about" className="settings-link-row"><span><BookOpen size={18} aria-hidden="true"/>{isEn ? "About STP" : "Giới thiệu STP"}</span><ChevronRight size={16} aria-hidden="true"/></Link>
          <Link href="/faq" className="settings-link-row"><span><HelpCircle size={18} aria-hidden="true"/>{isEn ? "FAQ - Frequently asked questions" : "FAQ - Câu hỏi thường gặp"}</span><ChevronRight size={16} aria-hidden="true"/></Link>
          <Link href="/privacy" className="settings-link-row"><span><ShieldCheck size={18} aria-hidden="true"/>{isEn ? "Privacy policy" : "Chính sách quyền riêng tư"}</span><ChevronRight size={16} aria-hidden="true"/></Link>
          <Link href="/terms" className="settings-link-row"><span><KeyRound size={18} aria-hidden="true"/>{isEn ? "Terms of use" : "Điều khoản sử dụng"}</span><ChevronRight size={16} aria-hidden="true"/></Link>
        </div>}
      </section>
    </div>
    <ConfirmModal
      open={confirmAction !== null}
      eyebrow={confirmAction === "delete" ? (isEn ? "ACCOUNT DELETION" : "XÓA TÀI KHOẢN") : (isEn ? "SESSION SECURITY" : "BẢO MẬT PHIÊN")}
      title={confirmAction === "delete"
        ? (isEn ? "Submit account deletion request?" : "Gửi yêu cầu xóa tài khoản?")
        : (isEn ? "Sign out from all devices?" : "Đăng xuất khỏi tất cả thiết bị?")}
      description={confirmAction === "delete"
        ? (isEn ? "Submit an account deletion request? This does not immediately delete your account." : "Gửi yêu cầu xóa tài khoản? Thao tác này chưa xóa tài khoản ngay lập tức.")
        : (isEn ? "Sign out this account from all devices? You will need to sign in again." : "Đăng xuất tài khoản khỏi tất cả thiết bị? Bạn sẽ cần đăng nhập lại.")}
      confirmLabel={busy
        ? (isEn ? "Processing..." : "Đang xử lý...")
        : (confirmAction === "delete"
          ? (isEn ? "Submit request" : "Gửi yêu cầu")
          : (isEn ? "Sign out all" : "Đăng xuất tất cả"))}
      cancelLabel={isEn ? "Cancel" : "Hủy"}
      tone={confirmAction === "delete" ? "danger" : "primary"}
      busy={busy}
      confirmDisabled={hasPasswordProvider && reauthPassword.length === 0}
      onConfirm={() => void (confirmAction === "delete" ? executeRequestDeletion() : executeRevokeSessions())}
      onClose={closeConfirmModal}
    >
      {hasPasswordProvider ? (
        <div className="field" style={{ marginTop: 4 }}>
          <label htmlFor="settings-reauth-password">
            {isEn ? "Enter your password to confirm" : "Nhập mật khẩu để xác nhận"}
          </label>
          <div className="settings-password-field">
            <input
              id="settings-reauth-password"
              type={showReauthPassword ? "text" : "password"}
              value={reauthPassword}
              disabled={busy}
              autoFocus
              autoComplete="current-password"
              placeholder={isEn ? "Current password" : "Mật khẩu hiện tại"}
              onChange={(event) => {
                setReauthPassword(event.target.value);
                if (reauthError) setReauthError("");
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && reauthPassword.length > 0 && !busy) {
                  event.preventDefault();
                  void (confirmAction === "delete" ? executeRequestDeletion() : executeRevokeSessions());
                }
              }}
            />
            <button
              type="button"
              aria-label={showReauthPassword ? (isEn ? "Hide password" : "Ẩn mật khẩu") : (isEn ? "Show password" : "Hiện mật khẩu")}
              onClick={() => setShowReauthPassword((value) => !value)}
            >
              {showReauthPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
            </button>
          </div>
          {reauthError && <div className="alert" role="alert" style={{ marginTop: 8 }}>{reauthError}</div>}
        </div>
      ) : (
        <div className="settings-note" style={{ marginTop: 4 }}>
          <ShieldCheck size={16} aria-hidden="true" />
          <span>
            {isEn
              ? "Your account signs in with Google only and has no password set. Click confirm to continue."
              : "Tài khoản này chỉ đăng nhập bằng Google (chưa có mật khẩu riêng). Nhấn xác nhận để tiếp tục."}
          </span>
        </div>
      )}
    </ConfirmModal>
  </>;
}

function HeartIcon() { return <span className="settings-heart-icon" aria-hidden="true">♥</span>; }
