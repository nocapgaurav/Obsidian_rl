"use client";

// Result-count popover for the Bases toolbar. Matches Obsidian's UI:
//
//   Limit number of results
//   [number input        ]
//   ↻ Show all
//   📋 Copy to clipboard
//
// (Obsidian's "Export CSV..." is intentionally not in this build.)
//
// The number input commits live with a 400ms debounce so rapid typing
// doesn't thrash the backend. Show all commits null immediately. Copy
// dumps the current rows to the clipboard as tab-separated values
// (Obsidian's convention — pastes cleanly into spreadsheets).

import { Clipboard, RotateCcw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

import { computePopoverPlacement, useScrollLock } from "./useFloatingPosition";

export interface LimitPopoverProps {
  open: boolean;
  anchorRect: { left: number; top: number; bottom: number } | null;
  /** Current committed limit (null = show all). */
  current: number | null;
  /** Total unfiltered row count for the "Show all (N)" suffix. */
  totalCount?: number | null;
  onCommit: (next: number | null) => void;
  onCopyClipboard: () => void | Promise<void>;
  onClose: () => void;
  banner?: string | null;
  onDismissBanner?: () => void;
}

export function LimitPopover({
  open,
  anchorRect,
  current,
  totalCount,
  onCommit,
  onCopyClipboard,
  onClose,
  banner,
  onDismissBanner,
}: LimitPopoverProps) {
  // Empty string when limit is null so the input shows just the placeholder.
  const [draft, setDraft] = useState<string>(current == null ? "" : String(current));
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCommittedRef = useRef<number | null>(current);
  // Brief inline toast for "Copied" feedback (no global toast system to lean on).
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(current == null ? "" : String(current));
    lastCommittedRef.current = current;
    queueMicrotask(() => inputRef.current?.focus());
  }, [open, current]);

  function scheduleCommit(rawDraft: string) {
    if (commitTimer.current) clearTimeout(commitTimer.current);
    // Short debounce — limit is a client-side slice, the only reason to
    // coalesce is to avoid PATCH thrash on the .base YAML. 120ms is
    // small enough that the toolbar's "N of M results" label feels
    // dynamic as the user types each digit, but still batches a
    // burst of keystrokes into one save.
    commitTimer.current = setTimeout(() => {
      const next = parseLimit(rawDraft);
      if (next === lastCommittedRef.current) return;
      lastCommittedRef.current = next;
      onCommit(next);
    }, 120);
  }

  useEffect(() => {
    return () => {
      if (commitTimer.current) clearTimeout(commitTimer.current);
    };
  }, []);

  // Click-outside flushes any pending commit then closes.
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!containerRef.current) return;
      if (!containerRef.current.contains(e.target as Node)) {
        if (commitTimer.current) {
          clearTimeout(commitTimer.current);
          commitTimer.current = null;
          const next = parseLimit(draft);
          if (next !== lastCommittedRef.current) {
            lastCommittedRef.current = next;
            onCommit(next);
          }
        }
        onClose();
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open, onClose, onCommit, draft]);

  useScrollLock(open, containerRef);

  useScrollLock(open, containerRef);

  if (!open || !anchorRect) return null;

  function showAll() {
    if (commitTimer.current) {
      clearTimeout(commitTimer.current);
      commitTimer.current = null;
    }
    setDraft("");
    if (lastCommittedRef.current !== null) {
      lastCommittedRef.current = null;
      onCommit(null);
    }
  }

  async function copy() {
    try {
      await onCopyClipboard();
      setCopyFeedback("Copied");
      setTimeout(() => setCopyFeedback(null), 1200);
    } catch {
      setCopyFeedback("Copy failed");
      setTimeout(() => setCopyFeedback(null), 1800);
    }
  }

  // Clamp left so the popover never spills past the viewport's right
  // edge. Auto-flips above the trigger when there isn't room below.
  const W = typeof window !== "undefined" ? window.innerWidth : 1200;
  const popoverWidth = Math.min(320, W - 16);
  const placement = computePopoverPlacement(anchorRect, popoverWidth, {
    estimatedHeight: containerRef.current?.offsetHeight ?? 220,
  });
  const style: React.CSSProperties = {
    position: "fixed",
    left: placement.left,
    top: placement.top,
    zIndex: 60,
    width: "min(320px, calc(100vw - 16px))",
    maxHeight: `${placement.maxHeight}px`,
    overflowY: "auto",
  };

  // Portal so the popover escapes any ancestor `transform` (canvas pan/
  // zoom wrapper) that would otherwise claim the containing block for
  // its `position: fixed`.
  if (typeof document === "undefined") return null;
  // Isolate the popover from the React tree above it. The portal moves
  // the DOM to document.body, but React synthetic events still bubble
  // through the React parent chain — which in a canvas embed includes
  // CanvasView, whose mousedown handlers start a drag / steal focus.
  // Native document listeners (click-outside, scroll lock) bubble at
  // the DOM level and are unaffected by these synthetic-event stops.
  const isolate = (e: React.SyntheticEvent) => e.stopPropagation();
  return createPortal(
    <div
      ref={containerRef}
      style={style}
      className={cn(
        "rounded-md border border-black/40",
        "bg-[#2a2a2a] shadow-[0_10px_30px_rgba(0,0,0,0.5)]",
        "text-[13px] text-[color:var(--obs-text,#dcddde)]",
      )}
      onMouseDown={isolate}
      onMouseUp={isolate}
      onClick={isolate}
      onDoubleClick={isolate}
      onPointerDown={isolate}
      onKeyDown={isolate}
      onWheel={isolate}
    >
      {banner ? (
        <div className="flex items-start gap-2 border-b border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-[12px] text-yellow-200">
          <span className="flex-1">{banner}</span>
          {onDismissBanner ? (
            <button
              type="button"
              onClick={onDismissBanner}
              aria-label="Dismiss"
              className="opacity-60 hover:opacity-100"
            >
              <X className="h-3 w-3" strokeWidth={2} />
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="p-2.5 space-y-2">
        <div className="text-[12px] text-[color:var(--obs-text-muted,#a3a3a3)]">
          Limit number of results
        </div>

        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          value={draft}
          onChange={(e) => {
            // Strip non-digits so the parseLimit pass never receives garbage
            // and the field can't show stray characters. Obsidian's field is
            // numeric-only; matching that here removes the native number-input
            // spinner buttons (which made our field look "clipped").
            const v = e.target.value.replace(/[^0-9]/g, "");
            setDraft(v);
            scheduleCommit(v);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (commitTimer.current) {
                clearTimeout(commitTimer.current);
                commitTimer.current = null;
              }
              const next = parseLimit(draft);
              if (next !== lastCommittedRef.current) {
                lastCommittedRef.current = next;
                onCommit(next);
              }
              onClose();
            }
          }}
          placeholder="e.g. 10"
          className={cn(
            "w-full rounded bg-white/[0.04] px-2 py-1 outline-none",
            "text-[color:var(--obs-text,#dcddde)] placeholder:text-[color:var(--obs-text-faint,#666)]",
            "hover:bg-white/[0.06] focus:bg-white/[0.06]",
          )}
        />

        <button
          type="button"
          onClick={showAll}
          disabled={current == null && parseLimit(draft) == null}
          className={cn(
            "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left",
            "text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.04]",
            "disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent",
          )}
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0 opacity-70" strokeWidth={1.75} />
          <span>
            Show all
            {typeof totalCount === "number" ? ` (${totalCount})` : null}
          </span>
        </button>

        <button
          type="button"
          onClick={() => void copy()}
          className={cn(
            "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left",
            "text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.04]",
          )}
        >
          <Clipboard className="h-3.5 w-3.5 shrink-0 opacity-70" strokeWidth={1.75} />
          <span>Copy to clipboard</span>
          {copyFeedback ? (
            <span className="ml-auto text-[11px] text-[color:var(--obs-text-faint,#888)]">
              {copyFeedback}
            </span>
          ) : null}
        </button>
      </div>
    </div>,
    document.body,
  );
}

function parseLimit(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.floor(n);
}
