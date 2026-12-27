"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { ChevronDown, HelpCircle, Search, ShieldCheck } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination, scrollToListAnchor } from "@/components/ui/pagination";
import { useApp } from "@/components/providers/app-provider";
import {
  FAQ_CATEGORIES,
  FAQ_ENTRIES,
  type FaqCategoryId,
} from "@/lib/about/faq-data";

const FAQ_PAGE_SIZE = 10;

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .trim();
}

export default function FaqPage() {
  const { locale } = useApp();
  const isEn = locale === "en";

  const [faqCategory, setFaqCategory] = useState<"all" | FaqCategoryId>("all");
  const [faqSearch, setFaqSearch] = useState("");
  const [page, setPage] = useState(1);
  const [openFaqIds, setOpenFaqIds] = useState<Record<string, boolean>>({
    "official-tdtu": true,
  });
  const listAnchorRef = useRef<HTMLDivElement | null>(null);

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

  const totalPages = Math.max(1, Math.ceil(filteredFaqs.length / FAQ_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedFaqs = useMemo(
    () => filteredFaqs.slice((currentPage - 1) * FAQ_PAGE_SIZE, currentPage * FAQ_PAGE_SIZE),
    [filteredFaqs, currentPage],
  );

  const allCurrentOpen = useMemo(
    () => pagedFaqs.length > 0 && pagedFaqs.every((entry) => Boolean(openFaqIds[entry.id])),
    [pagedFaqs, openFaqIds],
  );

  function toggleFaq(id: string) {
    setOpenFaqIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function toggleAllCurrentPage() {
    setOpenFaqIds((prev) => {
      const next = { ...prev };
      for (const item of pagedFaqs) next[item.id] = !allCurrentOpen;
      return next;
    });
  }

  function handlePageChange(nextPage: number) {
    setPage(nextPage);
    scrollToListAnchor(listAnchorRef.current);
  }

  return (
    <>
      <PageHeading
        eyebrow={isEn ? "FREQUENTLY ASKED QUESTIONS" : "FAQ – CÂU HỎI THƯỜNG GẶP"}
        title={isEn ? "FAQ & Help Center" : "FAQ — Câu hỏi thường gặp"}
        description={
          isEn
            ? `Browse ${FAQ_ENTRIES.length} concise answers across 10 per page about STP accounts, DRL, materials, tools, privacy, redeem codes, and donations.`
            : `Tổng hợp ${FAQ_ENTRIES.length} câu hỏi và giải đáp chi tiết (10 câu mỗi trang) về tài khoản, điểm rèn luyện DRL, tài liệu, Tool, bảo mật, Redeem code và minh bạch đóng góp.`
        }
      />

      <section ref={listAnchorRef} className="card card-pad pagination-anchor">
        <div className="panel-head" style={{ flexWrap: "wrap", gap: 12 }}>
          <div>
            <h2 className="section-title">
              {isEn
                ? `Answers about STP (${filteredFaqs.length} questions)`
                : `Giải đáp thắc mắc về STP (${filteredFaqs.length} câu hỏi)`}
            </h2>
            <p className="section-subtitle">
              {isEn
                ? `Page ${currentPage}/${totalPages} · ${FAQ_PAGE_SIZE} questions per page.`
                : `Trang ${currentPage}/${totalPages} · Hiển thị ${FAQ_PAGE_SIZE} câu mỗi trang.`}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={toggleAllCurrentPage}
            disabled={pagedFaqs.length === 0}
          >
            {allCurrentOpen
              ? isEn
                ? "Collapse page"
                : "Thu gọn trang này"
              : isEn
                ? "Expand page"
                : "Mở hết trang này"}
          </button>
        </div>

        <div className="faq-controls">
          <div className="search-wrap" style={{ maxWidth: 420 }}>
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              className="search-input"
              value={faqSearch}
              onChange={(e) => {
                setFaqSearch(e.target.value);
                setPage(1);
              }}
              placeholder={
                isEn
                  ? "Search questions (e.g., TDTU, DRL, redeem, privacy)..."
                  : "Tìm câu hỏi (vd: TDTU, DRL, redeem code, bảo mật)..."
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
              onClick={() => {
                setFaqCategory("all");
                setPage(1);
              }}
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
                  onClick={() => {
                    setFaqCategory(cat.id);
                    setPage(1);
                  }}
                >
                  {isEn ? cat.labelEn : cat.labelVi} ({count})
                </button>
              );
            })}
          </div>
        </div>

        {pagedFaqs.length === 0 ? (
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
                setPage(1);
              }}
            >
              {isEn ? "Reset filters" : "Xóa bộ lọc"}
            </button>
          </div>
        ) : (
          <>
            <div className="faq-list">
              {pagedFaqs.map((item, idx) => {
                const isOpen = Boolean(openFaqIds[item.id]);
                const catInfo = FAQ_CATEGORIES.find((cat) => cat.id === item.category);
                const questionText = isEn ? item.questionEn : item.questionVi;
                const answerText = isEn ? item.answerEn : item.answerVi;
                const globalIndex = (currentPage - 1) * FAQ_PAGE_SIZE + idx + 1;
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
                        {String(globalIndex).padStart(2, "0")}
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

            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              totalItems={filteredFaqs.length}
              pageSize={FAQ_PAGE_SIZE}
              onPageChange={handlePageChange}
              isEn={isEn}
              itemLabel={isEn ? "questions" : "câu hỏi"}
            />
          </>
        )}

        <div className="faq-footer-note">
          <ShieldCheck size={16} aria-hidden="true" />
          <span>
            {isEn ? "Need more details? Visit " : "Cần thêm thông tin? Xem thêm "}
            <Link className="text-link" href="/about">
              {isEn ? "About STP" : "Giới thiệu STP"}
            </Link>
            {" · "}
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
