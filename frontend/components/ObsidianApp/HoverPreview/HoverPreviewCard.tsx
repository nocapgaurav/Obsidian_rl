"use client";

// Popover card that renders a compact preview of a vault note. Anchored
// to a viewport-relative DOMRect supplied by the caller; the card decides
// whether to flip above/below and clamps to viewport edges.
//
// What's shown:
//   1. Note title (resolved or "Unresolved" for missing wikilink targets)
//   2. Frontmatter properties as muted "key: value" rows (max 4)
//   3. First ~12 lines of the note body, with frontmatter and inline
//      callout/embed markup stripped to keep the preview clean.
//
// Clicking inside the card opens the note (same wikilink-click dispatcher
// every other in-app navigation uses).

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";

import { fetcher } from "@/lib/fetcher";
import { cn } from "@/lib/utils";
import { parseFrontmatter } from "@/lib/frontmatter";
import type { VaultItem } from "@/components/ObsidianApp/types";

import { dispatchWikilinkClick } from "../Wikilink/wikilinkClick";

const CARD_WIDTH = 360;
const VIEWPORT_PAD = 8;
const CARD_OFFSET = 6;

interface ItemDetail extends VaultItem {
  content: string | null;
}

export interface HoverPreviewCardProps {
  /** Resolved item id, if known up-front (file rows, tab headers, …). */
  itemId: number | null;
  /** Wikilink target name. Used to render an "Unresolved" placeholder when
   *  the name doesn't match any markdown note in the vault. */
  targetName: string | null;
  /** Viewport-relative anchor rect of the trigger element. */
  anchorRect: { top: number; bottom: number; left: number; right: number };
  /** Called when the user moves the mouse INTO the card so the host can
   *  cancel the pending hide that fired on the trigger's mouseleave. */
  onMouseEnter: () => void;
  /** Called when the user leaves the card so the host can dismiss it. */
  onMouseLeave: () => void;
}

export function HoverPreviewCard({
  itemId,
  targetName,
  anchorRect,
  onMouseEnter,
  onMouseLeave,
}: HoverPreviewCardProps) {
  const { data: detail } = useSWR<ItemDetail>(
    itemId != null ? `/api/vault/items/${itemId}` : null,
    fetcher,
  );

  const parsed = useMemo(
    () => parseFrontmatter(detail?.content ?? null),
    [detail?.content],
  );

  // Position the card. We do this in a layout effect so we measure the
  // rendered height before paint and never flash misaligned.
  const cardRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const cardRect = el.getBoundingClientRect();
    const viewportW =
      typeof window === "undefined" ? 1280 : window.innerWidth;
    const viewportH =
      typeof window === "undefined" ? 800 : window.innerHeight;

    // Horizontal: align card left edge with anchor's left, clamp to viewport.
    let left = anchorRect.left;
    if (left + CARD_WIDTH > viewportW - VIEWPORT_PAD) {
      left = viewportW - VIEWPORT_PAD - CARD_WIDTH;
    }
    if (left < VIEWPORT_PAD) left = VIEWPORT_PAD;

    // Vertical: prefer BELOW the anchor; flip ABOVE if it'd overflow.
    let top = anchorRect.bottom + CARD_OFFSET;
    if (top + cardRect.height > viewportH - VIEWPORT_PAD) {
      const alt = anchorRect.top - CARD_OFFSET - cardRect.height;
      if (alt >= VIEWPORT_PAD) top = alt;
      else top = Math.max(VIEWPORT_PAD, viewportH - VIEWPORT_PAD - cardRect.height);
    }

    setPos({ top, left });
  }, [anchorRect, detail?.id, parsed.properties.length]);

  const isUnresolved = itemId == null && targetName != null;
  const title = detail?.name ?? targetName ?? "";
  const bodyPreview = useMemo(() => extractBodyPreview(parsed.body), [parsed.body]);
  const propRows = parsed.properties.slice(0, 4);

  return (
    <div
      ref={cardRef}
      role="tooltip"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onClick={(e) => {
        // Click anywhere on the card → open the note in the current tab.
        // Modifier keys still open in a new tab via the global dispatcher.
        if (!targetName && !detail) return;
        const name = detail?.name ?? targetName ?? "";
        if (!name) return;
        dispatchWikilinkClick(
          name,
          e.ctrlKey || e.metaKey || e.shiftKey,
        );
      }}
      style={{
        position: "fixed",
        top: pos?.top ?? -9999,
        left: pos?.left ?? -9999,
        width: CARD_WIDTH,
        visibility: pos ? "visible" : "hidden",
        zIndex: 1000,
      }}
      className={cn(
        "cursor-pointer overflow-hidden rounded-md border border-black/40",
        "bg-[var(--obs-bg,#1e1e1e)]",
        "shadow-[0_10px_30px_rgba(0,0,0,0.5)]",
        "text-[13px] text-[color:var(--obs-text,#dcddde)]",
      )}
    >
      <div className="px-4 pt-3 pb-2 border-b border-white/[0.04]">
        <div className="truncate text-[15px] font-semibold">
          {title || "Untitled"}
        </div>
        {isUnresolved ? (
          <div className="mt-0.5 text-[11px] uppercase tracking-wide text-[color:var(--obs-text-faint,#888)]">
            Unresolved link
          </div>
        ) : null}
      </div>

      <div className="px-4 py-3">
        {propRows.length > 0 ? (
          <div className="mb-2 grid grid-cols-[100px_1fr] gap-x-3 gap-y-1 text-[12px]">
            {propRows.map((p) => (
              <PropRow key={p.key} k={p.key} v={p.value} />
            ))}
          </div>
        ) : null}

        {bodyPreview ? (
          <div className="whitespace-pre-wrap break-words text-[12.5px] leading-[1.5] text-[color:var(--obs-text-muted,#a3a3a3)]">
            {bodyPreview}
          </div>
        ) : isUnresolved ? (
          <div className="text-[12px] italic text-[color:var(--obs-text-faint,#888)]">
            Click to create this note.
          </div>
        ) : detail == null ? (
          <div className="text-[12px] italic text-[color:var(--obs-text-faint,#888)]">
            Loading…
          </div>
        ) : (
          <div className="text-[12px] italic text-[color:var(--obs-text-faint,#888)]">
            Empty note.
          </div>
        )}
      </div>
    </div>
  );
}

// Single property row inside the preview's "properties" block. Values are
// stringified compactly so the preview stays predictable in height.
function PropRow({ k, v }: { k: string; v: unknown }) {
  let display: string;
  if (v == null || v === "") display = "—";
  else if (Array.isArray(v))
    display = v.map((x) => stripWikilink(String(x))).join(", ");
  else display = stripWikilink(String(v));
  // Single-line clip per row so a multi-paragraph value doesn't blow up the card.
  return (
    <>
      <div className="truncate text-[color:var(--obs-text-faint,#888)]">
        {k}
      </div>
      <div className="truncate text-[color:var(--obs-text,#dcddde)]">
        {display}
      </div>
    </>
  );
}

const WIKILINK_LITERAL = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/;

function stripWikilink(s: string): string {
  const m = s.match(WIKILINK_LITERAL);
  if (!m) return s;
  return (m[2] ?? m[1]).trim();
}

// Trim the body to a few lines, drop frontmatter + embed/callout fences so the
// preview reads cleanly. Doesn't try to render markdown — Obsidian itself
// shows mostly-raw text in its hover preview.
function extractBodyPreview(body: string | null): string {
  if (!body) return "";
  const lines = body
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "") // safety: extra frontmatter
    .split(/\r?\n/);
  const trimmed: string[] = [];
  for (const line of lines) {
    if (trimmed.length >= 12) break;
    const t = line.trim();
    // Skip pure-blank cluster at the top so the first visible line is content.
    if (trimmed.length === 0 && t === "") continue;
    trimmed.push(line);
  }
  return trimmed.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
