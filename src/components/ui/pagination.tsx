"use client";

import { ChevronLeft, ChevronRight, Loader2, Plus } from "lucide-react";

type PaginationProps = {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  isEn?: boolean;
  itemLabel?: string;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
};

type PageToken = number | "ellipsis-left" | "ellipsis-right";

function buildPageTokens(currentPage: number, totalPages: number): PageToken[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  const tokens: PageToken[] = [1];
  const windowStart = Math.max(2, currentPage - 1);
  const windowEnd = Math.min(totalPages - 1, currentPage + 1);

  if (windowStart > 2) {
    tokens.push("ellipsis-left");
  }
  for (let page = windowStart; page <= windowEnd; page += 1) {
    tokens.push(page);
  }
  if (windowEnd < totalPages - 1) {
    tokens.push("ellipsis-right");
  }
  tokens.push(totalPages);
  return tokens;
}

export function Pagination({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  isEn = false,
  itemLabel,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
}: PaginationProps) {
  if (totalItems === 0 && !hasMore) return null;
  if (totalPages <= 1 && !hasMore) return null;

  const safePage = Math.min(Math.max(1, currentPage), Math.max(1, totalPages));
  const startItem = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(totalItems, safePage * pageSize);
  const tokens = buildPageTokens(safePage, Math.max(1, totalPages));
  const unit = itemLabel || (isEn ? "items" : "mục");

  return (
    <nav
      className="pagination-bar"
      aria-label={isEn ? "Pagination" : "Phân trang"}
    >
      <div className="pagination-meta">
        {isEn ? (
          <>
            Showing <strong>{startItem}–{endItem}</strong> / <strong>{totalItems}</strong> {unit}
            {hasMore ? "+" : ""} · Page <strong>{safePage}</strong>/{Math.max(1, totalPages)}
          </>
        ) : (
          <>
            Hiển thị <strong>{startItem}–{endItem}</strong> / <strong>{totalItems}</strong> {unit}
            {hasMore ? "+" : ""} · Trang <strong>{safePage}</strong>/{Math.max(1, totalPages)}
          </>
        )}
      </div>

      <div className="pagination-actions">
        {totalPages > 1 && (
          <div className="pagination-controls">
            <button
              type="button"
              className="btn btn-outline pagination-btn"
              disabled={safePage <= 1}
              onClick={() => onPageChange(safePage - 1)}
              aria-label={isEn ? "Previous page" : "Trang trước"}
              title={isEn ? "Previous page" : "Trang trước"}
            >
              <ChevronLeft size={15} aria-hidden="true" />
            </button>

            {tokens.map((token) =>
              typeof token === "number" ? (
                <button
                  key={token}
                  type="button"
                  className={`btn pagination-btn ${token === safePage ? "btn-primary" : "btn-outline"}`}
                  aria-current={token === safePage ? "page" : undefined}
                  aria-label={isEn ? `Page ${token}` : `Trang ${token}`}
                  onClick={() => onPageChange(token)}
                >
                  {token}
                </button>
              ) : (
                <span key={token} className="pagination-ellipsis" aria-hidden="true">
                  …
                </span>
              ),
            )}

            <button
              type="button"
              className="btn btn-outline pagination-btn"
              disabled={safePage >= totalPages}
              onClick={() => onPageChange(safePage + 1)}
              aria-label={isEn ? "Next page" : "Trang sau"}
              title={isEn ? "Next page" : "Trang sau"}
            >
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>
        )}

        {hasMore && onLoadMore && (
          <button
            type="button"
            className="btn btn-outline pagination-load-more"
            disabled={loadingMore}
            onClick={onLoadMore}
          >
            {loadingMore ? (
              <>
                <Loader2 size={14} className="spin" aria-hidden="true" />
                {isEn ? "Loading..." : "Đang tải..."}
              </>
            ) : (
              <>
                <Plus size={14} aria-hidden="true" />
                {isEn ? "Load older" : "Tải thêm cũ hơn"}
              </>
            )}
          </button>
        )}
      </div>
    </nav>
  );
}

export function scrollToListAnchor(element: HTMLElement | null) {
  if (!element || typeof window === "undefined") return;
  const reducedMotion =
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.documentElement.dataset.reducedMotion === "true";
  element.scrollIntoView({
    behavior: reducedMotion ? "auto" : "smooth",
    block: "start",
  });
}
