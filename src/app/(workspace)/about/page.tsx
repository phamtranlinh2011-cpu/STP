"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  Coffee,
  Coins,
  GraduationCap,
  HeartHandshake,
  HelpCircle,
  Lightbulb,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Target,
  UserRound,
  Users,
} from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination, scrollToListAnchor } from "@/components/ui/pagination";
import { useApp } from "@/components/providers/app-provider";
import {
  FAQ_CATEGORIES,
  FAQ_ENTRIES,
  type FaqCategoryId,
} from "@/lib/about/faq-data";
import {
  fetchDonationTransparency,
  type DonationLedgerItem,
} from "@/lib/donate/client";
import {
  DEFAULT_DONATE_PURPOSE_EN,
  DEFAULT_DONATE_PURPOSE_VI,
  DONATION_LEDGER_RETENTION_DAYS,
  formatMonthLabel,
  formatVnd,
  resolveEffectiveDonationSummary,
  type EffectiveDonationSummary,
} from "@/lib/donate/transparency-core.mjs";
import { formatDate } from "@/lib/utils";

const PUBLIC_LEDGER_PAGE_SIZE = 5;

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .trim();
}

export default function AboutPage() {
  const { locale, userRole } = useApp();
  const isEn = locale === "en";
  const isAdmin = userRole === "admin" || userRole === "super_admin";

  const [summary, setSummary] = useState<EffectiveDonationSummary>(() =>
    resolveEffectiveDonationSummary(null),
  );
  const [ledger, setLedger] = useState<DonationLedgerItem[]>([]);
  const [ledgerPage, setLedgerPage] = useState(1);
  const ledgerAnchorRef = useRef<HTMLDivElement | null>(null);
  const [loadingDonate, setLoadingDonate] = useState(true);
  const [donateError, setDonateError] = useState("");

  const [faqCategory, setFaqCategory] = useState<"all" | FaqCategoryId>("all");
  const [faqSearch, setFaqSearch] = useState("");
  const [openFaqIds, setOpenFaqIds] = useState<Record<string, boolean>>({
    "official-tdtu": true,
    "donate-purpose": true,
  });

  const loadTransparency = useCallback(async () => {
    await Promise.resolve();
    setLoadingDonate(true);
    setDonateError("");
    try {
      const data = await fetchDonationTransparency();
      setSummary(data.summary);
      setLedger(data.ledger);
      setLedgerPage(1);
    } catch {
      setDonateError(
        isEn
          ? "Unable to load live server-fund records right now."
          : "Tạm thời chưa tải được số liệu quỹ máy chủ từ Firestore.",
      );
    } finally {
      setLoadingDonate(false);
    }
  }, [isEn]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadTransparency();
    });
    return () => {
      active = false;
    };
  }, [loadTransparency]);

  const filteredFaqs = useMemo(() => {
    const queryNorm = normalizeSearchText(faqSearch);
    return FAQ_ENTRIES.filter((item) => {
      if (faqCategory !== "all" && item.category !== faqCategory) return false;
      if (!queryNorm) return true;
      const haystack = normalizeSearchText(
        `${item.questionVi} ${item.answerVi} ${item.questionEn} ${item.answerEn}`,
      );
      return haystack.includes(queryNorm);
    });
  }, [faqCategory, faqSearch]);

  const allFilteredOpen = useMemo(
    () =>
      filteredFaqs.length > 0 &&
      filteredFaqs.every((entry) => Boolean(openFaqIds[entry.id])),
    [filteredFaqs, openFaqIds],
  );

  function toggleFaq(id: string) {
    setOpenFaqIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function toggleAllFiltered() {
    if (allFilteredOpen) {
      setOpenFaqIds((prev) => {
        const next = { ...prev };
        for (const item of filteredFaqs) next[item.id] = false;
        return next;
      });
      return;
    }
    setOpenFaqIds((prev) => {
      const next = { ...prev };
      for (const item of filteredFaqs) next[item.id] = true;
      return next;
    });
  }

  const ledgerTotalPages = Math.max(1, Math.ceil(ledger.length / PUBLIC_LEDGER_PAGE_SIZE));
  const currentLedgerPage = Math.min(ledgerPage, ledgerTotalPages);
  const pagedLedger = useMemo(
    () =>
      ledger.slice(
        (currentLedgerPage - 1) * PUBLIC_LEDGER_PAGE_SIZE,
        currentLedgerPage * PUBLIC_LEDGER_PAGE_SIZE,
      ),
    [ledger, currentLedgerPage],
  );

  const displayedPurpose =
    isEn && summary.purpose === DEFAULT_DONATE_PURPOSE_VI
      ? DEFAULT_DONATE_PURPOSE_EN
      : summary.purpose;

  return (
    <>
      <PageHeading
        eyebrow="ABOUT STP"
        title="Share Training Points"
        description={
          isEn
            ? "An independent student community to learn, share moderated resources, track DRL progress, and maintain transparent operations."
            : "Không gian cộng đồng độc lập dành cho sinh viên học hỏi, chia sẻ tài liệu có kiểm duyệt, theo dõi điểm rèn luyện và vận hành minh bạch."
        }
      />

      <div className="grid two-col" style={{ alignItems: "start" }}>
        <div className="grid">
          <section className="card card-pad">
            <div className="panel-head">
              <div>
                <h2 className="section-title">
                  {isEn ? "About the STP project" : "Thông tin dự án STP"}
                </h2>
                <p className="section-subtitle">
                  {isEn
                    ? "Origin, purpose and the community we serve"
                    : "Nguồn gốc, mục đích và cộng đồng hướng tới"}
                </p>
              </div>
              <span className="badge badge-blue">Student Community · TDTU</span>
            </div>

            <div className="list">
              <div className="list-row">
                <div className="list-icon"><UserRound size={18} /></div>
                <div className="list-main">
                  <strong>{isEn ? "Project founder" : "Người tạo ra dự án"}</strong>
                  <p>
                    {isEn
                      ? "Lý Hoàng Gia Bảo — student founder and developer of the STP platform."
                      : "Lý Hoàng Gia Bảo — Sinh viên sáng lập và phát triển nền tảng STP."}
                  </p>
                </div>
              </div>

              <div className="list-row">
                <div className="list-icon"><CalendarDays size={18} /></div>
                <div className="list-main">
                  <strong>{isEn ? "Created" : "Ngày khởi tạo"}</strong>
                  <p>08/12/2026</p>
                </div>
              </div>

              <div className="list-row">
                <div className="list-icon"><Target size={18} /></div>
                <div className="list-main">
                  <strong>{isEn ? "Purpose" : "Mục đích xây dựng"}</strong>
                  <p>
                    {isEn
                      ? "A focused place for students to track conduct points (DRL), discuss learning in the Forum, share moderated resources, discover useful tools and follow scholarships, competitions and job opportunities."
                      : "Tạo một nơi gọn gàng để sinh viên theo dõi tiến độ điểm rèn luyện (DRL), trao đổi học tập qua Forum, chia sẻ tài liệu có kiểm duyệt, khám phá công cụ hữu ích (Tool) và cập nhật cơ hội học bổng, cuộc thi, việc làm."}
                  </p>
                </div>
              </div>

              <div className="list-row">
                <div className="list-icon"><Users size={18} /></div>
                <div className="list-main">
                  <strong>{isEn ? "Who is it for?" : "Dành cho ai"}</strong>
                  <p>
                    {isEn
                      ? "STP is built for the student community of Ton Duc Thang University (TDTU) to connect, support one another and make progress together."
                      : "Dự án được xây dựng dành riêng cho cộng đồng sinh viên Trường Đại học Tôn Đức Thắng (TDTU) kết nối, hỗ trợ lẫn nhau và cùng tiến bộ mỗi ngày."}
                  </p>
                </div>
              </div>
            </div>
          </section>

          <div className="grid three-col">
            {[
              {
                icon: GraduationCap,
                title: isEn ? "Track progress" : "Theo dõi tiến bộ",
                text: isEn
                  ? "Organize conduct point and learning activity information clearly."
                  : "Tổ chức thông tin điểm rèn luyện và hoạt động học tập một cách rõ ràng.",
              },
              {
                icon: HeartHandshake,
                title: isEn ? "Connect the community" : "Kết nối cộng đồng",
                text: isEn
                  ? "Create a space for TDTU students to share knowledge and useful resources."
                  : "Tạo môi trường để sinh viên TDTU chia sẻ kiến thức và tài liệu hữu ích.",
              },
              {
                icon: Lightbulb,
                title: isEn ? "Discover opportunities" : "Mở rộng cơ hội",
                text: isEn
                  ? "Collect learning tools, competitions, scholarships and growth opportunities."
                  : "Tổng hợp Tool học tập, cuộc thi, học bổng và các cơ hội phát triển.",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div className="card card-pad" key={item.title}>
                  <div className="list-icon"><Icon size={18} /></div>
                  <h3 style={{ marginTop: 12, marginBottom: 6, fontSize: 15 }}>{item.title}</h3>
                  <p className="muted" style={{ margin: 0, fontSize: 12 }}>{item.text}</p>
                </div>
              );
            })}
          </div>

          <section className="card card-pad">
            <h2 className="section-title">
              {isEn ? "Relationship with TDTU" : "Quan hệ với TDTU"}
            </h2>
            <p className="muted" style={{ marginTop: 8 }}>
              {isEn
                ? "STP is an independent student community project. It is not the official website of Ton Duc Thang University and does not represent the university. The TDTU logo is displayed only in a small size to identify the student community context."
                : "STP là dự án cộng đồng độc lập do sinh viên thực hiện, không phải website chính thức của Trường Đại học Tôn Đức Thắng và không đại diện cho nhà trường. Logo TDTU được hiển thị ở kích thước nhỏ để nhận diện bối cảnh cộng đồng sinh viên."}
            </p>
            <a
              className="text-link"
              href="https://tdtu.edu.vn/"
              target="_blank"
              rel="noopener noreferrer"
            >
              {isEn ? "Official TDTU website" : "Website chính thức TDTU"}{" "}
              <ArrowUpRight size={13} style={{ verticalAlign: "middle" }} />
            </a>
          </section>
        </div>

        <aside className="card card-pad" style={{ textAlign: "center" }}>
          <div
            className="panel-head"
            style={{ justifyContent: "center", textAlign: "center", flexDirection: "column" }}
          >
            <div className="list-icon" style={{ margin: "0 auto" }}><Coffee size={19} /></div>
            <div>
              <h2 className="section-title">
                {isEn ? "Support STP" : "Ủng hộ phát triển STP"}
              </h2>
              <p className="section-subtitle">
                {isEn
                  ? "Your donation helps keep the servers running"
                  : "Donate tiếp sức duy trì máy chủ miễn phí"}
              </p>
            </div>
          </div>

          <div
            style={{
              maxWidth: 300,
              margin: "0 auto",
              padding: 10,
              borderRadius: 18,
              border: "1px solid var(--line)",
              background: "#fff",
            }}
          >
            <Image
              src="/assets/aistudio/715adf73ccde4c8015cf_9b0531ed.jpg"
              alt={
                isEn
                  ? "MoMo VietQR donation code for Lý Hoàng Gia Bảo"
                  : "Mã QR MoMo VietQR ủng hộ Lý Hoàng Gia Bảo"
              }
              width={720}
              height={768}
              sizes="(max-width: 760px) 100vw, 300px"
              loading="eager"
              decoding="async"
              style={{ width: "100%", height: "auto", borderRadius: 12, display: "block" }}
            />
          </div>

          <div style={{ marginTop: 14 }}>
            <span className="badge badge-blue">MoMo · VietQR · Napas 247</span>
            <p style={{ margin: "10px 0 6px", fontWeight: 800, letterSpacing: "0.02em" }}>
              LY HOANG GIA BAO
            </p>
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>
              {isEn
                ? "All transfers are reconciled manually in the Transparency Ledger below."
                : "Mọi khoản đóng góp được đối soát và ghi nhận công khai tại bảng Minh bạch đóng góp bên dưới."}
            </p>
          </div>
        </aside>
      </div>

      <section id="donate-transparency" className="card card-pad" style={{ marginTop: 22 }}>
        <div className="panel-head" style={{ flexWrap: "wrap", gap: 12 }}>
          <div>
            <span className="eyebrow">
              {isEn ? "DONATION TRANSPARENCY" : "MINH BẠCH ĐÓNG GÓP"}
            </span>
            <h2 className="section-title" style={{ marginTop: 4 }}>
              {isEn
                ? "Server maintenance & fund ledger"
                : "Minh bạch chi phí máy chủ & quỹ đóng góp"}
            </h2>
            <p className="section-subtitle">
              {isEn
                ? "Fixed monthly server budget with automatic monthly reset and exact cumulative accounting."
                : "Công khai mục đích sử dụng, định mức chi phí máy chủ hàng tháng (tự động reset về 0 đ mỗi tháng mới) và tổng thu – chi thực tế."}
            </p>
          </div>
          <div className="toolbar">
            {isAdmin && (
              <Link className="btn btn-primary" href="/admin?tab=donate">
                <Coins size={15} />
                {isEn ? "Manage Donate (+ / −)" : "Cập nhật thu / chi (+ / −)"}
              </Link>
            )}
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => void loadTransparency()}
              disabled={loadingDonate}
            >
              <RefreshCw size={14} className={loadingDonate ? "spin" : ""} />
              {isEn ? "Refresh" : "Làm mới"}
            </button>
          </div>
        </div>

        {loadingDonate ? (
          <LoadingSkeleton
            rows={3}
            label={isEn ? "Loading donation transparency ledger" : "Đang tải số liệu minh bạch"}
          />
        ) : donateError ? (
          <ErrorState
            title={isEn ? "Could not load transparency records" : "Chưa tải được bảng minh bạch"}
            description={donateError}
            retry={() => void loadTransparency()}
            retryLabel={isEn ? "Retry" : "Thử lại"}
          />
        ) : (
          <div className="grid" style={{ gap: 18 }}>
            <div className="donate-purpose-box">
              <div className="list-icon"><Server size={18} /></div>
              <div className="list-main">
                <strong>
                  {isEn
                    ? "Purpose of donations"
                    : "Mục đích sử dụng tiền đóng góp"}
                </strong>
                <p>{displayedPurpose}</p>
              </div>
            </div>

            <div className="donate-monthly-panel">
              <div className="donate-monthly-head">
                <div>
                  <span className="muted" style={{ fontSize: 11, fontWeight: 700 }}>
                    {isEn
                      ? `Monthly server & operations cost · ${formatMonthLabel(summary.activeMonthKey, locale)}`
                      : `Chi phí máy chủ và vận hành · ${formatMonthLabel(summary.activeMonthKey, locale)}`}
                  </span>
                  <div className="donate-monthly-figures">
                    <strong>{formatVnd(summary.monthlyReceivedVnd)}</strong>
                    <span>/ {formatVnd(summary.monthlyTargetVnd)}</span>
                  </div>
                </div>
                <div className="donate-monthly-pct">
                  <strong>{summary.monthlyProgressPct}%</strong>
                  <span>
                    {summary.monthlyRemainingVnd === 0
                      ? isEn
                        ? "Monthly target covered"
                        : "Đã đủ chi phí tháng này"
                      : isEn
                        ? `${formatVnd(summary.monthlyRemainingVnd)} remaining`
                        : `Còn thiếu ${formatVnd(summary.monthlyRemainingVnd)}`}
                  </span>
                </div>
              </div>

              <div
                className="progress"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={summary.monthlyTargetVnd}
                aria-valuenow={summary.monthlyReceivedVnd}
                aria-label={
                  isEn
                    ? "Monthly server cost coverage"
                    : "Tiến độ chi phí máy chủ tháng này"
                }
                style={{ height: 10, marginTop: 12 }}
              >
                <span style={{ width: `${summary.monthlyProgressPct}%` }} />
              </div>

              <p className="muted" style={{ margin: "10px 0 0", fontSize: 11 }}>
                {isEn
                  ? "The monthly progress counter resets automatically to 0 đ on the 1st of every month (Vietnam time), while cumulative received and spent totals remain recorded below."
                  : "Tiến độ tháng tự động reset về 0 đ vào ngày 01 hàng tháng (giờ Việt Nam); tổng số tiền đã nhận và đã sử dụng lũy kế vẫn được ghi nhận đầy đủ bên dưới."}
              </p>
            </div>

            <div className="donate-totals-grid">
              <div className="donate-metric-card">
                <span className="donate-metric-label">
                  {isEn ? "Total received (cumulative)" : "Tổng số tiền đã nhận"}
                </span>
                <strong className="donate-metric-value" style={{ color: "var(--green)" }}>
                  {formatVnd(summary.totalReceivedVnd)}
                </strong>
                <small className="muted">
                  {isEn
                    ? "Verified receipts recorded by STP admins"
                    : "Ghi nhận chính xác từ các lần cộng (+) của quản trị"}
                </small>
              </div>

              <div className="donate-metric-card">
                <span className="donate-metric-label">
                  {isEn ? "Total used (server & ops)" : "Tổng số tiền đã sử dụng"}
                </span>
                <strong className="donate-metric-value" style={{ color: "var(--red-ink)" }}>
                  {formatVnd(summary.totalUsedVnd)}
                </strong>
                <small className="muted">
                  {isEn
                    ? "Server hosting, database, and domain bills"
                    : "Chi phí máy chủ, cơ sở dữ liệu và vận hành đã trừ (−)"}
                </small>
              </div>

              <div className="donate-metric-card">
                <span className="donate-metric-label">
                  {isEn ? "Current fund balance" : "Số dư quỹ vận hành hiện có"}
                </span>
                <strong className="donate-metric-value" style={{ color: "var(--blue-ink)" }}>
                  {formatVnd(summary.balanceVnd)}
                </strong>
                <small className="muted">
                  {isEn
                    ? "Total received minus total used"
                    : "Tổng đã nhận trừ tổng đã sử dụng"}
                </small>
              </div>
            </div>

            <div ref={ledgerAnchorRef} className="pagination-anchor">
              <div className="panel-head" style={{ marginBottom: 10 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 15 }}>
                    {isEn ? "Recent verified transactions" : "Nhật ký ghi nhận thu / chi gần đây"}
                  </h3>
                  <p className="section-subtitle">
                    {isEn
                      ? `Showing ${PUBLIC_LEDGER_PAGE_SIZE} per page · Entries older than ${DONATION_LEDGER_RETENTION_DAYS} days are automatically deleted.`
                      : `Hiển thị ${PUBLIC_LEDGER_PAGE_SIZE} giao dịch/trang · Tự động xóa bản ghi quá ${DONATION_LEDGER_RETENTION_DAYS} ngày.`}
                  </p>
                </div>
                <span className="muted" style={{ fontSize: 11, fontVariantNumeric: "tabular-nums" }}>
                  {ledger.length} {isEn ? "entries" : "giao dịch"}
                </span>
              </div>

              {ledger.length === 0 ? (
                <EmptyState
                  icon={Coins}
                  title={isEn ? "No transactions recorded yet" : "Chưa có ghi nhận thu / chi nào"}
                  description={
                    isEn
                      ? "When donations arrive or server bills are paid, verified entries will appear here."
                      : "Khi có khoản ủng hộ mới hoặc thanh toán hóa đơn máy chủ, sao kê chi tiết sẽ hiển thị tại đây."
                  }
                />
              ) : (
                <>
                  <div className="table-wrap" style={{ border: "1px solid var(--line)", borderRadius: 14 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>{isEn ? "Type" : "Loại"}</th>
                          <th>{isEn ? "Amount" : "Số tiền"}</th>
                          <th>{isEn ? "Cycle" : "Kỳ"}</th>
                          <th>{isEn ? "Time" : "Thời gian"}</th>
                          <th>{isEn ? "Note" : "Nội dung ghi nhận"}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedLedger.map((entry) => {
                          const isCredit = entry.operation === "add_received";
                          const isAdjustUsed = entry.operation === "subtract_used";
                          const color = isCredit
                            ? "var(--green)"
                            : isAdjustUsed
                              ? "var(--blue-ink)"
                              : "var(--red-ink)";
                          const label =
                            entry.operation === "add_received"
                              ? (isEn ? "Received" : "Nhận ủng hộ")
                              : entry.operation === "add_spent"
                                ? (isEn ? "Server spend" : "Chi vận hành")
                                : entry.operation === "subtract_received"
                                  ? (isEn ? "Adjust receipt" : "Điều chỉnh giảm nhận")
                                  : (isEn ? "Adjust spend" : "Điều chỉnh giảm chi");
                          return (
                            <tr key={entry.id}>
                              <td style={{ fontWeight: 700, color }}>
                                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                                  {isCredit ? <Plus size={13} /> : <Minus size={13} />}
                                  {label}
                                </span>
                              </td>
                              <td
                                style={{
                                  fontWeight: 800,
                                  fontVariantNumeric: "tabular-nums",
                                  color,
                                }}
                              >
                                {isCredit ? "+" : "−"}
                                {formatVnd(entry.amountVnd)}
                              </td>
                              <td style={{ fontVariantNumeric: "tabular-nums" }}>
                                {formatMonthLabel(entry.monthKey, locale)}
                              </td>
                              <td className="muted">{formatDate(entry.createdAt)}</td>
                              <td>{entry.note}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <Pagination
                    currentPage={currentLedgerPage}
                    totalPages={ledgerTotalPages}
                    totalItems={ledger.length}
                    pageSize={PUBLIC_LEDGER_PAGE_SIZE}
                    onPageChange={(nextPage) => {
                      setLedgerPage(nextPage);
                      scrollToListAnchor(ledgerAnchorRef.current);
                    }}
                    isEn={isEn}
                    itemLabel={isEn ? "entries" : "giao dịch"}
                  />
                </>
              )}
            </div>
          </div>
        )}
      </section>

      <section id="faq" className="card card-pad" style={{ marginTop: 22 }}>
        <div className="panel-head" style={{ flexWrap: "wrap", gap: 12 }}>
          <div>
            <span className="eyebrow">
              {isEn ? "FREQUENTLY ASKED QUESTIONS" : "FAQ – CÂU HỎI THƯỜNG GẶP"}
            </span>
            <h2 className="section-title" style={{ marginTop: 4 }}>
              {isEn
                ? `Answers about STP (${FAQ_ENTRIES.length} questions)`
                : `Giải đáp thắc mắc về STP (${FAQ_ENTRIES.length} câu hỏi)`}
            </h2>
            <p className="section-subtitle">
              {isEn
                ? "Search by keyword or filter by topic to understand how STP works, moderation, privacy, and server funding."
                : "Tìm nhanh theo từ khóa hoặc lọc theo nhóm chủ đề về tài khoản, DRL, kiểm duyệt tài liệu, bảo mật và đóng góp."}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={toggleAllFiltered}
            disabled={filteredFaqs.length === 0}
          >
            {allFilteredOpen
              ? isEn
                ? "Collapse all"
                : "Thu gọn tất cả"
              : isEn
                ? "Expand all"
                : "Mở tất cả"}
          </button>
        </div>

        <div className="faq-controls">
          <div className="search-wrap" style={{ maxWidth: 420 }}>
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              className="search-input"
              value={faqSearch}
              onChange={(e) => setFaqSearch(e.target.value)}
              placeholder={
                isEn
                  ? "Search questions (e.g., TDTU, materials, privacy, 550k)..."
                  : "Tìm câu hỏi (vd: TDTU, tài liệu, báo cáo, dữ liệu, 550.000)..."
              }
              aria-label={isEn ? "Search FAQ questions" : "Tìm kiếm câu hỏi thường gặp"}
            />
          </div>

          <div
            className="faq-category-tabs"
            role="tablist"
            aria-label={isEn ? "FAQ categories" : "Nhóm câu hỏi thường gặp"}
          >
            <button
              type="button"
              role="tab"
              aria-selected={faqCategory === "all"}
              className={`faq-cat-btn ${faqCategory === "all" ? "is-active" : ""}`}
              onClick={() => setFaqCategory("all")}
            >
              {isEn ? `All (${FAQ_ENTRIES.length})` : `Tất cả (${FAQ_ENTRIES.length})`}
            </button>
            {FAQ_CATEGORIES.map((cat) => {
              const count = FAQ_ENTRIES.filter((item) => item.category === cat.id).length;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={faqCategory === cat.id}
                  className={`faq-cat-btn ${faqCategory === cat.id ? "is-active" : ""}`}
                  onClick={() => setFaqCategory(cat.id)}
                >
                  {isEn ? cat.labelEn : cat.labelVi} ({count})
                </button>
              );
            })}
          </div>
        </div>

        {filteredFaqs.length === 0 ? (
          <div style={{ textAlign: "center", paddingBottom: 16 }}>
            <EmptyState
              icon={HelpCircle}
              title={isEn ? "No matching questions" : "Không tìm thấy câu hỏi phù hợp"}
              description={
                isEn
                  ? "Try clearing the search filter or choosing another category."
                  : "Hãy thử từ khóa khác hoặc chọn lại nhóm Tất cả."
              }
            />
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setFaqSearch("");
                setFaqCategory("all");
              }}
            >
              {isEn ? "Reset filters" : "Xóa bộ lọc"}
            </button>
          </div>
        ) : (
          <div className="faq-list">
            {filteredFaqs.map((item, idx) => {
              const isOpen = Boolean(openFaqIds[item.id]);
              const catInfo = FAQ_CATEGORIES.find((cat) => cat.id === item.category);
              const questionText = isEn ? item.questionEn : item.questionVi;
              const answerText = isEn ? item.answerEn : item.answerVi;
              const panelId = `faq-panel-${item.id}`;
              return (
                <div className={`faq-item ${isOpen ? "is-open" : ""}`} key={item.id}>
                  <button
                    type="button"
                    className="faq-trigger"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => toggleFaq(item.id)}
                  >
                    <span className="faq-index">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span className="faq-question-wrap">
                      <span className="faq-question">{questionText}</span>
                      <span className="faq-topic">
                        {catInfo ? (isEn ? catInfo.labelEn : catInfo.labelVi) : ""}
                      </span>
                    </span>
                    <ChevronDown size={18} className="faq-chevron" aria-hidden="true" />
                  </button>
                  {isOpen && (
                    <div id={panelId} className="faq-answer">
                      <p>{answerText}</p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="faq-footer-note">
          <ShieldCheck size={16} aria-hidden="true" />
          <span>
            {isEn ? "Want deeper legal details? Review our " : "Cần xem chi tiết quy định pháp lý? Đọc thêm "}
            <Link className="text-link" href="/terms">
              {isEn ? "Terms of Service" : "Điều khoản sử dụng"}
            </Link>
            {" · "}
            <Link className="text-link" href="/privacy">
              {isEn ? "Privacy Policy" : "Chính sách bảo mật"}
            </Link>
          </span>
        </div>
      </section>
    </>
  );
}
