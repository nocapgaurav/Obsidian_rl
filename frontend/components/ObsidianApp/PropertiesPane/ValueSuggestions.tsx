"use client";

// Autocomplete dropdown that appears below the property-value input. Pulls
// the distinct values seen across the vault for the same property key and
// filters them by what the user has typed so far.
//
// Display:
//   - Each value is shown with a small link icon on the right. When the
//     value is a wikilink (`[[Foo]]`), that icon is a real button — clicking
//     it dispatches `obs:wikilink-click` (same path as every other link in
//     the app) so the referenced note opens in a tab. Plain-text values
//     keep the icon as a decorative hint.
//   - Empty list (no matches, no existing values) → render nothing so the
//     input stays unobstructed.
//
// Keyboard: parent input owns focus. Hover/click selects. The active index
// is driven by ArrowUp/ArrowDown on the parent; we render the row with
// `data-active` so the parent can use CSS to highlight it.

import { Link as LinkIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { dispatchWikilinkClick } from "../Wikilink/wikilinkClick";

export interface ValueSuggestionsProps {
  /** Raw values from the API — full list before filtering. */
  values: string[];
  /** Live draft from the input — used to filter + rank. */
  query: string;
  /** Values to exclude (already-present chips in a list field). */
  exclude?: string[];
  /** Active suggestion index (driven by parent's ArrowUp/Down). -1 = none. */
  activeIndex: number;
  /** Hover handler — parent uses this to update activeIndex. */
  onHover: (index: number) => void;
  /** Picks a suggestion. Parent commits + closes the dropdown. */
  onSelect: (value: string) => void;
  /** Pixel cap on max items rendered so a 5k-value vault doesn't blow up. */
  maxItems?: number;
  /**
   * Input the dropdown should anchor to. When supplied, the dropdown
   * renders with `position: fixed` using viewport coords measured from
   * the input — this lets it escape any ancestor `overflow:auto` clip box
   * (NewRecordPopover, right-sidebar NotePropertiesPanel, in-document
   * Properties section). Without it the dropdown falls back to the legacy
   * absolute positioning relative to its parent.
   */
  anchorRef?: React.RefObject<HTMLElement | null>;
}

export function ValueSuggestions({
  values,
  query,
  exclude,
  activeIndex,
  onHover,
  onSelect,
  maxItems = 20,
  anchorRef,
}: ValueSuggestionsProps) {
  const filtered = filterSuggestions(values, query, exclude).slice(0, maxItems);

  const listRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  // Position via fixed coords whenever the parent supplied an anchor. Re-
  // runs on resize and any capture-phase scroll so the dropdown follows
  // the input if the surrounding panel scrolls.
  useLayoutEffect(() => {
    if (!anchorRef || filtered.length === 0) {
      setCoords(null);
      return;
    }
    const reposition = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const r = anchor.getBoundingClientRect();
      const listHeight = listRef.current?.offsetHeight ?? 220;
      const GAP = 4;
      const PAD = 8;
      const viewportH = window.innerHeight;
      const viewportW = window.innerWidth;
      const spaceBelow = viewportH - r.bottom - GAP - PAD;
      const spaceAbove = r.top - GAP - PAD;
      // Prefer the side with MORE room. With this rule a sidebar/popover
      // input pressed against the bottom always flips above (so the user
      // sees the full list) instead of getting clipped to two visible rows
      // below the input. Falls back to "below" on a tie.
      const placeAbove = spaceAbove > spaceBelow;
      // Clamp the popup to the space actually available on the chosen
      // side. NO artificial minimum — if the user only has 60px above,
      // we'd rather show one row than overflow the viewport edge.
      const available = placeAbove ? spaceAbove : spaceBelow;
      const maxHeight = Math.max(60, Math.min(available, 280));
      const width = Math.max(r.width, 200);
      const maxLeft = viewportW - width - PAD;
      const left = Math.max(PAD, Math.min(r.left, maxLeft));
      const top = placeAbove
        ? Math.max(PAD, r.top - Math.min(listHeight, maxHeight) - GAP)
        : r.bottom + GAP;
      setCoords({ top, left, width, maxHeight });
    };
    reposition();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [anchorRef, filtered.length]);

  if (filtered.length === 0) return null;

  const fixed = !!anchorRef;
  const fixedStyle: React.CSSProperties | undefined = fixed
    ? {
        position: "fixed",
        top: coords?.top,
        left: coords?.left,
        width: coords?.width,
        maxHeight: coords?.maxHeight,
        // Hidden until measured to avoid a one-frame flash at (0,0).
        visibility: coords ? "visible" : "hidden",
        zIndex: 70,
        overflowY: "auto",
      }
    : undefined;

  return (
    <div
      ref={listRef}
      role="listbox"
      style={fixedStyle}
      className={cn(
        fixed
          ? "min-w-[200px] py-1"
          : "absolute left-0 top-full z-50 mt-1 min-w-[200px] max-w-[320px] py-1",
        "rounded-md border border-black/40 bg-[#2a2a2a]",
        "shadow-[0_10px_30px_rgba(0,0,0,0.5)]",
      )}
      onMouseDown={(e) => e.preventDefault() /* keep input focused */}
    >
      {filtered.map((value, i) => {
        const linkTarget = parseWikilinkTarget(value);
        return (
          // Row is a div (not button) so the inner link-icon can be its own
          // <button> without nesting interactive elements — clicking the
          // row body still selects via the onClick handler below.
          <div
            key={value}
            role="option"
            aria-selected={i === activeIndex}
            data-active={i === activeIndex || undefined}
            tabIndex={-1}
            onMouseEnter={() => onHover(i)}
            onClick={() => onSelect(value)}
            className={cn(
              "flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left text-[13px]",
              "text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.06]",
              "data-[active]:bg-white/[0.06]",
            )}
          >
            <span className="flex-1 truncate">{stripWikilink(value)}</span>
            {linkTarget ? (
              <button
                type="button"
                aria-label={`Open ${linkTarget}`}
                title={`Open ${linkTarget}`}
                onClick={(e) => {
                  // Stop the row's onClick from also firing — the user
                  // explicitly asked to open the file, not insert a value.
                  e.stopPropagation();
                  dispatchWikilinkClick(
                    linkTarget,
                    e.ctrlKey || e.metaKey || e.shiftKey,
                  );
                }}
                onAuxClick={(e) => {
                  // Middle-click → new tab. Stop propagation for the same
                  // reason as above.
                  if (e.button === 1) {
                    e.preventDefault();
                    e.stopPropagation();
                    dispatchWikilinkClick(linkTarget, true);
                  }
                }}
                className={cn(
                  "flex h-5 w-5 shrink-0 items-center justify-center rounded",
                  "text-[color:var(--obs-text-faint,#888)]",
                  "hover:bg-white/[0.08] hover:text-[color:var(--obs-accent,#8b5cf6)]",
                )}
              >
                <LinkIcon className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            ) : (
              // Plain-text value: keep the icon as a non-interactive hint.
              <LinkIcon
                className="h-3.5 w-3.5 shrink-0 text-[color:var(--obs-text-faint,#888)]"
                strokeWidth={1.75}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

// Substring match (case-insensitive). Empty query passes everything.
// Excluded values (chips already present) are filtered out so the user
// can't re-pick a duplicate. Matches are ordered: prefix matches first,
// then internal substrings, each group sorted as the API returned them.
export function filterSuggestions(
  values: string[],
  query: string,
  exclude?: string[],
): string[] {
  const excludeSet = new Set((exclude ?? []).map((e) => e.toLowerCase()));
  const q = query.trim().toLowerCase();
  const out: { v: string; rank: number }[] = [];
  for (const v of values) {
    const display = stripWikilink(v).toLowerCase();
    if (excludeSet.has(v.toLowerCase()) || excludeSet.has(display)) continue;
    if (!q) {
      out.push({ v, rank: 2 });
      continue;
    }
    if (display.startsWith(q)) {
      out.push({ v, rank: 0 });
    } else if (display.includes(q)) {
      out.push({ v, rank: 1 });
    }
  }
  out.sort((a, b) => a.rank - b.rank);
  return out.map((o) => o.v);
}

// Display helper: `[[Foo]]` → `Foo`, `[[Foo|Alias]]` → `Alias`.
function stripWikilink(value: string): string {
  const m = value.match(/^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/);
  if (!m) return value;
  return (m[2] ?? m[1]).trim();
}

// Returns the *target* of a wikilink (the part before `|`) when the whole
// value is a `[[Foo]]` / `[[Foo|Alias]]` literal; null otherwise. The link
// icon uses this to decide whether to render as a real "open file" button.
function parseWikilinkTarget(value: string): string | null {
  const m = value.match(/^\[\[([^\]|]+)(?:\|[^\]]+)?\]\]$/);
  return m ? m[1].trim() : null;
}
