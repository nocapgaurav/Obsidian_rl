"use client";

// One file's result block in the Search panel — a collapsible header with
// the file name + count, and a list of pre-rendered match snippets below.
//
// Extracted from `SearchPanel.tsx` so `usePreviewTrigger` (which must be
// called as a hook, not inside a `.map` callback) can live at component
// scope. The parent pre-renders the snippets to ReactNodes so this file
// stays decoupled from the property-snippet renderer.

import { ChevronDown, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import type { SearchResult } from "./types";
import { usePreviewTrigger } from "./HoverPreview";

interface SearchResultGroupProps {
  file: SearchResult;
  /** Pre-rendered match snippets. Each entry maps 1:1 to a row below the
   *  header; the parent picks the right renderer (plain string vs property
   *  two-tone) before handing them in. */
  matches: ReactNode[];
  isCollapsed: boolean;
  isActive: boolean;
  /** When true, snippets wrap and preserve newlines instead of truncating. */
  showMoreContext: boolean;
  onToggleCollapsed: (id: number) => void;
  onSelect: (id: number) => void;
}

export function SearchResultGroup({
  file,
  matches,
  isCollapsed,
  isActive,
  showMoreContext,
  onToggleCollapsed,
  onSelect,
}: SearchResultGroupProps) {
  const Chevron = isCollapsed ? ChevronRight : ChevronDown;
  // Only markdown files have parseable bodies — folders/canvas/base have no
  // useful preview. `enabled` short-circuits the trigger otherwise.
  const previewProps = usePreviewTrigger({
    context: "search_backlinks_outgoing",
    itemId: file.id,
    enabled: file.kind === "markdown",
  });
  return (
    <li>
      <div
        className={`group flex items-center gap-1 pl-0.5 pr-1.5 py-1 rounded ${
          isActive
            ? "bg-white/[0.067] text-obs-textNormal"
            : "text-obs-textNormal hover:bg-white/[0.04]"
        }`}
      >
        <button
          aria-label={isCollapsed ? "Expand results" : "Collapse results"}
          onClick={() => onToggleCollapsed(file.id)}
          className="w-5 h-5 flex items-center justify-center shrink-0 text-obs-textFaint hover:text-obs-textNormal"
        >
          <Chevron className="w-3.5 h-3.5" strokeWidth={2} />
        </button>
        <button
          onClick={() => onSelect(file.id)}
          {...previewProps}
          className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left"
        >
          <span className="text-[13px] truncate">{file.name}</span>
          <span className="flex items-center gap-1.5 shrink-0">
            {file.kind !== "markdown" ? (
              <span className="text-[9.5px] tracking-[0.06em] font-semibold text-obs-textFaint">
                {file.kind.toUpperCase()}
              </span>
            ) : null}
            {matches.length > 0 ? (
              <span className="text-[12px] text-obs-textFaint min-w-[14px] text-right tabular-nums">
                {matches.length}
              </span>
            ) : null}
          </span>
        </button>
      </div>
      {!isCollapsed && matches.length > 0 ? (
        <ul className="mt-1 space-y-1">
          {matches.map((node, idx) => (
            <li key={idx}>
              <button
                onClick={() => onSelect(file.id)}
                className={`w-full text-left px-3 py-2 rounded-md bg-obs-bg hover:bg-white/[0.03] text-[12.5px] text-obs-textMuted leading-snug ${
                  showMoreContext ? "whitespace-pre-wrap break-words" : "truncate"
                }`}
              >
                {node}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
