"use client";

import Link from "next/link";
import { Fragment, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Scale, Search, X } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination, scrollToListAnchor } from "@/components/ui/pagination";
import { useApp } from "@/components/providers/app-provider";
import { TDTU_DECREES } from "@/lib/tdtu-decrees-data";

const PAGE_SIZE = 25;
const URL_PATTERN = /(https?:\/\/[^\s;,)]+)/g;

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .trim();
}

function renderMeaningWithLinks(text: string): ReactNode {
  const parts = text.split(URL_PATTERN);
  if (parts.length === 1) return text;
  return parts.map((part, index) => {
    if (part.startsWith("https://") || part.startsWith("http://")) {
      const cleaned = part.replace(/[.,;:]+$/, "");
      const trailing = part.slice(cleaned.length);
      return (
        <Fragment key={`${cleaned}-${index}`}>
          <a
            href={cleaned}
            target="_blank"
            rel="noopener noreferrer"
            className="text-link"
            style={{ wordBreak: "break-all" }}
          >
            {cleaned}
          </a>
          {trailing}
        </Fragment>
      );
    }
    return <Fragment key={index}>{part}</Fragment>;
  });
}

export default function TdtuDecreesPage() {
  const { locale } = useApp();
  const isEn = locale === "en";
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [showAll, setShowAll] = useState(false);
  const listAnchorRef = useRef<HTMLDivElement | null>(null);

  const normalizedEntries = useMemo(
    () =>
      TDTU_DECREES.map((entry) => ({
        entry,
        haystack: normalizeSearchText(
          `${entry.stt} ${entry.code} ${entry.issuedDate} ${entry.endDate} ${entry.meaning}`,
        ),
      })),
    [],
  );

  const filteredEntries = useMemo(() => {
    const queryNorm = normalizeSearchText(search);
    if (!queryNorm) return TDTU_DECREES;
    const tokens = queryNorm.split(/\s+/).filter(Boolean);
    return normalizedEntries
      .filter((item) => tokens.every((token) => item.haystack.includes(token)))
      .map((item) => item.entry);
  }, [normalizedEntries, search]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleEntries = useMemo(
    () =>
      showAll
        ? filteredEntries
        : filteredEntries.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filteredEntries, currentPage, showAll],
  );

  function handlePageChange(nextPage: number) {
    setPage(nextPage);
    scrollToListAnchor(listAnchorRef.current);
  }

  return (
    <>
      <PageHeading
        eyebrow={isEn ? "TDTU REGULATIONS" : "LUẬT & VĂN BẢN TDTU"}
        title={isEn ? "TDTU Decrees & Documents" : "Danh mục nghị định & văn bản TDTU"}
        description={
          isEn
            ? `Search and browse all ${TDTU_DECREES.length} compiled TDTU regulations, decisions, decrees, and reference links.`
            : `Tra cứu nhanh ${TDTU_DECREES.length} nghị quyết, quyết định, nghị định, thông tư và tài liệu tham khảo của TDTU.`
        }
        action={
          <Link href="/drl" className="btn btn-outline">
            <ArrowLeft size={15} aria-hidden="true" />
            {isEn ? "Back to DRL" : "Quay lại DRL"}
          </Link>
        }
      />

      <section ref={listAnchorRef} className="card card-pad pagination-anchor">
        <div className="panel-head" style={{ flexWrap: "wrap", gap: 12 }}>
          <div>
            <h2 className="section-title">
              {search.trim()
                ? isEn
                  ? `Search results (${filteredEntries.length} / ${TDTU_DECREES.length})`
                  : `Kết quả tìm kiếm (${filteredEntries.length} / ${TDTU_DECREES.length} mục)`
                : isEn
                  ? `All documents (${TDTU_DECREES.length} items)`
                  : `Danh sách văn bản (${TDTU_DECREES.length} mục)`}
            </h2>
            <p className="section-subtitle">
              {showAll
                ? isEn
                  ? `Showing all ${filteredEntries.length} matching entries.`
                  : `Đang hiển thị toàn bộ ${filteredEntries.length} mục phù hợp.`
                : isEn
                  ? `Page ${currentPage}/${totalPages} · ${PAGE_SIZE} items per page.`
                  : `Trang ${currentPage}/${totalPages} · ${PAGE_SIZE} mục mỗi trang.`}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              setShowAll((prev) => !prev);
              setPage(1);
            }}
            disabled={filteredEntries.length === 0}
          >
            {showAll
              ? isEn
                ? `Paginate (${PAGE_SIZE}/page)`
                : `Phân trang (${PAGE_SIZE}/trang)`
              : isEn
                ? "Show all"
                : "Hiện tất cả"}
          </button>
        </div>

        <div className="toolbar" style={{ marginBottom: 16 }} role="search">
          <div className="search-wrap" style={{ maxWidth: 540 }}>
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              className="search-input"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder={
                isEn
                  ? "Search by No., document code, date, or meaning..."
                  : "Tìm theo STT, số hiệu, ngày ban hành, ngày kết thúc hoặc ý nghĩa..."
              }
              aria-label={isEn ? "Search TDTU decrees" : "Tìm kiếm nghị định TDTU"}
            />
          </div>
          {search.trim() && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setSearch("");
                setPage(1);
              }}
            >
              <X size={15} aria-hidden="true" />
              {isEn ? "Clear" : "Xóa tìm"}
            </button>
          )}
        </div>

        {visibleEntries.length === 0 ? (
          <EmptyState
            icon={Scale}
            title={isEn ? "No matching documents" : "Không tìm thấy văn bản phù hợp"}
            description={
              isEn
                ? "Try another document number, date, or keyword."
                : "Hãy thử tìm bằng số hiệu, ngày ban hành hoặc từ khóa khác."
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 64 }}>STT</th>
                    <th style={{ minWidth: 170 }}>{isEn ? "Document No." : "Số hiệu"}</th>
                    <th style={{ minWidth: 120, whiteSpace: "nowrap" }}>
                      {isEn ? "Issued Date" : "Ngày ban hành"}
                    </th>
                    <th style={{ minWidth: 115, whiteSpace: "nowrap" }}>
                      {isEn ? "End Date" : "Ngày kết thúc"}
                    </th>
                    <th style={{ minWidth: 280 }}>{isEn ? "Meaning / Summary" : "Ý nghĩa"}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleEntries.map((item) => (
                    <tr key={item.stt}>
                      <td style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                        {item.stt}
                      </td>
                      <td style={{ fontWeight: 700, color: "var(--blue-ink)", overflowWrap: "anywhere" }}>
                        {item.code}
                      </td>
                      <td style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                        {item.issuedDate}
                      </td>
                      <td style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                        {item.endDate !== "x" ? (
                          <span className="badge badge-amber">{item.endDate}</span>
                        ) : (
                          item.endDate
                        )}
                      </td>
                      <td style={{ lineHeight: 1.55, overflowWrap: "anywhere" }}>
                        {renderMeaningWithLinks(item.meaning)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {!showAll && (
              <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                totalItems={filteredEntries.length}
                pageSize={PAGE_SIZE}
                onPageChange={handlePageChange}
                isEn={isEn}
                itemLabel={isEn ? "items" : "mục"}
              />
            )}
          </>
        )}
      </section>
    </>
  );
}
