"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  open: boolean;
  /** Footnote label (the `N` inside `[^N]`). Displayed in the placeholder. */
  label: string;
  /** Initial definition text — what's currently after `[^N]: ` in the doc. */
  initial: string;
  /** Viewport coordinates where the popup should anchor (bottom of the ref). */
  x: number;
  y: number;
  onClose: () => void;
  /** Fires when the user commits a new definition text. Empty string allowed. */
  onSave: (text: string) => void;
};

// Small floating editor that lets the user type a footnote's definition right
// next to its reference, instead of scrolling to the bottom of the document.
// Triggered by clicking on a `[^N]` token in the source textarea.
export function FootnotePopup({
  open,
  label,
  initial,
  x,
  y,
  onClose,
  onSave,
}: Props) {
  const [draft, setDraft] = useState(initial);
  const taRef = useRef<HTMLTextAreaElement>(null);

  // Re-seed every time the popup opens so it shows the latest definition for
  // whichever footnote was just clicked (not the previous one).
  useEffect(() => {
    if (open) {
      setDraft(initial);
      // Defer focus until after layout so the textarea actually exists.
      queueMicrotask(() => {
        const ta = taRef.current;
        if (!ta) return;
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      });
    }
  }, [open, initial, label]);

  // Auto-resize the textarea to fit its content (mirrors the SourceTextarea
  // auto-grow trick: reset → set to scrollHeight every value change).
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${ta.scrollHeight}px`;
  }, [draft, open]);

  if (!open) return null;

  const commit = () => {
    onSave(draft);
    onClose();
  };

  return (
    <>
      {/* Click-outside catcher. A transparent fullscreen layer so dismissing
          the popup is a single click anywhere else; the popup itself stops
          mousedown so its own clicks don't dismiss. */}
      <div
        className="fixed inset-0 z-40"
        onMouseDown={onClose}
        aria-hidden
      />
      <div
        role="dialog"
        aria-label={`Edit footnote ${label}`}
        onMouseDown={(e) => e.stopPropagation()}
        className="fixed z-50 w-[480px] max-w-[80vw] rounded-md border border-white/15 bg-obs-bgAlt shadow-2xl p-2"
        // Clamp x so the popup doesn't get pushed off the right edge for
        // far-right footnote references.
        style={{
          left: Math.min(x, (typeof window === "undefined" ? 9999 : window.innerWidth) - 500),
          top: y,
        }}
      >
        <textarea
          ref={taRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              // Plain Enter commits; Shift+Enter inserts a newline (multi-line
              // footnote definitions are valid).
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
          onBlur={commit}
          placeholder={`Footnote ${label}`}
          spellCheck={false}
          rows={1}
          className="w-full resize-none bg-transparent outline-none text-[13.5px] text-obs-textNormal placeholder:text-obs-textFaint px-2 py-1 leading-relaxed"
        />
      </div>
    </>
  );
}
