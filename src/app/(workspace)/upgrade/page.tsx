"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import QRCode from "qrcode";
import { AnimatePresence, motion } from "motion/react";
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import {
  BadgeCheck,
  Bookmark,
  Check,
  Clipboard,
  Crown,
  Download,
  LockOpen,
  Maximize2,
  Sparkles,
  UserCheck,
  Wrench,
  X,
} from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { PremiumTick } from "@/components/ui/rank-badge";
import { useApp } from "@/components/providers/app-provider";
import { db } from "@/lib/firebase/client";
import { ensureVerifiedMemberActor } from "@/lib/firebase/onboarding";
import {
  AI_DAILY_LIMIT_FREE,
  BOOKMARK_LIMITS,
  PREMIUM_MONTHLY_PRICE_VND,
} from "@/lib/firebase/onboarding-helpers.mjs";
import {
  STP_MOMO_VIETQR_CONFIG,
  buildDynamicVietQrPayload,
  sanitizeVietQrNote,
} from "@/lib/vietqr.mjs";

type UpgradeRequestDoc = {
  uid: string;
  fullName: string;
  memberId: string;
  plan: "premium";
  amountVnd: number;
  transferNote: string;
  status: "pending" | "approved" | "rejected";
};

export default function UpgradePage() {
  const { user, accountReady, userRank, memberId, locale, preferences } = useApp();
  const isEn = locale === "en";
  const isPremium = userRank === "premium";
  const reduceMotion = preferences.reducedMotion;

  const defaultTransferNote = memberId ? `STP PREMIUM #${memberId}` : "STP PREMIUM";
  const [requestDoc, setRequestDoc] = useState<UpgradeRequestDoc | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [customTransferNote, setCustomTransferNote] = useState<string | null>(null);
  const transferNote = customTransferNote ?? defaultTransferNote;
  const setTransferNote = setCustomTransferNote;
  const [submitting, setSubmitting] = useState(false);
  const [copiedKey, setCopiedKey] = useState<"account" | "amount" | "note" | null>(null);
  const [qrZoomOpen, setQrZoomOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [downloadingQr, setDownloadingQr] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [modalError, setModalError] = useState("");

  const vietQrPayload = useMemo(
    () =>
      buildDynamicVietQrPayload({
        amountVnd: PREMIUM_MONTHLY_PRICE_VND,
        note: transferNote,
      }),
    [transferNote],
  );
  const sanitizedQrNote = useMemo(() => sanitizeVietQrNote(transferNote), [transferNote]);

  const loadUpgradeRequest = useCallback(async () => {
    await Promise.resolve();
    if (!db || !user || !user.emailVerified || !accountReady) {
      setRequestDoc(null);
      return;
    }
    try {
      const snap = await getDoc(doc(db, "upgradeRequests", user.uid));
      if (!snap.exists()) {
        setRequestDoc(null);
        return;
      }
      const data = snap.data();
      setRequestDoc({
        uid: String(data.uid || user.uid),
        fullName: String(data.fullName || ""),
        memberId: String(data.memberId || ""),
        plan: "premium",
        amountVnd: Number(data.amountVnd) || PREMIUM_MONTHLY_PRICE_VND,
        transferNote: String(data.transferNote || defaultTransferNote),
        status: data.status === "approved" || data.status === "rejected" ? data.status : "pending",
      });
    } catch {
      setRequestDoc(null);
    }
  }, [user, accountReady, defaultTransferNote]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadUpgradeRequest();
    });
    return () => { active = false; };
  }, [loadUpgradeRequest]);

  useEffect(() => {
    if (!modalOpen) return;
    let active = true;
    void QRCode.toDataURL(vietQrPayload, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 640,
      color: {
        dark: "#000000",
        light: "#FFFFFF",
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => { active = false; };
  }, [modalOpen, vietQrPayload]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (qrZoomOpen) {
        setQrZoomOpen(false);
        return;
      }
      if (!submitting) {
        setModalError("");
        setModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen, qrZoomOpen, submitting]);

  async function copyField(key: "account" | "amount" | "note", value: string) {
    setModalError("");
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1800);
    } catch {
      setModalError(isEn ? "Could not copy to clipboard." : "Không thể sao chép nội dung.");
    }
  }

  async function downloadQrImage() {
    setModalError("");
    setDownloadingQr(true);
    try {
      const highResQr = await QRCode.toDataURL(vietQrPayload, {
        errorCorrectionLevel: "M",
        margin: 2,
        width: 540,
        color: {
          dark: "#000000",
          light: "#FFFFFF",
        },
      });
      const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new window.Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("QR image load failed"));
        img.src = highResQr;
      });
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 760;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");

      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = "#0F172A";
      ctx.textAlign = "center";
      ctx.font = "700 22px system-ui, -apple-system, sans-serif";
      ctx.fillText("STP PREMIUM · VIETQR NAPAS 247", 320, 48);

      ctx.drawImage(qrImg, 50, 72, 540, 540);

      ctx.fillStyle = "#0F172A";
      ctx.font = "800 24px system-ui, -apple-system, sans-serif";
      ctx.fillText(`${STP_MOMO_VIETQR_CONFIG.accountName} · 15.000 đ`, 320, 650);

      ctx.fillStyle = "#334155";
      ctx.font = "600 18px system-ui, -apple-system, sans-serif";
      ctx.fillText(`TK: ${STP_MOMO_VIETQR_CONFIG.accountNumber}`, 320, 684);

      if (sanitizedQrNote) {
        ctx.fillStyle = "#1E3A8A";
        ctx.font = "700 18px system-ui, -apple-system, sans-serif";
        ctx.fillText(`ND: ${sanitizedQrNote}`, 320, 718);
      }

      const blobUrl = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = `stp-premium-qr-${memberId || "pay"}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      setModalError(isEn ? "Could not download QR image." : "Không thể tải ảnh QR xuống thiết bị.");
    } finally {
      setDownloadingQr(false);
    }
  }

  async function submitUpgradeRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !user) return;
    const cleanNote = transferNote.trim().slice(0, 120);
    if (cleanNote.length < 3) {
      setModalError(isEn ? "Please enter a transfer note (at least 3 characters)." : "Vui lòng nhập nội dung chuyển khoản (tối thiểu 3 ký tự).");
      return;
    }
    setSubmitting(true);
    setModalError("");
    setFeedback(null);
    try {
      const actor = await ensureVerifiedMemberActor(db, user, isEn, { requireMemberId: false });
      const payload: UpgradeRequestDoc = {
        uid: user.uid,
        fullName: actor.authorName,
        memberId: actor.memberId || memberId || "",
        plan: "premium",
        amountVnd: PREMIUM_MONTHLY_PRICE_VND,
        transferNote: cleanNote,
        status: "pending",
      };
      await setDoc(doc(db, "upgradeRequests", user.uid), {
        ...payload,
        createdAt: serverTimestamp(),
      });
      setRequestDoc(payload);
      setModalError("");
      setModalOpen(false);
      setFeedback({
        type: "success",
        text: isEn
          ? "Upgrade request submitted! Super Admin will verify your transfer and activate Premium."
          : "Đã gửi yêu cầu nâng cấp! Quản trị viên sẽ kiểm tra chuyển khoản và kích hoạt gói Premium cho bạn.",
      });
    } catch (err) {
      setModalError(
        err instanceof Error && err.message
          ? err.message
          : (isEn ? "Could not submit upgrade request." : "Không thể gửi yêu cầu nâng cấp lúc này."),
      );
    } finally {
      setSubmitting(false);
    }
  }

  const freeFeatures = [
    {
      icon: Bookmark,
      text: isEn
        ? `Save up to ${BOOKMARK_LIMITS.free} items in Bookmarks`
        : `Kho lưu trữ tối đa ${BOOKMARK_LIMITS.free} mục đã lưu`,
    },
    {
      icon: Sparkles,
      text: isEn
        ? `Chat with STP AI up to ${AI_DAILY_LIMIT_FREE} times per day`
        : `Nhắn tin với STP AI tối đa ${AI_DAILY_LIMIT_FREE} lần mỗi ngày`,
    },
    {
      icon: Wrench,
      text: isEn
        ? "Access and open all Free student tools"
        : "Truy cập và tải toàn bộ Tool miễn phí",
    },
    {
      icon: Check,
      text: isEn
        ? "Join Forum discussions, DRL tracker, and study materials"
        : "Tham gia Forum, theo dõi DRL và tài liệu cộng đồng",
    },
  ];

  const premiumFeatures = [
    {
      icon: BadgeCheck,
      text: isEn
        ? "Verified Premium checkmark right after your name"
        : "Có dấu tick xác thực ngay sau tên tài khoản",
    },
    {
      icon: LockOpen,
      text: isEn
        ? "Download and open all Premium tools & resources"
        : "Tải và mở toàn bộ Tool Premium không giới hạn",
    },
    {
      icon: Bookmark,
      text: isEn
        ? `Expanded storage from ${BOOKMARK_LIMITS.free} up to ${BOOKMARK_LIMITS.premium} saved items`
        : `Kho lưu trữ nâng cấp từ ${BOOKMARK_LIMITS.free} thành ${BOOKMARK_LIMITS.premium} mục`,
    },
    {
      icon: Sparkles,
      text: isEn
        ? "Unlimited daily conversations with STP AI"
        : "Nhắn tin với STP AI không giới hạn mỗi ngày",
    },
    {
      icon: UserCheck,
      text: isEn
        ? "Displays Account: Premium in your Profile About section"
        : "Hiển thị Tài khoản: Premium trong mục Giới thiệu",
    },
  ];

  return (
    <>
      <PageHeading
        eyebrow={isEn ? "MEMBERSHIP PLANS" : "GÓI TÀI KHOẢN STP"}
        title={isEn ? "Upgrade your plan" : "Nâng cấp gói của bạn"}
      />

      {feedback && (
        <div className={`alert ${feedback.type === "success" ? "success" : ""}`} role="status">
          {feedback.text}
        </div>
      )}

      {!isPremium && requestDoc?.status === "pending" && (
        <div className="alert success" role="status" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <span>
            {isEn
              ? `Your Premium upgrade request (${requestDoc.transferNote}) is pending admin verification.`
              : `Yêu cầu nâng cấp Premium (${requestDoc.transferNote}) đang chờ quản trị viên xác nhận.`}
          </span>
          <button type="button" className="btn btn-outline" onClick={() => { setModalError(""); setModalOpen(true); }}>
            {isEn ? "View QR details" : "Xem lại mã QR"}
          </button>
        </div>
      )}

      {!isPremium && requestDoc?.status === "rejected" && (
        <div className="alert" role="status">
          {isEn
            ? "Your previous upgrade request was declined. Please check the transfer note and submit again."
            : "Yêu cầu nâng cấp trước đó chưa được duyệt. Bạn có thể kiểm tra lại nội dung chuyển khoản và gửi lại."}
        </div>
      )}

      <section className="upgrade-grid" aria-label={isEn ? "Plan comparison" : "Bảng so sánh gói"}>
        {/* Free Card */}
        <article className={`card upgrade-card ${!isPremium ? "is-current" : ""}`}>
          <div className="upgrade-card-top">
            <span className="upgrade-plan-tag">Free</span>
            {!isPremium && (
              <span className="badge badge-blue">
                {isEn ? "Active" : "Đang dùng"}
              </span>
            )}
          </div>

          <h2 className="upgrade-card-title">
            {isEn ? "Explore STP Free" : "Khám phá STP Free"}
          </h2>
          <p className="upgrade-card-subtitle">
            {isEn
              ? "Essential tools and community access for every TDTU student."
              : "Khám phá những công cụ học tập và cộng đồng cơ bản."}
          </p>

          <div className="upgrade-price-row">
            <span className="upgrade-currency">đ</span>
            <strong className="upgrade-price">0</strong>
            <span className="upgrade-period">/ {isEn ? "month" : "tháng"}</span>
          </div>

          <button
            type="button"
            className="btn btn-outline upgrade-cta"
            disabled={!isPremium}
          >
            {!isPremium
              ? (isEn ? "Current plan" : "Gói đang dùng")
              : (isEn ? "Included" : "Gói mặc định")}
          </button>

          <ul className="upgrade-features">
            {freeFeatures.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.text}>
                  <span className="upgrade-feature-icon" aria-hidden="true">
                    <Icon size={16} />
                  </span>
                  <span>{item.text}</span>
                </li>
              );
            })}
          </ul>
        </article>

        {/* Premium Card */}
        <article className={`card upgrade-card is-premium ${isPremium ? "is-current" : ""}`}>
          <div className="upgrade-ribbon">
            <Sparkles size={14} aria-hidden="true" />
            <span>
              {isEn
                ? "Full access to STP AI, Premium tools & verified checkmark"
                : "Mở khóa toàn bộ tính năng nâng cao trên STP"}
            </span>
          </div>

          <div className="upgrade-card-body">
            <div className="upgrade-card-top">
              <span className="upgrade-plan-tag is-premium">
                <Crown size={14} aria-hidden="true" />
                Premium
              </span>
              {isPremium ? (
                <span className="badge badge-green">
                  {isEn ? "Active" : "Đang dùng"}
                </span>
              ) : (
                <span className="badge badge-blue">
                  {isEn ? "Recommended" : "Khuyên dùng"}
                </span>
              )}
            </div>

            <h2 className="upgrade-card-title">
              <span>{isEn ? "STP Premium" : "STP Premium"}</span>
              <PremiumTick isEn={isEn} size={20} />
            </h2>

            <div className="upgrade-price-row">
              <span className="upgrade-currency">đ</span>
              <strong className="upgrade-price">15.000</strong>
              <span className="upgrade-period">/ {isEn ? "month" : "tháng"}</span>
            </div>

            {isPremium ? (
              <button type="button" className="btn btn-outline upgrade-cta" disabled>
                <Check size={16} aria-hidden="true" />
                {isEn ? "Current plan" : "Gói đang dùng"}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary upgrade-cta is-premium"
                onClick={() => {
                  setFeedback(null);
                  setModalError("");
                  setModalOpen(true);
                }}
              >
                <Sparkles size={16} aria-hidden="true" />
                {requestDoc?.status === "pending"
                  ? (isEn ? "Pending approval · View QR" : "Đang chờ duyệt · Xem mã QR")
                  : (isEn ? "Upgrade to Premium" : "Nâng cấp Premium")}
              </button>
            )}

            <ul className="upgrade-features">
              {premiumFeatures.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.text}>
                    <span className="upgrade-feature-icon is-premium" aria-hidden="true">
                      <Icon size={16} />
                    </span>
                    <span>{item.text}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        </article>
      </section>

      <section className="card card-pad" style={{ marginTop: 22 }}>
        <div className="panel-head">
          <div>
            <h2 className="section-title">
              {isEn ? "Quick summary of your current perks" : "Tóm tắt quyền lợi hiện tại của bạn"}
            </h2>
            <p className="section-subtitle">
              {isEn
                ? `Current rank: ${isPremium ? "Premium" : "Free"}`
                : `Hạng tài khoản hiện tại: ${isPremium ? "Premium" : "Free"}`}
            </p>
          </div>
          {memberId && (
            <Link href={`/profile/${memberId}`} className="btn btn-outline">
              {isEn ? "View my profile" : "Xem trang cá nhân"}
            </Link>
          )}
        </div>

        <div className="upgrade-summary-grid">
          <div className="upgrade-summary-stat">
            <span>{isEn ? "Account rank" : "Tài khoản"}</span>
            <strong>{isPremium ? "Premium" : "Free"}</strong>
          </div>
          <div className="upgrade-summary-stat">
            <span>{isEn ? "Saved bookmarks quota" : "Kho đã lưu tối đa"}</span>
            <strong>
              {isPremium ? BOOKMARK_LIMITS.premium : BOOKMARK_LIMITS.free}{" "}
              {isEn ? "items" : "mục"}
            </strong>
          </div>
          <div className="upgrade-summary-stat">
            <span>{isEn ? "STP AI daily limit" : "Lượt STP AI / ngày"}</span>
            <strong>
              {isPremium
                ? (isEn ? "Unlimited" : "Không giới hạn")
                : `${AI_DAILY_LIMIT_FREE} ${isEn ? "messages / day" : "lần / ngày"}`}
            </strong>
          </div>
          <div className="upgrade-summary-stat">
            <span>{isEn ? "Premium tools access" : "Quyền tải Tool Premium"}</span>
            <strong>
              {isPremium ? (isEn ? "Unlocked" : "Đã mở khóa") : (isEn ? "Locked" : "Chưa mở khóa")}
            </strong>
          </div>
        </div>
      </section>

      {modalOpen && (
        <div
          className="forum-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) { setModalError(""); setModalOpen(false); }
          }}
        >
          <section
            className="forum-composer-modal upgrade-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="upgrade-modal-title"
          >
            <div className="forum-composer-head">
              <div>
                <span className="eyebrow">STP PREMIUM · 15.000 Đ / {isEn ? "MONTH" : "THÁNG"}</span>
                <h2 id="upgrade-modal-title">
                  {isEn ? "Activate STP Premium" : "Thanh toán nâng cấp STP Premium"}
                </h2>
                <p>
                  {isEn
                    ? "Scan the MoMo VietQR code below with 15,000 đ, then submit your transfer confirmation."
                    : "Quét mã MoMo VietQR bên dưới với số tiền 15.000 đ, sau đó bấm gửi xác nhận để kích hoạt."}
                </p>
              </div>
              <button
                type="button"
                className="forum-modal-close"
                aria-label={isEn ? "Close" : "Đóng"}
                disabled={submitting}
                onClick={() => { setModalError(""); setModalOpen(false); }}
              >
                <X size={16} />
              </button>
            </div>

            <form className="forum-composer-form" onSubmit={(e) => void submitUpgradeRequest(e)}>
              <div className="upgrade-qr-box">
                <div className="upgrade-qr-frame">
                  <Image
                    src={qrDataUrl || "/assets/aistudio/715adf73ccde4c8015cf_9b0531ed.jpg"}
                    alt="VietQR STP Premium 15.000đ"
                    width={260}
                    height={260}
                    unoptimized
                    className="upgrade-qr-img"
                  />
                </div>
                <div className="upgrade-qr-meta">
                  <span className="badge badge-blue">VietQR động · MoMo · Napas 247</span>
                  <strong>{STP_MOMO_VIETQR_CONFIG.accountName} · 15.000 đ</strong>
                  <span className="muted">
                    {isEn
                      ? "Auto-fills 15,000 đ and your transfer note in banking/MoMo apps."
                      : "Tự điền sẵn 15.000 đ và nội dung chuyển khoản khi quét."}
                  </span>
                </div>
                <div className="upgrade-qr-actions">
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={downloadingQr}
                    onClick={() => void downloadQrImage()}
                  >
                    <Download size={14} aria-hidden="true" />
                    {downloadingQr
                      ? (isEn ? "Preparing..." : "Đang tạo ảnh...")
                      : (isEn ? "Download QR" : "Tải ảnh QR")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setQrZoomOpen(true)}
                  >
                    <Maximize2 size={14} aria-hidden="true" />
                    {isEn ? "Enlarge QR" : "Phóng to QR"}
                  </button>
                </div>
              </div>

              <div className="upgrade-copy-list">
                <div className="upgrade-copy-row">
                  <div className="upgrade-copy-row-text">
                    <span>{isEn ? "Recipient account (MoMo VietQR)" : "Tài khoản nhận (MoMo VietQR)"}</span>
                    <strong>{STP_MOMO_VIETQR_CONFIG.accountNumber}</strong>
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => void copyField("account", STP_MOMO_VIETQR_CONFIG.accountNumber)}
                  >
                    {copiedKey === "account" ? <Check size={14} aria-hidden="true" /> : <Clipboard size={14} aria-hidden="true" />}
                    {copiedKey === "account" ? (isEn ? "Copied" : "Đã chép") : (isEn ? "Copy" : "Chép")}
                  </button>
                </div>

                <div className="upgrade-copy-row">
                  <div className="upgrade-copy-row-text">
                    <span>{isEn ? "Amount" : "Số tiền"}</span>
                    <strong>15.000 đ</strong>
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => void copyField("amount", String(PREMIUM_MONTHLY_PRICE_VND))}
                  >
                    {copiedKey === "amount" ? <Check size={14} aria-hidden="true" /> : <Clipboard size={14} aria-hidden="true" />}
                    {copiedKey === "amount" ? (isEn ? "Copied" : "Đã chép") : (isEn ? "Copy" : "Chép")}
                  </button>
                </div>
              </div>

              <div className="field">
                <label htmlFor="upgrade-transfer-note">
                  {isEn ? "Transfer note (include your Member ID)" : "Nội dung chuyển khoản (kèm Mã thành viên)"}
                </label>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    id="upgrade-transfer-note"
                    value={transferNote}
                    onChange={(e) => setTransferNote(e.target.value)}
                    maxLength={120}
                    required
                  />
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => void copyField("note", transferNote)}
                  >
                    {copiedKey === "note" ? <Check size={14} aria-hidden="true" /> : <Clipboard size={14} aria-hidden="true" />}
                    {copiedKey === "note" ? (isEn ? "Copied" : "Đã chép") : (isEn ? "Copy" : "Chép")}
                  </button>
                </div>
              </div>

              {modalError && <div className="alert" role="status">{modalError}</div>}

              <div className="forum-composer-actions">
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={submitting}
                  onClick={() => { setModalError(""); setModalOpen(false); }}
                >
                  {isEn ? "Cancel" : "Đóng"}
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  <Crown size={15} aria-hidden="true" />
                  {submitting
                    ? (isEn ? "Submitting..." : "Đang gửi...")
                    : (isEn ? "I have transferred · Submit request" : "Tôi đã chuyển khoản · Gửi yêu cầu")}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      <AnimatePresence>
        {modalOpen && qrZoomOpen && (
          <motion.div
            key="upgrade-qr-zoom"
            className="upgrade-qr-zoom-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={isEn ? "Enlarged VietQR code" : "Mã VietQR phóng to"}
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0 }}
            transition={
              reduceMotion
                ? { duration: 0 }
                : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
            }
            onClick={(e) => {
              if (e.target === e.currentTarget) setQrZoomOpen(false);
            }}
          >
            <motion.div
              className="upgrade-qr-zoom-card"
              initial={reduceMotion ? false : { opacity: 0, scale: 0.72, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={
                reduceMotion
                  ? { opacity: 0 }
                  : {
                      opacity: 0,
                      scale: 0.78,
                      y: 14,
                      transition: { duration: 0.2, ease: [0.32, 0.72, 0, 1] },
                    }
              }
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { type: "spring", stiffness: 320, damping: 28, mass: 0.85 }
              }
            >
              <div className="upgrade-qr-zoom-head">
                <div>
                  <strong>{STP_MOMO_VIETQR_CONFIG.accountName} · 15.000 đ</strong>
                  <span>{STP_MOMO_VIETQR_CONFIG.accountNumber} · MoMo VietQR</span>
                </div>
                <button
                  type="button"
                  className="btn btn-outline"
                  aria-label={isEn ? "Close enlarged QR" : "Đóng phóng to QR"}
                  onClick={() => setQrZoomOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>
              <motion.div
                className="upgrade-qr-zoom-frame"
                initial={reduceMotion ? false : { opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94 }}
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : { duration: 0.28, delay: 0.04, ease: [0.22, 1, 0.36, 1] }
                }
              >
                <Image
                  src={qrDataUrl || "/assets/aistudio/715adf73ccde4c8015cf_9b0531ed.jpg"}
                  alt="VietQR STP Premium phóng to"
                  width={480}
                  height={480}
                  unoptimized
                  className="upgrade-qr-zoom-img"
                />
              </motion.div>
              {sanitizedQrNote && (
                <p className="upgrade-qr-zoom-note">
                  {isEn ? "Note:" : "Nội dung:"} {sanitizedQrNote}
                </p>
              )}
              <p className="upgrade-qr-zoom-hint">
                {isEn ? "Raise screen brightness if your camera scans slowly." : "Tăng nhẹ độ sáng màn hình nếu camera quét chậm."}
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
