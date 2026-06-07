"use client";

// Sort / Group-by popover. Mirrors Obsidian's UI:
//
//   Group by
//   [â‹®â‹®] [property â–¾]  [Aâ†’Z â–¾]  [ðŸ—‘]      <- empty when no grouping
//
//   Sort by
//   [â‹®â‹®] [property â–¾]  [Aâ†’Z â–¾]  [ðŸ—‘]
//   [â‹®â‹®] [property â–¾]  [Aâ†’Z â–¾]  [ðŸ—‘]
//   + Add sort
//
// The property selector shows a small type-icon (text / number / date / list /
// checkbox) and the direction labels change with the type:
//   text / list / file.* â†’ A â†’ Z / Z â†’ A
//   number               â†’ 0 â†’ 1 / 1 â†’ 0
//   date                 â†’ Oldest first / Newest first
//   checkbox             â†’ Unchecked first / Checked first
//
// Drag handles are visual only â€” no DnD yet; column order is handled via
// add / delete + add-at-end.

import { GripVertical, Plus, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";
import type { SortEntry } from "@/lib/bases";

import {
  DirectionDropdown,
  PropertyDropdown,
  directionLabels,
  typeForKey,
  type DirectionDropdownHandle,
  type PropertyOption,
} from "./BasesDropdowns";
import { computePopoverPlacement, useScrollLock } from "./useFloatingPosition";

export type { PropertyOption } from "./BasesDropdowns";

interface SortRow extends SortEntry {
  id: string;
}

export interface SortPopoverProps {
  open: boolean;
  anchorRect: { left: number; top: number; bottom: number } | null;
  current: SortEntry[];
  groupBy: string | null;
  /** Direction the group LABELS sort in. `null` => ASC (default). */
  groupByDirection: "ASC" | "DESC" | null;
  propertyOptions: PropertyOption[];
  onCommit: (next: SortEntry[]) => void;
  onGroupByCommit: (next: string | null) => void;
  /** Persist a new direction for the group labels. `null` clears the
   *  field (interpreted as ASC). */
  onGroupByDirectionCommit: (next: "ASC" | "DESC" | null) => void;
  onClose: () => void;
  banner?: string | null;
  onDismissBanner?: () => void;
}

let sortRowIdCounter = 0;
function nextRowId(): string {
  sortRowIdCounter += 1;
  return `s-${sortRowIdCounter}`;
}

function rowsEqual(a: SortEntry[], b: SortEntry[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].property !== b[i].property || a[i].direction !== b[i].direction) {
      return false;
    }
  }
  return true;
}

export function SortPopover({
  open,
  anchorRect,
  current,
  groupBy,
  groupByDirection,
  propertyOptions,
  onCommit,
  onGroupByCommit,
  onGroupByDirectionCommit,
  onClose,
  banner,
  onDismissBanner,
}: SortPopoverProps) {
  const seedRows = useMemo<SortRow[]>(
    () => current.map((s, i) => ({ ...s, id: `seed-${i}` })),
    [current],
  );
  const [rows, setRows] = useState<SortRow[]>(seedRows);
  const containerRef = useRef<HTMLDivElement>(null);
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCommittedRef = useRef<SortEntry[]>(current);
  // Direction-dropdown handles, keyed by sort-row id. After the user picks
  // a property in the property dropdown we auto-open the direction popup
  // for the SAME row - matches Obsidian's "two-step pick" flow.
  const dirRefs = useRef<Record<string, DirectionDropdownHandle | null>>({});

  // Drag-and-drop state for reordering sort rows. The grip span is the
  // only drag handle (draggable is set on the grip, NOT the row wrapper),
  // so clicking elsewhere in the row never accidentally starts a drag.
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // True when the user clicked "+ Add sort" but hasn't picked a property
  // yet. We render an empty placeholder row at the bottom instead of
  // seeding a committed sort with `propertyOptions[0]` (which felt wrong
  // because the user never expressed intent to sort by that property).
  // Picking a property in the placeholder promotes it to a real row.
  const [pendingRow, setPendingRow] = useState(false);

  // Reset the draft placeholder whenever the popover re-opens — otherwise
  // a half-finished add from a previous open would persist.
  useEffect(() => {
    if (open) setPendingRow(false);
  }, [open]);

  function reorderRows(fromId: string, toId: string) {
    setRows((prev) => {
      const fromIdx = prev.findIndex((r) => r.id === fromId);
      const toIdx = prev.findIndex((r) => r.id === toId);
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      scheduleCommit(next);
      return next;
    });
  }

  useEffect(() => {
    if (!open) return;
    setRows(current.map((s, i) => ({ ...s, id: `seed-${i}` })));
    lastCommittedRef.current = current;
  }, [open, current]);

  function scheduleCommit(nextRows: SortRow[]) {
    if (commitTimer.current) clearTimeout(commitTimer.current);
    commitTimer.current = setTimeout(() => {
      const next: SortEntry[] = nextRows.map(({ property, direction }) => ({
        property,
        direction,
      }));
      if (rowsEqual(next, lastCommittedRef.current)) return;
      lastCommittedRef.current = next;
      onCommit(next);
    }, 400);
  }

  useEffect(() => {
    return () => {
      if (commitTimer.current) clearTimeout(commitTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!containerRef.current) return;
      if (!containerRef.current.contains(e.target as Node)) {
        if (commitTimer.current) {
          clearTimeout(commitTimer.current);
          commitTimer.current = null;
          const next: SortEntry[] = rows.map(({ property, direction }) => ({
            property,
            direction,
          }));
          if (!rowsEqual(next, lastCommittedRef.current)) {
            lastCommittedRef.current = next;
            onCommit(next);
          }
        }
        onClose();
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open, onClose, onCommit, rows]);

  useScrollLock(open, containerRef);

  useScrollLock(open, containerRef);

  if (!open || !anchorRect) return null;

  function updateRow(id: string, patch: Partial<SortRow>) {
    setRows((prev) => {
      const next = prev.map((r) => (r.id === id ? { ...r, ...patch } : r));
      scheduleCommit(next);
      return next;
    });
  }

  function addRow() {
    // Don't pre-seed a property: surface an empty placeholder row instead
    // (matches Group-by's empty-state UI and the initial Sort-by empty
    // state). The user picks a property explicitly; only then is a real
    // row added + committed.
    setPendingRow(true);
  }

  // Promote the empty placeholder into a real sort entry once the user
  // picks a property. The direction dropdown auto-opens in STICKY mode —
  // it stays open until the user explicitly picks ASC or DESC (outside
  // clicks won't close it). Escape still works as a bailout. This makes
  // the "two-step pick" feel like a single guided flow.
  function promotePlaceholderToRow(property: string) {
    const newRow: SortRow = {
      id: nextRowId(),
      property,
      direction: "ASC",
    };
    setRows((prev) => {
      const next = [...prev, newRow];
      scheduleCommit(next);
      return next;
    });
    setPendingRow(false);
    // Defer to next tick so React mounts the new row's DirectionDropdown
    // (and its ref attaches) before we try to open it.
    setTimeout(() => dirRefs.current[newRow.id]?.open(), 0);
  }

  function deleteRow(id: string) {
    setRows((prev) => {
      const next = prev.filter((r) => r.id !== id);
      scheduleCommit(next);
      return next;
    });
  }

  // Viewport-aware clamp + auto-flip above the trigger when there's not
  // enough room below (mirrors Obsidian: dropdowns near the bottom of the
  // viewport open upward).
  const W = typeof window !== "undefined" ? window.innerWidth : 1200;
  const popoverWidth = Math.min(520, W - 16);
  const placement = computePopoverPlacement(anchorRect, popoverWidth, {
    estimatedHeight: containerRef.current?.offsetHeight ?? 360,
  });
  const style: React.CSSProperties = {
    position: "fixed",
    left: placement.left,
    top: placement.top,
    zIndex: 60,
    width: "min(520px, calc(100vw - 16px))",
    maxHeight: `${placement.maxHeight}px`,
    overflowY: "auto",
  };

  // Portal to document.body so the popover escapes any ancestor with a
  // CSS `transform` (e.g. the canvas's pan/zoom wrapper). A transformed
  // ancestor becomes the containing block for `position: fixed`
  // descendants, which would otherwise anchor + scale this popover
  // inside the canvas world instead of the viewport. SSR guard: bail to
  // null until `document` exists.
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

      <div className="p-2.5 space-y-3">
        {/* â”€â”€ Group by â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
        <section>
          <div className="mb-1.5 text-[12px] font-medium text-[color:var(--obs-text,#dcddde)]">
            Group by
          </div>
          <GroupByRow
            value={groupBy}
            direction={groupByDirection}
            // Hide `file.name` / `file.path` from Group-by only â€” each row
            // has a unique value there so grouping degenerates to one row
            // per group, which Obsidian doesn't offer either. Sort, Filter,
            // and Properties popovers still receive the full list (those
            // surfaces want to sort by name, filter by path, etc.).
            propertyOptions={propertyOptions.filter(
              (o) => o.key !== "file.name" && o.key !== "file.path",
            )}
            onChange={onGroupByCommit}
            onDirectionChange={onGroupByDirectionCommit}
          />
        </section>

        {/* â”€â”€ Sort by â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
        <section>
          <div className="mb-1.5 text-[12px] font-medium text-[color:var(--obs-text,#dcddde)]">
            Sort by
          </div>
          <div className="space-y-1.5">
            {rows.map((r, idx) => {
              const type = typeForKey(r.property, propertyOptions);
              const labels = directionLabels(type);
              const isDragging = draggingId === r.id;
              const isOver =
                overId === r.id && draggingId != null && draggingId !== r.id;
              // dragIdx < idx -> user is dragging DOWNWARDS into this row,
              // so the insertion line goes at the bottom; otherwise top.
              const dragIdx = draggingId
                ? rows.findIndex((x) => x.id === draggingId)
                : -1;
              const dropBelow = dragIdx !== -1 && dragIdx < idx;
              return (
                <div
                  key={r.id}
                  ref={(el) => {
                    if (el) rowRefs.current[r.id] = el;
                    else delete rowRefs.current[r.id];
                  }}
                  onDragOver={(e) => {
                    if (!draggingId) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (overId !== r.id) setOverId(r.id);
                  }}
                  onDragLeave={(e) => {
                    // Only clear if leaving the row entirely (not when
                    // crossing into a child element).
                    const related = e.relatedTarget as Node | null;
                    const rowEl = rowRefs.current[r.id];
                    if (rowEl && related && rowEl.contains(related)) return;
                    if (overId === r.id) setOverId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (draggingId && draggingId !== r.id) {
                      reorderRows(draggingId, r.id);
                    }
                    setDraggingId(null);
                    setOverId(null);
                  }}
                  className={cn(
                    "relative flex items-center gap-1.5 rounded transition-opacity",
                    isDragging ? "opacity-40" : "",
                  )}
                >
                  {isOver ? (
                    <div
                      aria-hidden
                      className={cn(
                        "pointer-events-none absolute inset-x-0 h-0.5 rounded-full",
                        "bg-[color:var(--obs-accent,#7c6cff)]",
                        dropBelow ? "-bottom-1" : "-top-1",
                      )}
                    />
                  ) : null}
                  <span
                    aria-hidden
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", r.id);
                      // Use the full row as the floating drag preview so
                      // the user sees what they're moving, not just the
                      // grip glyph.
                      const rowEl = rowRefs.current[r.id];
                      if (rowEl) {
                        const rect = rowEl.getBoundingClientRect();
                        e.dataTransfer.setDragImage(
                          rowEl,
                          e.clientX - rect.left,
                          e.clientY - rect.top,
                        );
                      }
                      setDraggingId(r.id);
                    }}
                    onDragEnd={() => {
                      setDraggingId(null);
                      setOverId(null);
                    }}
                    className={cn(
                      "flex h-7 w-4 shrink-0 cursor-grab items-center justify-center",
                      "text-[color:var(--obs-text-faint,#666)]",
                      "hover:text-[color:var(--obs-text-muted,#a3a3a3)]",
                      "active:cursor-grabbing",
                    )}
                  >
                    <GripVertical className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </span>
                  <div className="flex-1 min-w-[120px]">
                    <PropertyDropdown
                      value={r.property}
                      options={propertyOptions}
                      onChange={(next) => {
                        updateRow(r.id, { property: next ?? r.property });
                        // Two-step pick: after picking a property, the
                        // direction dropdown auto-opens in STICKY mode
                        // (only closes on ASC/DESC pick or Escape).
                        // setTimeout lets React unmount the property
                        // panel first so the direction panel measures
                        // the correct trigger rect.
                        setTimeout(() => dirRefs.current[r.id]?.open(), 0);
                      }}
                    />
                  </div>
                  <DirectionDropdown
                    ref={(handle) => {
                      if (handle) dirRefs.current[r.id] = handle;
                      else delete dirRefs.current[r.id];
                    }}
                    value={r.direction}
                    asc={labels.asc}
                    desc={labels.desc}
                    onChange={(next) => updateRow(r.id, { direction: next })}
                  />
                  <button
                    type="button"
                    onClick={() => deleteRow(r.id)}
                    aria-label="Delete sort"
                    className="rounded p-1 text-[color:var(--obs-text-faint,#888)] hover:bg-white/[0.06] hover:text-[color:var(--obs-text,#dcddde)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              );
            })}
            {rows.length === 0 || pendingRow ? (
              // Empty placeholder. Shown when there are no committed sort
              // rows (initial empty state) OR when the user clicked
              // "+ Add sort" but hasn't picked a property yet. Picking a
              // property promotes it into a real sort row.
              <div className="flex items-center gap-1.5">
                <span
                  aria-hidden
                  className={cn(
                    "flex h-7 w-4 shrink-0 items-center justify-center",
                    "text-[color:var(--obs-text-faint,#666)]",
                  )}
                >
                  <GripVertical className="h-3.5 w-3.5" strokeWidth={1.5} />
                </span>
                <div className="flex-1 min-w-[120px]">
                  <PropertyDropdown
                    value={null}
                    options={propertyOptions}
                    onChange={(next) => {
                      if (next) promotePlaceholderToRow(next);
                    }}
                    placeholder="Property"
                  />
                </div>
                <DirectionDropdown
                  value="ASC"
                  asc="A → Z"
                  desc="Z → A"
                  onChange={() => {}}
                  disabled
                />
                <button
                  type="button"
                  onClick={() => {
                    // Cancel the pending placeholder. When there are no
                    // committed rows we leave the placeholder visible
                    // (the only thing to show in the empty state), so
                    // this acts as a no-op then.
                    if (pendingRow) setPendingRow(false);
                  }}
                  disabled={!pendingRow}
                  aria-disabled={!pendingRow ? "true" : undefined}
                  aria-label="Cancel new sort"
                  className={cn(
                    "rounded p-1 text-[color:var(--obs-text-faint,#888)]",
                    "hover:bg-white/[0.06] hover:text-[color:var(--obs-text,#dcddde)]",
                    "disabled:opacity-50 disabled:cursor-not-allowed",
                    "disabled:hover:bg-transparent disabled:hover:text-[color:var(--obs-text-faint,#888)]",
                  )}
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            onClick={addRow}
            disabled={pendingRow}
            aria-disabled={pendingRow ? "true" : undefined}
            className={cn(
              "mt-1.5 flex items-center gap-1 rounded px-1 py-1 text-[12px]",
              "text-[color:var(--obs-text-faint,#888)] hover:bg-white/[0.04] hover:text-[color:var(--obs-text,#dcddde)]",
              "disabled:opacity-50 disabled:cursor-not-allowed",
              "disabled:hover:bg-transparent disabled:hover:text-[color:var(--obs-text-faint,#888)]",
            )}
          >
            <Plus className="h-3 w-3" strokeWidth={1.75} />
            Add sort
          </button>
        </section>
      </div>
    </div>,
    document.body,
  );
}

// â”€â”€ Group-by row (single, may be empty) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function GroupByRow({
  value,
  direction,
  propertyOptions,
  onChange,
  onDirectionChange,
}: {
  value: string | null;
  /** Current direction the group labels sort in. `null` => ASC. */
  direction: "ASC" | "DESC" | null;
  propertyOptions: PropertyOption[];
  onChange: (next: string | null) => void;
  /** Persist a new direction for the group labels. */
  onDirectionChange: (next: "ASC" | "DESC" | null) => void;
}) {
  const empty = !value;
  const activeType = value ? typeForKey(value, propertyOptions) : "text";
  const labels = directionLabels(activeType);
  // Group-by is a single slot — never reorderable — so we omit the grip
  // glyph (real Obsidian doesn't render one here either). The direction
  // dropdown is functional: picking DESC reverses group-LABEL order in
  // the table (rows within each group still follow the Sort spec). It's
  // disabled only when no group-by property is selected — there's
  // nothing to set a direction on.
  const effectiveDirection: "ASC" | "DESC" = direction ?? "ASC";
  return (
    <div className="flex items-center gap-1.5">
      <div className="flex-1 min-w-[120px]">
        <PropertyDropdown
          value={value}
          options={propertyOptions}
          onChange={onChange}
          placeholder="Property"
        />
      </div>
      <DirectionDropdown
        value={effectiveDirection}
        asc={labels.asc}
        desc={labels.desc}
        // Setting the direction explicitly to ASC stores "ASC" in the
        // YAML; setting back to ASC after a DESC could alternatively
        // clear the field, but storing it explicitly is simpler and
        // means the YAML reflects the user's last action.
        onChange={(next) => onDirectionChange(next)}
        disabled={empty}
      />
      <button
        type="button"
        onClick={() => onChange(null)}
        disabled={empty}
        aria-label="Clear group by"
        className={cn(
          "rounded p-1 text-[color:var(--obs-text-faint,#888)]",
          "hover:bg-white/[0.06] hover:text-[color:var(--obs-text,#dcddde)]",
          "disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-[color:var(--obs-text-faint,#888)]",
        )}
      >
        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
      </button>
    </div>
  );
}
