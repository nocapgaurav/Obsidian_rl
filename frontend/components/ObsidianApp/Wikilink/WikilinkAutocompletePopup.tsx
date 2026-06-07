"use client";

// Floating list rendered next to the cursor while the user types `[[…`.
// Purely presentational — the parent owns the open / items / selected-index
// state and is responsible for advancing selection on arrow keys (those
// keystrokes are routed by the suggestion plugin's onKeyDown handler).

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import type { VaultItem } from "../types";

const VIEWPORT_MARGIN = 8;

export interface WikilinkAutocompletePopupProps {
  open: boolean;
  /** Viewport coordinates of the trigger position (top-left corner of where
   *  to render). Parent computes via `editor.view.coordsAtPos(range.from)`. */
  coords: { left: number; top: number; bottom: number } | null;
  /** Filtered + capped items to display. */
  items: VaultItem[];
  /** Whether to offer "Create '<query>'" as an extra entry at the end. */
  showCreateOption: boolean;
  /** The current query (text after `[[`), used in the "Create" label. */
  query: string;
  selectedIndex: number;
  onSelect: (index: number) => void;
  /** Hover updates selected index for keyboard/mouse parity. */
  onHover: (index: number) => void;
}

export function WikilinkAutocompletePopup({
  open,
  coords,
  items,
  showCreateOption,
  query,
  selectedIndex,
  onSelect,
  onHover,
}: WikilinkAutocompletePopupProps) {
  const listRef = useRef<HTMLDivElement>(null);

  // Keep the highlighted row scrolled into view as arrow keys advance it.
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-idx="${selectedIndex}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex, open]);

  // Clamp the popup so it never overflows the viewport. Defaults to the
  // requested cursor-relative position, then on layout effect we measure
  // the rendered box and either shift it left or flip it ABOVE the cursor
  // line when there isn't room below. `useLayoutEffect` keeps the
  // correction synchronous with the first paint so the user never sees the
  // off-screen frame.
  const [adjusted, setAdjusted] = useState<{ left: number; top: number } | null>(
    null,
  );
  useLayoutEffect(() => {
    if (!open || !coords) {
      setAdjusted(null);
      return;
    }
    const el = listRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = coords.left;
    let top = coords.bottom + 4;
    // Right-edge clamp — slide the popup left so its right edge sits
    // VIEWPORT_MARGIN inside the viewport.
    if (left + rect.width + VIEWPORT_MARGIN > vw) {
      left = Math.max(VIEWPORT_MARGIN, vw - rect.width - VIEWPORT_MARGIN);
    }
    // Bottom-edge clamp — when there isn't room below the cursor, flip
    // ABOVE it (anchored to coords.top - height - 4). If neither side fits
    // (very short viewports), pin to the top edge so the user still sees
    // the first rows even if the tail clips.
    if (top + rect.height + VIEWPORT_MARGIN > vh) {
      const above = coords.top - rect.height - 4;
      top = above >= VIEWPORT_MARGIN ? above : VIEWPORT_MARGIN;
    }
    setAdjusted({ left, top });
  }, [open, coords, items.length, showCreateOption]);

  if (!open || !coords) return null;

  const total = items.length + (showCreateOption ? 1 : 0);
  if (total === 0) return null;

  // First paint uses raw coords. `visibility: hidden` keeps the box laid out
  // (so getBoundingClientRect is accurate) but invisible until the
  // useLayoutEffect above swaps in the clamped coords — no flash off-screen.
  const style: React.CSSProperties = {
    position: "fixed",
    left: adjusted?.left ?? coords.left,
    top: adjusted?.top ?? coords.bottom + 4,
    zIndex: 60,
    visibility: adjusted ? "visible" : "hidden",
  };

  return (
    <div
      ref={listRef}
      style={style}
      className={cn(
        "min-w-[260px] max-w-[420px] max-h-[280px] overflow-auto",
        "bg-[#2a2a2a] border border-black/40 rounded-md shadow-[0_10px_30px_rgba(0,0,0,0.5)]",
        "py-1 text-[13px] text-[color:var(--obs-text,#dcddde)]",
      )}
      // The editor stays focused; clicks here would steal focus otherwise.
      // Suppressing mousedown prevents the editor blur that would otherwise
      // close the suggestion before the click resolves.
      onMouseDown={(e) => e.preventDefault()}
    >
      {items.map((it, i) => (
        <button
          key={it.id}
          data-idx={i}
          type="button"
          onClick={() => onSelect(i)}
          onMouseEnter={() => onHover(i)}
          className={cn(
            "flex w-full items-center gap-2 px-3 py-1.5 text-left",
            i === selectedIndex
              ? "bg-white/[0.067] text-[color:var(--obs-text,#dcddde)]"
              : "hover:bg-white/[0.04]",
          )}
        >
          <span className="truncate">{it.name}</span>
          {it.parent_path ? (
            <span className="ml-auto truncate text-[11px] text-[color:var(--obs-text-faint,#888)]">
              {it.parent_path}
            </span>
          ) : null}
        </button>
      ))}
      {showCreateOption ? (
        <button
          data-idx={items.length}
          type="button"
          onClick={() => onSelect(items.length)}
          onMouseEnter={() => onHover(items.length)}
          className={cn(
            "flex w-full items-center gap-2 px-3 py-1.5 text-left italic",
            items.length === selectedIndex
              ? "bg-white/[0.067] text-[color:var(--obs-text,#dcddde)]"
              : "text-[color:var(--obs-text-faint,#888)] hover:bg-white/[0.04]",
          )}
        >
          Create <span className="not-italic font-medium">&quot;{query}&quot;</span>
        </button>
      ) : null}
    </div>
  );
}
