"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpDown, Check } from "lucide-react";

export type SortOption = "newest" | "oldest" | "recent";

type SortDropdownProps = {
  value: SortOption;
  onChange: (next: SortOption) => void;
  isEn?: boolean;
};

const SORT_OPTIONS: Array<{ value: SortOption; vi: string; en: string }> = [
  { value: "newest", vi: "Mới nhất", en: "Newest" },
  { value: "oldest", vi: "Cũ nhất", en: "Oldest" },
  { value: "recent", vi: "Tương tác mới", en: "Recent activity" },
];

export function SortDropdown({ value, onChange, isEn = false }: SortDropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const activeOption = SORT_OPTIONS.find((item) => item.value === value) || SORT_OPTIONS[0];
  const label = isEn
    ? `Sort: ${activeOption.en}`
    : `Sắp xếp: ${activeOption.vi}`;

  return (
    <div ref={rootRef} className="sort-dropdown">
      <button
        type="button"
        className={`sort-dropdown-trigger ${value !== "newest" ? "is-active" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => setOpen((current) => !current)}
      >
        <ArrowUpDown size={17} aria-hidden="true" />
      </button>

      {open && (
        <div
          className="sort-dropdown-menu"
          role="menu"
          aria-label={isEn ? "Sort order" : "Thứ tự sắp xếp"}
        >
          {SORT_OPTIONS.map((option) => {
            const selected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                className={`sort-dropdown-item ${selected ? "is-selected" : ""}`}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              >
                <span>{isEn ? option.en : option.vi}</span>
                {selected && <Check size={14} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
