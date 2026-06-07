"use client";

// Toolbar above the Bases table. Mirrors Obsidian's Bases header:
//   [View ▾]  [N results]                          [🔍 Search]
//   ┌────────────────────────────────────────────────────────────┐
//   │ Find...                                                    │
//   └────────────────────────────────────────────────────────────┘
//
// This file only owns layout + the View selector dropdown + the
// search-focus affordance. Search query / active view are owned by the
// parent (BasesView) so they survive popover open/close cycles.

import {
  ArrowUpDown,
  ChevronRight,
  Filter,
  ListChecks,
  Plus,
  Search,
  Table2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import type { BaseView } from "@/lib/bases";

interface BasesToolbarProps {
  views: BaseView[];
  activeViewName: string;
  onViewChange: (name: string) => void;
  /** Live row count AFTER search filter; matches what the table renders. */
  resultCount: number | null;
  isLoading: boolean;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  /** Filter button — only rendered when `onFilterButtonClick` is supplied
   *  (i.e., when BasesView has the itemId needed to PATCH). Receives the
   *  button's DOMRect so the popover can anchor under it. */
  onFilterButtonClick?: (rect: DOMRect) => void;
  filterActive?: boolean;
  onSortButtonClick?: (rect: DOMRect) => void;
  sortActive?: boolean;
  onPropertiesButtonClick?: (rect: DOMRect) => void;
  /** Click on the result-count text opens the limit popover. */
  onResultCountClick?: (rect: DOMRect) => void;
  /** When a limit is active, show "N of M results" instead of just "N results". */
  totalResultCount?: number | null;
  /** "+ New" button — opens the inline new-record popover anchored to it. */
  onNewClick?: (rect: DOMRect) => void;
}

export function BasesToolbar({
  views,
  activeViewName,
  onViewChange,
  resultCount,
  isLoading,
  searchQuery,
  onSearchChange,
  onFilterButtonClick,
  filterActive,
  onSortButtonClick,
  sortActive,
  onPropertiesButtonClick,
  onResultCountClick,
  totalResultCount,
  onNewClick,
}: BasesToolbarProps) {
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  // Search inside the view-selector dropdown. Local-only — filters the list
  // of views as the user types. Reset on every dropdown open so the menu
  // doesn't surprise the user with a stale filter.
  const [viewMenuQuery, setViewMenuQuery] = useState("");
  useEffect(() => {
    if (!viewMenuOpen) return;
    setViewMenuQuery("");
  }, [viewMenuOpen]);
  // Search input is hidden until the Search button is clicked; the button
  // toggles visibility and clears the query when closing.
  const [searchOpen, setSearchOpen] = useState(false);
  const viewMenuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const filterBtnRef = useRef<HTMLButtonElement>(null);
  const sortBtnRef = useRef<HTMLButtonElement>(null);
  const propsBtnRef = useRef<HTMLButtonElement>(null);
  const countBtnRef = useRef<HTMLButtonElement>(null);
  const newBtnRef = useRef<HTMLButtonElement>(null);

  // Click-outside dismisses the dropdown.
  useEffect(() => {
    if (!viewMenuOpen) return;
    function onDoc(e: MouseEvent) {
      if (!viewMenuRef.current) return;
      if (!viewMenuRef.current.contains(e.target as Node)) {
        setViewMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [viewMenuOpen]);

  return (
    <div>
      <div className="flex items-center gap-3 px-1 py-2 text-[13px]">
        {/* ── View selector ──────────────────────────────────────── */}
        <div className="relative" ref={viewMenuRef}>
          <button
            type="button"
            onClick={() => setViewMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={viewMenuOpen}
            className={cn(
              "flex items-center gap-1.5 rounded px-2 py-1",
              "text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.06]",
              viewMenuOpen && "bg-white/[0.06]",
            )}
          >
            <Table2 className="h-3.5 w-3.5 opacity-80" strokeWidth={1.75} />
            <span className="font-medium">{activeViewName}</span>
            <svg width="9" height="9" viewBox="0 0 10 10" className="opacity-60">
              <path
                d="M2 4 L5 7 L8 4"
                stroke="currentColor"
                strokeWidth="1.5"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          {viewMenuOpen ? (
            <div
              role="menu"
              className={cn(
                "absolute left-0 top-full z-50 mt-1 min-w-[220px] py-1",
                "rounded-md border border-black/40 bg-[#2a2a2a]",
                "shadow-[0_10px_30px_rgba(0,0,0,0.5)]",
              )}
            >
              {/* Search row — filters the view list as the user types. The
                  magnifying-glass icon mirrors what Obsidian's own view
                  selector shows; matches the user's screenshot. */}
              <div className="mx-1.5 mb-1 flex items-center gap-2 rounded-md bg-black/30 px-2 py-1.5">
                <Search
                  className="h-3.5 w-3.5 shrink-0 text-[color:var(--obs-text-faint,#888)]"
                  strokeWidth={1.75}
                />
                <input
                  type="text"
                  value={viewMenuQuery}
                  onChange={(e) => setViewMenuQuery(e.target.value)}
                  // Stop the click-outside handler from closing the menu when
                  // the user clicks into the search field (the input is INSIDE
                  // `viewMenuRef`, but defensive stopPropagation lets us also
                  // ignore native focus quirks).
                  onMouseDown={(e) => e.stopPropagation()}
                  placeholder="Search..."
                  className={cn(
                    "flex-1 bg-transparent text-[13px] outline-none",
                    "text-[color:var(--obs-text,#dcddde)] placeholder:text-[color:var(--obs-text-faint,#666)]",
                  )}
                />
              </div>
              {(() => {
                const q = viewMenuQuery.trim().toLowerCase();
                const filtered = q
                  ? views.filter((v) => v.name.toLowerCase().includes(q))
                  : views;
                if (filtered.length === 0) {
                  return (
                    <div className="px-3 py-2 text-[12.5px] italic text-[color:var(--obs-text-faint,#888)]">
                      No matching views.
                    </div>
                  );
                }
                return filtered.map((v) => {
                  const active = v.name === activeViewName;
                  return (
                    <button
                      key={v.name}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        onViewChange(v.name);
                        setViewMenuOpen(false);
                      }}
                      className={cn(
                        "flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[13px]",
                        "text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.04]",
                        active && "bg-white/[0.04]",
                      )}
                    >
                      <Table2
                        className="h-3.5 w-3.5 shrink-0 opacity-70"
                        strokeWidth={1.75}
                      />
                      <span className="flex-1 truncate">{v.name}</span>
                      {/* Chevron-right is a submenu affordance in Obsidian
                          (each view has per-view settings). We render it for
                          visual parity even though the submenu isn't built
                          yet — the click still selects the view. */}
                      <ChevronRight
                        className="h-3.5 w-3.5 shrink-0 opacity-50"
                        strokeWidth={1.75}
                      />
                    </button>
                  );
                });
              })()}
              {/* Separator — thin border line above "Add view" to match the
                  reference. */}
              <div className="my-1 border-t border-white/[0.06]" />
              {/* + Add view (disabled / locked). Visually present so the
                  dropdown looks complete; clicking does nothing. Carries
                  `aria-disabled` + `cursor-not-allowed` per the project's
                  disabled-UI rules. Wire `onAddView` and drop the `disabled`
                  the same commit you build the "Create view" flow. */}
              <button
                type="button"
                disabled
                aria-disabled
                title="Adding views isn't implemented yet"
                className={cn(
                  "flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[13px]",
                  "text-[color:var(--obs-text-muted,#a3a3a3)] opacity-50 cursor-not-allowed",
                )}
              >
                <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span className="flex-1 truncate">Add view</span>
              </button>
            </div>
          ) : null}
        </div>

        {/* ── Result count ───────────────────────────────────────── */}
        {(() => {
          // Always render the LIVE displayed count — no "X of Y" suffix.
          // The user wants the top number to track whatever's actually
          // on screen (post-limit, post-filter), not advertise the
          // un-limited total.
          const label = isLoading
            ? "Loading…"
            : resultCount === null
              ? ""
              : `${resultCount} result${resultCount === 1 ? "" : "s"}`;
          if (!label) return null;
          if (!onResultCountClick) {
            return <span className="text-[color:var(--obs-text-faint,#888)]">{label}</span>;
          }
          return (
            <button
              ref={countBtnRef}
              type="button"
              onClick={() => {
                const rect = countBtnRef.current?.getBoundingClientRect();
                if (rect) onResultCountClick(rect);
              }}
              className={cn(
                "rounded px-1.5 py-0.5",
                "text-[color:var(--obs-text-faint,#888)] hover:bg-white/[0.04] hover:text-[color:var(--obs-text,#dcddde)]",
              )}
            >
              {label}
            </button>
          );
        })()}

        <div className="flex-1" />

        {/* ── Sort ───────────────────────────────────────────────── */}
        {onSortButtonClick ? (
          <button
            ref={sortBtnRef}
            type="button"
            onClick={() => {
              const rect = sortBtnRef.current?.getBoundingClientRect();
              if (rect) onSortButtonClick(rect);
            }}
            className={cn(
              "flex items-center gap-1.5 rounded px-2 py-1",
              sortActive
                ? "text-[color:var(--obs-text,#dcddde)] bg-white/[0.06]"
                : "text-[color:var(--obs-text-muted,#a3a3a3)] hover:text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.04]",
            )}
          >
            <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Sort</span>
          </button>
        ) : null}

        {/* ── Filter ─────────────────────────────────────────────── */}
        {onFilterButtonClick ? (
          <button
            ref={filterBtnRef}
            type="button"
            onClick={() => {
              const rect = filterBtnRef.current?.getBoundingClientRect();
              if (rect) onFilterButtonClick(rect);
            }}
            className={cn(
              "flex items-center gap-1.5 rounded px-2 py-1",
              filterActive
                ? "text-[color:var(--obs-text,#dcddde)] bg-white/[0.06]"
                : "text-[color:var(--obs-text-muted,#a3a3a3)] hover:text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.04]",
            )}
          >
            <Filter className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Filter</span>
          </button>
        ) : null}

        {/* ── Properties ─────────────────────────────────────────── */}
        {onPropertiesButtonClick ? (
          <button
            ref={propsBtnRef}
            type="button"
            onClick={() => {
              const rect = propsBtnRef.current?.getBoundingClientRect();
              if (rect) onPropertiesButtonClick(rect);
            }}
            className={cn(
              "flex items-center gap-1.5 rounded px-2 py-1",
              "text-[color:var(--obs-text-muted,#a3a3a3)] hover:text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.04]",
            )}
          >
            <ListChecks className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Properties</span>
          </button>
        ) : null}

        {/* ── Search ─────────────────────────────────────────────── */}
        <button
          type="button"
          onClick={() => {
            if (searchOpen) {
              // Toggle off: also clear any active query so the table goes back
              // to showing the full result set.
              setSearchOpen(false);
              if (searchQuery) onSearchChange("");
            } else {
              setSearchOpen(true);
              // Focus on the next tick once the input has rendered.
              queueMicrotask(() => searchInputRef.current?.focus());
            }
          }}
          aria-pressed={searchOpen}
          className={cn(
            "flex items-center gap-1.5 rounded px-2 py-1",
            searchOpen
              ? "text-[color:var(--obs-text,#dcddde)] bg-white/[0.06]"
              : "text-[color:var(--obs-text-muted,#a3a3a3)] hover:text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.04]",
          )}
        >
          <Search className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Search</span>
        </button>

        {/* ── + New ──────────────────────────────────────────────── */}
        {onNewClick ? (
          <button
            ref={newBtnRef}
            type="button"
            onClick={() => {
              const rect = newBtnRef.current?.getBoundingClientRect();
              if (rect) onNewClick(rect);
            }}
            className={cn(
              "flex items-center gap-1.5 rounded px-2 py-1",
              "text-[color:var(--obs-text-muted,#a3a3a3)] hover:text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.04]",
            )}
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>New</span>
          </button>
        ) : null}
      </div>

      {/* ── Find input (hidden until Search is toggled on) ─────────── */}
      {searchOpen ? (
        <div className="flex items-center gap-2 px-1 py-1.5">
          <Search
            className="h-3.5 w-3.5 shrink-0 text-[color:var(--obs-text-faint,#888)]"
            strokeWidth={1.75}
          />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setSearchOpen(false);
                if (searchQuery) onSearchChange("");
              }
            }}
            placeholder="Find..."
            className={cn(
              "flex-1 bg-transparent text-[13px] outline-none",
              "text-[color:var(--obs-text,#dcddde)] placeholder:text-[color:var(--obs-text-faint,#666)]",
            )}
          />
        </div>
      ) : null}
    </div>
  );
}
