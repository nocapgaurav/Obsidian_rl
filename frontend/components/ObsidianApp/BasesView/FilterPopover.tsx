"use client";

// Filter editor popover. Matches Obsidian's "All views" section layout:
//
//   ▼ All views (n)
//   [All of the following are true ▾]
//   [where] [📋 categories ▾] [contains ▾] [Albums chip]      [</> 🗑]
//   [and]   [≡ Album ▾]       [does not contain ▾] [Template] [</> 🗑]
//   + Add filter
//
// What's intentionally not in this view yet:
//   - The "This view" section (per-view filters) — requires safely
//     preserving kepano's unparseable `list(...).contains(this)` clauses.
//   - "+ Add filter group" (nested AND/OR).
//   - More operators than `contains` / `equals` + their negations.
//
// Each row has a `</>` raw-edit toggle: clicking it swaps the value column
// for a single-line DSL input that lets the user type any clause string
// supported by the backend parser. Closing the toggle parses it back into
// the structured form if recognized.

import { ChevronDown, ChevronRight, X } from "lucide-react";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { usePersistedState } from "@/hooks/usePersistedState";
import { cn } from "@/lib/utils";
import { emitClause, parseFilterClause, type Predicate } from "@/lib/bases";

import { ConjunctionSelect, RowsList } from "./FilterRows";
import {
  CONJUNCTION_LABELS,
  OPS_FOR_FILE_FIELD,
  OPS_FOR_FILE_OBJECT,
  OPS_FOR_PROPERTY,
  type ClauseRow,
  type ConjunctionKind,
  type GroupRow,
  type OpKind,
  type PropertyOption,
  type RowItem,
} from "./filterTypes";
import {
  clauseToFileScopedRow,
  clauseToRow,
  defaultClauseRow,
  nextRowId,
  predicatesEqual,
  rowToPredicate,
  rowsFromPredicateWithDefault,
  rowsToPredicate,
} from "./filterPredicate";
import { computePopoverPlacement, useScrollLock } from "./useFloatingPosition";

export interface FilterPopoverProps {
  open: boolean;
  anchorRect: { left: number; top: number; bottom: number } | null;
  /** Top-level filter — affects every view of the base. */
  current: Predicate | null;
  /** Active view's filter — only applied when this view is selected.
   *  Omit (or null) to keep "This view" rendered as a disabled placeholder
   *  (e.g. when no active view is set). */
  viewFilter?: Predicate | null;
  propertyOptions: PropertyOption[];
  /** Commit the top-level filter. */
  onCommit: (next: Predicate | null) => void;
  /** Commit the active view's per-view filter. Omit to keep "This view"
   *  read-only/disabled (the section still renders but inputs are locked). */
  onCommitViewFilter?: (next: Predicate | null) => void;
  onClose: () => void;
  banner?: string | null;
  onDismissBanner?: () => void;
  /** localStorage key prefix used to persist each section's row tree
   *  across popover open/close cycles AND page reloads. Receives a
   *  per-base suffix ("…:all-views" / "…:this-view") so the two
   *  sections don't share storage. Omit to disable persistence. */
  storageKey?: string;
}


// ── Component ────────────────────────────────────────────────────────────

export function FilterPopover({
  open,
  anchorRect,
  current,
  viewFilter,
  propertyOptions,
  onCommit,
  onCommitViewFilter,
  onClose,
  banner,
  onDismissBanner,
  storageKey,
}: FilterPopoverProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const allViewsRef = useRef<FilterSectionHandle>(null);
  const thisViewRef = useRef<FilterSectionHandle>(null);

  // Outside-click is captured by a transparent backdrop sibling (see
  // JSX below). Backdrop catches anything that isn't the popover. Esc
  // closes too. Each FilterSection owns its own debounce timer; the
  // flush()s here make sure the user's last keystroke lands on disk
  // before the popover unmounts.
  const handleClose = useCallback(() => {
    allViewsRef.current?.flush();
    thisViewRef.current?.flush();
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") handleClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, handleClose]);

  // Click-outside dismissal. The comment above references a backdrop
  // sibling that doesn't actually exist in this JSX, so without this
  // listener the FilterPopover stayed open forever unless the user hit
  // Esc — the user explicitly asked for "click empty space to close."
  // Native document listener (not React) so it isn't blocked by the
  // popover root's `onMouseDown={isolate}` stopPropagation.
  //
  // Inner autocomplete / file-picker dropdowns inside filter rows are
  // portaled to document.body (so they escape the popover's
  // overflow-y: auto), which means a click on a dropdown row reads as
  // "outside the popover" — clicking a suggestion was closing the
  // entire FilterPopover and the user couldn't pick anything from any
  // value dropdown. Tag each portaled list with
  // `data-bases-dropdown="filter"` and treat those targets as inside.
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!containerRef.current) return;
      const target = e.target as Element | null;
      if (containerRef.current.contains(target)) return;
      if (target?.closest('[data-bases-dropdown="filter"]')) return;
      handleClose();
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open, handleClose]);

  useScrollLock(open, containerRef);

  // Track the viewport width so the position clamp re-runs on resize
  // (and after the user un-maximises / docks panes). Starts at 1200 for
  // SSR safety; the first useEffect below replaces it with the live
  // `window.innerWidth` on mount.
  const [viewportWidth, setViewportWidth] = useState<number>(1200);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const measure = () => setViewportWidth(window.innerWidth);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  if (!open || !anchorRect) return null;

  // Compute position synchronously from the latest anchorRect + viewport
  // width — no useLayoutEffect state-write step that could lag behind a
  // second click. Width matches the inline `width: min(680, …)` style
  // below so the clamp math stays consistent with the rendered width.
  // Auto-flips above the trigger when there isn't room below.
  const popoverWidth = Math.min(680, viewportWidth - 16);
  const placement = computePopoverPlacement(anchorRect, popoverWidth, {
    estimatedHeight: containerRef.current?.offsetHeight ?? 420,
  });

  const style: React.CSSProperties = {
    position: "fixed",
    left: placement.left,
    top: placement.top,
    zIndex: 60,
  };

  // Portal to document.body so the popover escapes any ancestor with a
  // CSS `transform` (e.g. the canvas's pan/zoom wrapper) — a transformed
  // ancestor becomes the containing block for `position: fixed` and
  // would otherwise anchor + scale this popover inside the canvas world.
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
      onMouseDown={isolate}
      onMouseUp={isolate}
      onClick={isolate}
      onDoubleClick={isolate}
      onPointerDown={isolate}
      onKeyDown={isolate}
      onWheel={isolate}
      style={{
        ...style,
        // Cap width to the viewport (with 16px breathing room) so the
        // popover always fits even on narrow editor panes / windows.
        // `min(680px, calc(100vw - 16px))` picks 680 on wide screens and
        // shrinks to (viewport - 16) on small ones — beats hard-coded
        // tailwind sizes that can't see the viewport.
        width: "min(680px, calc(100vw - 16px))",
        maxHeight: `${placement.maxHeight}px`,
        overflowY: "auto",
      }}
      className={cn(
        "rounded-md border border-black/40",
        "bg-[#2a2a2a] shadow-[0_10px_30px_rgba(0,0,0,0.5)]",
        "text-[13px] text-[color:var(--obs-text,#dcddde)]",
      )}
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

      <FilterSection
        ref={allViewsRef}
        label="All views"
        current={current}
        propertyOptions={propertyOptions}
        onCommit={onCommit}
        defaultCollapsed={false}
        storageKey={storageKey ? `${storageKey}:all-views` : undefined}
      />
      <div className="border-t border-white/[0.06]" />
      {/* "This view" — only fully wired when the parent supplied
          `onCommitViewFilter` (Phase 2). Without it, the section stays as
          the disabled placeholder so the popover still looks consistent on
          surfaces that don't yet route per-view commits. */}
      {onCommitViewFilter ? (
        <FilterSection
          ref={thisViewRef}
          label="This view"
          current={viewFilter ?? null}
          propertyOptions={propertyOptions}
          onCommit={onCommitViewFilter}
          defaultCollapsed={true}
          storageKey={storageKey ? `${storageKey}:this-view` : undefined}
        />
      ) : (
        <DisabledThisViewSection />
      )}
    </div>,
    document.body,
  );
}

// ── One filter section (header + rows + footer buttons) ──────────────────
//
// Used twice by FilterPopover: once for "All views" (top-level filter) and
// once for "This view" (per-view filter on the active view). Owns its own
// row state + debounce timer; the parent calls `flush()` on close so any
// in-flight commit fires before the popover unmounts.

export interface FilterSectionHandle {
  /** Synchronously fire any pending debounced commit. Called by the parent
   *  on click-outside before `onClose`, so the user doesn't lose the last
   *  keystroke when they dismiss the popover. */
  flush: () => void;
}

interface FilterSectionProps {
  label: string;
  current: Predicate | null;
  propertyOptions: PropertyOption[];
  onCommit: (next: Predicate | null) => void;
  defaultCollapsed: boolean;
  /** localStorage key for persisting THIS section's row tree across
   *  popover open/close + page reloads. When set, the section reads
   *  its initial rows + conjunction from storage instead of seeding
   *  from `current`, so incomplete/empty rows the user added survive
   *  dismissal. Omit to disable persistence (test surfaces / fallback). */
  storageKey?: string;
}

// Fallback "This view" rendering for callers that haven't yet routed
// per-view filter commits. Kept around so the popover layout still matches
// the reference screenshots on every base file even before the caller is
// upgraded to pass `onCommitViewFilter`.
function DisabledThisViewSection() {
  const [collapsed, setCollapsed] = useState(true);
  return (
    <div className="p-2.5">
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        className={cn(
          "flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left",
          "text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.03]",
        )}
      >
        {collapsed ? (
          <ChevronRight className="h-3.5 w-3.5 opacity-70" strokeWidth={2} />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 opacity-70" strokeWidth={2} />
        )}
        <span className="font-medium">This view</span>
      </button>
      {!collapsed ? (
        <div
          className="mt-2 space-y-1.5 pl-1 opacity-50"
          aria-disabled
          title="Per-view filters coming soon"
        >
          <select
            disabled
            className={cn(
              "rounded bg-white/[0.04] px-2 py-1 outline-none cursor-not-allowed",
              "text-[color:var(--obs-text,#dcddde)]",
            )}
          >
            <option>All of the following are true</option>
          </select>
          <div className="rounded border border-dashed border-white/10 px-3 py-2 text-center text-[12px] text-[color:var(--obs-text-faint,#666)]">
            Per-view filters coming soon.
          </div>
        </div>
      ) : null}
    </div>
  );
}

export const FilterSection = forwardRef<FilterSectionHandle, FilterSectionProps>(
  function FilterSection(
    { label, current, propertyOptions, onCommit, defaultCollapsed, storageKey },
    ref,
  ) {
    // Seed with at least one default placeholder row so a fresh / empty
    // filter section shows `where file links to Empty` instead of an
    // empty-state hint. The placeholder's empty value means it doesn't
    // contribute a predicate, so committed filters stay accurate.
    const initial = useMemo(
      () => rowsFromPredicateWithDefault(current, propertyOptions),
      [current, propertyOptions],
    );
    // When `storageKey` is set, persist rows + conjunction to localStorage
    // so the user's row structure — including incomplete rows whose
    // value is still empty — survives popover close/reopen AND page
    // reloads. Predicate-from-YAML still seeds on first mount when no
    // stored value exists; after that, localStorage wins.
    const [conjunction, setConjunction] = usePersistedState<ConjunctionKind>(
      storageKey ? `${storageKey}:conjunction` : null,
      initial.conjunction,
    );
    const [rows, setRows] = usePersistedState<RowItem[]>(
      storageKey ? `${storageKey}:rows` : null,
      initial.rows,
    );
    const [collapsed, setCollapsed] = useState(defaultCollapsed);

    // Re-seed when the source predicate changes (e.g. user switches active
    // view, or another tab edits this filter). `lastCommittedRef` is what
    // we compare against to detect "nothing actually changed" — keep it in
    // sync with the seed so we don't fire a no-op PATCH on first open.
    const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastCommittedRef = useRef<Predicate | null>(current);
    useEffect(() => {
      // Skip the re-seed when `current` matches what WE last committed.
      // Otherwise the SWR round-trip after a commit would wipe any local
      // rows whose value was still empty — including a freshly-added
      // `+ Add filter` row (empty values are dropped by rowsToPredicate,
      // so they're absent from `current`). Without this guard, clicking
      // "Add filter" appears to silently merge/collapse the new row into
      // whatever survived the commit, instead of leaving it as a sibling
      // placeholder the user is about to fill in.
      //
      // We ALSO ignore `propertyOptions` changes here: that prop is for
      // display (dropdown choices) and shouldn't reset the user's row
      // tree mid-edit. Using a ref lets the effect read fresh options
      // without re-firing when only the array reference changes.
      if (predicatesEqual(current, lastCommittedRef.current)) return;
      const seeded = rowsFromPredicateWithDefault(current, propertyOptionsRef.current);
      setConjunction(seeded.conjunction);
      setRows(seeded.rows);
      lastCommittedRef.current = current;
    }, [current]);
    // Mirror the latest propertyOptions into a ref so the (intentionally
    // narrow) seed effect above can read them without re-running.
    const propertyOptionsRef = useRef(propertyOptions);
    useEffect(() => {
      propertyOptionsRef.current = propertyOptions;
    }, [propertyOptions]);

    // Latest "if the debounce fires now, send THIS" snapshot. Held in a ref
    // so the unmount cleanup can fire it synchronously without going stale
    // from a closed-over copy of rows/conjunction/onCommit (the cleanup
    // runs with empty deps — see effect below).
    const pendingCommitRef = useRef<(() => void) | null>(null);

    function scheduleCommit(nextRows: RowItem[], nextConj: ConjunctionKind) {
      if (commitTimer.current) clearTimeout(commitTimer.current);
      const fire = () => {
        commitTimer.current = null;
        pendingCommitRef.current = null;
        const next = rowsToPredicate(nextRows, nextConj);
        if (predicatesEqual(next, lastCommittedRef.current)) return;
        lastCommittedRef.current = next;
        onCommit(next);
      };
      pendingCommitRef.current = fire;
      commitTimer.current = setTimeout(fire, 400);
    }

    // Imperative flush — invoked by FilterPopover's click-outside handler so
    // the last edit gets persisted before the popover closes.
    useImperativeHandle(
      ref,
      () => ({
        flush: () => {
          if (!commitTimer.current) return;
          clearTimeout(commitTimer.current);
          // Fire via the ref so we use whatever scheduleCommit captured at
          // the moment the debounce was started (which is always the most
          // recent rows + conjunction at the time of the last edit).
          pendingCommitRef.current?.();
        },
      }),
      [],
    );

    // Cleanup on unmount: BOTH clear the timer AND fire the pending commit.
    // Previously this only cleared, so closing the popover via anything
    // other than click-outside (tab switch, route change, parent re-mount)
    // dropped the in-flight edit and the user's just-typed filter never
    // reached the YAML.
    useEffect(() => {
      return () => {
        if (commitTimer.current) {
          clearTimeout(commitTimer.current);
          pendingCommitRef.current?.();
        }
      };
    }, []);

    // ── Tree-aware row mutations ────────────────────────────────────────
    //
    // Rows form a tree (groups contain rows that may themselves be
    // groups). Every mutation walks the tree via `updateRowInTree`, which
    // recurses into any nested group whose subtree contains the target id.
    // `null` from the updater means "delete this row" — used by the
    // delete-row callback so we don't need a separate remove helper.
    function updateRowInTree(
      list: RowItem[],
      id: string,
      updater: (r: RowItem) => RowItem | null,
    ): RowItem[] {
      const out: RowItem[] = [];
      for (const r of list) {
        if (r.id === id) {
          const updated = updater(r);
          if (updated !== null) out.push(updated);
          continue;
        }
        if (r.kind === "group") {
          out.push({ ...r, rows: updateRowInTree(r.rows, id, updater) });
        } else {
          out.push(r);
        }
      }
      return out;
    }

    // Append a new row to a specific container. `containerId === null`
    // appends to the top-level FilterSection. Recurses into groups to
    // find the right container.
    function addRowToContainer(
      list: RowItem[],
      containerId: string | null,
      newRow: RowItem,
    ): RowItem[] {
      if (containerId === null) return [...list, newRow];
      return list.map((r) => {
        if (r.id === containerId && r.kind === "group") {
          return { ...r, rows: [...r.rows, newRow] };
        }
        if (r.kind === "group") {
          return { ...r, rows: addRowToContainer(r.rows, containerId, newRow) };
        }
        return r;
      });
    }

    function makeClauseRow(): ClauseRow {
      return defaultClauseRow(propertyOptions);
    }

    function makeGroupRow(): GroupRow {
      // Seed the new group with one default placeholder clause so the user
      // immediately sees the property / operator / value dropdowns inside
      // (matches Obsidian). Without this, "+ Add filter group" produced an
      // empty `All of the following are true` shell with no inputs — the
      // user couldn't tell what to do next without also clicking
      // "+ Add filter" inside the group as a separate step.
      return {
        id: nextRowId(),
        kind: "group",
        conjunction: "and",
        rows: [defaultClauseRow(propertyOptions)],
      };
    }

    function updateRow(id: string, patch: Partial<ClauseRow>) {
      setRows((prev) => {
        const next = updateRowInTree(prev, id, (r) =>
          r.kind === "clause" ? { ...r, ...patch } : r,
        );
        scheduleCommit(next, conjunction);
        return next;
      });
    }

    function updateGroupConjunction(id: string, nextConj: ConjunctionKind) {
      setRows((prev) => {
        const next = updateRowInTree(prev, id, (r) =>
          r.kind === "group" ? { ...r, conjunction: nextConj } : r,
        );
        scheduleCommit(next, conjunction);
        return next;
      });
    }

    function addClause(containerId: string | null) {
      setRows((prev) => {
        const next = addRowToContainer(prev, containerId, makeClauseRow());
        scheduleCommit(next, conjunction);
        return next;
      });
    }

    function addGroup(containerId: string | null) {
      setRows((prev) => {
        const next = addRowToContainer(prev, containerId, makeGroupRow());
        scheduleCommit(next, conjunction);
        return next;
      });
    }

    function deleteRow(id: string) {
      setRows((prev) => {
        const next = updateRowInTree(prev, id, () => null);
        scheduleCommit(next, conjunction);
        return next;
      });
    }

    function changeConjunction(c: ConjunctionKind) {
      setConjunction(c);
      scheduleCommit(rows, c);
    }

    function toggleRowRaw(id: string) {
      setRows((prev) => {
        const next = updateRowInTree(prev, id, (r) => {
          if (r.kind !== "clause") return r;
          if (r.raw) {
            // Raw → structured. Try to reverse-engineer the DSL into a
            // structured row, preferring file-scoped operators (has_tag,
            // in_folder, …) before the generic mapping. If parsing fails
            // OR yields a shape we can't represent (empty text, nested
            // groups, …), drop back to a fresh default row so the user
            // can keep editing instead of being stuck in raw mode.
            const text = r.rawText.trim();
            if (text) {
              const parsed = parseFilterClause(text);
              if (parsed) {
                const seeded =
                  clauseToFileScopedRow(parsed, r.id) ??
                  clauseToRow(parsed, r.id);
                if (seeded) return { ...seeded, raw: false, rawText: "" };
              }
            }
            return { ...makeClauseRow(), id: r.id, raw: false, rawText: "" };
          }
          // Structured → raw. Emit the row's current DSL into rawText so
          // the input pre-populates with the user's existing state.
          const pred = rowToPredicate({ ...r, raw: false });
          const dsl = pred ? emitClause(pred) : "";
          return { ...r, raw: true, rawText: dsl };
        });
        scheduleCommit(next, conjunction);
        return next;
      });
    }

    function opsFor(property: string): OpKind[] {
      if (property === "file") return OPS_FOR_FILE_OBJECT;
      if (property === "file.name" || property === "file.path")
        return OPS_FOR_FILE_FIELD;
      return OPS_FOR_PROPERTY;
    }

    return (
      <div className="p-2.5">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className={cn(
            "flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left",
            "text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.03]",
          )}
        >
          {collapsed ? (
            <ChevronRight className="h-3.5 w-3.5 opacity-70" strokeWidth={2} />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 opacity-70" strokeWidth={2} />
          )}
          <span className="font-medium">{label}</span>
        </button>

        {!collapsed ? (
          <div className="mt-2 space-y-1.5 pl-1">
            <ConjunctionSelect
              value={conjunction}
              onChange={changeConjunction}
              className="w-full"
            />

            <RowsList
              rows={rows}
              conjunction={conjunction}
              containerId={null}
              propertyOptions={propertyOptions}
              opsFor={opsFor}
              onUpdateRow={updateRow}
              onUpdateGroupConjunction={updateGroupConjunction}
              onToggleRaw={toggleRowRaw}
              onDelete={deleteRow}
              onAddClause={addClause}
              onAddGroup={addGroup}
            />
          </div>
        ) : null}
      </div>
    );
  },
);

