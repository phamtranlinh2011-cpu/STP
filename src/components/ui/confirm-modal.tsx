"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

type ConfirmModalProps = {
  open: boolean;
  eyebrow?: string;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  tone?: "primary" | "danger";
  busy?: boolean;
  confirmDisabled?: boolean;
  children?: ReactNode;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
};

export function ConfirmModal({
  open,
  eyebrow = "STP CONFIRMATION",
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = "primary",
  busy = false,
  confirmDisabled = false,
  children,
  onConfirm,
  onClose,
}: ConfirmModalProps) {
  const titleId = useId();
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      if (!children) confirmBtnRef.current?.focus();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, busy, onClose, children]);

  if (!open) return null;

  return (
    <div
      className="forum-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <section
        className="forum-composer-modal confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="forum-composer-head">
          <div>
            <span className="eyebrow">{eyebrow}</span>
            <h2 id={titleId}>{title}</h2>
          </div>
          <button
            type="button"
            className="forum-modal-close"
            onClick={onClose}
            disabled={busy}
            aria-label={cancelLabel}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="confirm-modal-body">
          <p className="confirm-modal-desc">{description}</p>
          {children}
          <div className="forum-composer-actions">
            <button
              type="button"
              className="btn btn-outline"
              onClick={onClose}
              disabled={busy}
            >
              {cancelLabel}
            </button>
            <button
              ref={confirmBtnRef}
              type="button"
              className={`btn ${tone === "danger" ? "btn-danger" : "btn-primary"}`}
              disabled={busy || confirmDisabled}
              onClick={() => void onConfirm()}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
