"use client";

import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

type Props = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
};

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Plain Obsidian-styled modal with dialog semantics + focus management.
 * Pattern (open/close + Escape) adapted from rl_components/chat/components/add-link-modal.tsx;
 * the chrome is fresh because Radix Dialog isn't a dep here.
 */
export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  width = 560,
}: Props) {
  const titleId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  // Hold the latest onClose in a ref so this effect depends only on `open`.
  // Callers pass an inline onClose whose identity changes every render; if it
  // were an effect dependency, every keystroke would re-run initial focus and
  // yank focus onto the close button.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    // Remember the previously-focused element so we can restore it on close.
    previousFocusRef.current =
      typeof document !== "undefined"
        ? (document.activeElement as HTMLElement | null)
        : null;

    // Initial focus: respect an autoFocus child (e.g. the rename input); only
    // fall back to the close button when nothing inside the dialog took focus.
    requestAnimationFrame(() => {
      const root = containerRef.current;
      if (root && root.contains(document.activeElement)) return;
      closeBtnRef.current?.focus();
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
      } else if (e.key === "Tab") {
        // Focus trap: cycle tab through focusables inside the dialog.
        const root = containerRef.current;
        if (!root) return;
        const nodes = Array.from(
          root.querySelectorAll<HTMLElement>(FOCUSABLE),
        ).filter((el) => !el.hasAttribute("aria-hidden"));
        if (nodes.length === 0) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      // Restore focus to whatever had it before the modal opened.
      previousFocusRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-obs-bgAlt rounded-lg border border-white/10 shadow-2xl flex flex-col"
        style={{ width }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pt-4 pb-3">
          <h2 id={titleId} className="text-[16px] font-semibold text-obs-textNormal">
            {title}
          </h2>
          <button
            ref={closeBtnRef}
            onClick={onClose}
            aria-label="Close"
            className="w-7 h-7 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.067]"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
        <div className="px-5 py-2">{children}</div>
        {footer ? <div className="px-5 py-4">{footer}</div> : null}
      </div>
    </div>
  );
}
