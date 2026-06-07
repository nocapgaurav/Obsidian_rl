"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";

import { ApiError, fetcher, mutationFetcher } from "@/lib/fetcher";
import { usePersistedState } from "@/hooks/usePersistedState";
import {
  deriveFileLocationDefault,
  derivePropertyDefaults,
  emitFilters,
  inferPropertyType,
  parseBaseFile,
  type BaseConfig,
  type BasePropertyType,
  type BaseView,
  type Predicate,
  type SortEntry,
} from "@/lib/bases";
import { useBasesQuery } from "@/hooks/useBasesQuery";
import type { VaultItem } from "@/components/ObsidianApp/types";

import { BasesRow } from "./BasesRow";
import { BasesToolbar } from "./BasesToolbar";
import { FilterPopover } from "./FilterPopover";
import { LimitPopover } from "./LimitPopover";
import { NewRecordPopover, type ColumnStub } from "./NewRecordPopover";
import { PropertiesPopover } from "./PropertiesPopover";
import { SortPopover } from "./SortPopover";

interface BasesViewProps {
  // Raw `.base` file content as stored in VaultItem.content.
  source: string;
  // Display label above the table (usually the .base file's display name).
  title?: string;
  // Notified when the user clicks a `file.name` cell to navigate.
  onOpenItem?: (item: VaultItem) => void;
  /** Vault item id for the .base file — required for write operations
   *  (Filter / Sort / Properties popovers PATCH this endpoint). Omit to
   *  render the table as read-only. */
  itemId?: number;
  /** The .base file's `updated_at` timestamp at the time we read `source`.
   *  Used for optimistic-concurrency check on every PATCH. */
  expectedUpdatedAt?: string | null;
  /** Inline-base path. When set (and `itemId` is null), toolbar mutations
   *  route through `/api/bases/transform` instead of the per-item PATCH —
   *  the returned YAML is bubbled up via this callback so the caller can
   *  write it back into a ProseMirror code_block (or any non-file host).
   *  Treated as writable. */
  onSourceChange?: (newSource: string) => void;
}

// Bases viewer: parses the `.base` YAML, runs the *active* view's query,
// renders the toolbar + results table.
//
// Read-side: `source` + `useBasesQuery` (SWR).
// Write-side: toolbar popovers (Filter, Sort, ...) PATCH `/api/vault/items/{id}/base`;
//             on success SWR mutate refreshes the item detail → `source` updates → re-parse.
//
// Concurrency: every PATCH carries `expectedUpdatedAt`; backend returns 409
// if the row drifted (e.g. another tab edited it). We surface the conflict
// as a banner inside the popover.
export function BasesView({
  source,
  title,
  onOpenItem,
  itemId,
  expectedUpdatedAt,
  onSourceChange,
}: BasesViewProps) {
  const config: BaseConfig = useMemo(() => {
    const parsed = parseBaseFile(source);
    // Empty .base file → synthesize a default Table view showing
    // `file.name`. Matches Obsidian's "new base" behavior and the
    // backend's init content for fresh bases. Without this, .base files
    // created before the init-content fix landed (or any base whose
    // content got nuked) would render nothing at all. As soon as the
    // user touches the toolbar (Filter / Sort / Properties / etc.), the
    // PATCH path materializes a real config in the file, so the synthetic
    // view is only ever seen until the first edit.
    if (parsed.views.length === 0 && !source.trim()) {
      return {
        ...parsed,
        views: [
          {
            name: "Table",
            order: ["file.name"],
            type: "table",
            sort: [],
            limit: null,
            groupBy: null,
            groupByDirection: null,
            filter: null,
          },
        ],
      };
    }
    return parsed;
  }, [source]);

  // Persist the active view per-base so re-mounts (canvas card re-renders
  // when a sibling card moves, embed unmount/remount, browser refresh,
  // etc.) don't snap the user back to the first view. Keyed by itemId so
  // each `.base` remembers its own selection independently. Falls back
  // to the file's first view when nothing has been saved yet, and the
  // "view no longer exists" effect below still rescues invalid keys.
  const viewStorageKey = `bases:active-view:${itemId ?? "anon"}`;
  const [activeViewName, setActiveViewName] = usePersistedState<string>(
    viewStorageKey,
    config.views[0]?.name ?? "",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [filterPopover, setFilterPopover] = useState<{ rect: DOMRect } | null>(null);
  const [sortPopover, setSortPopover] = useState<{ rect: DOMRect } | null>(null);
  const [propsPopover, setPropsPopover] = useState<{ rect: DOMRect } | null>(null);
  const [limitPopover, setLimitPopover] = useState<{ rect: DOMRect } | null>(null);
  const [newPopover, setNewPopover] = useState<{ rect: DOMRect } | null>(null);
  const [conflictBanner, setConflictBanner] = useState<string | null>(null);
  // Drag-to-reorder column state. `draggedCol` is the column the user
  // started dragging; `dropTargetCol` is the column the pointer is currently
  // over (used to paint the insertion cue). `justDraggedRef` swallows the
  // synthetic click that fires after a successful drag so the header's
  // click-to-sort doesn't trigger immediately after a reorder.
  const [draggedCol, setDraggedCol] = useState<string | null>(null);
  const [dropTargetCol, setDropTargetCol] = useState<string | null>(null);
  const justDraggedRef = useRef(false);

  const { mutate } = useSWRConfig();

  // If the YAML changes and the active view no longer exists, fall back to
  // the first view so the toolbar doesn't show a stale label.
  useEffect(() => {
    if (config.views.length === 0) return;
    if (!config.views.some((v) => v.name === activeViewName)) {
      setActiveViewName(config.views[0].name);
    }
  }, [config.views, activeViewName]);

  const view: BaseView | undefined =
    config.views.find((v) => v.name === activeViewName) ?? config.views[0];
  const columns = view?.order ?? [];

  // AND-combine the top-level "All views" filter with the active view's
  // per-view filter so a query only matches rows that satisfy BOTH scopes.
  // Either side may be null (no filter at that scope) — in that case the
  // other side is used directly. When both are non-null we wrap them in a
  // single `and` predicate the backend already understands; no schema
  // changes needed on the query endpoint.
  const combinedFilter: Predicate | null = useMemo(() => {
    const a = config.filter;
    const b = view?.filter ?? null;
    if (!a && !b) return null;
    if (!a) return b;
    if (!b) return a;
    return { kind: "and", clauses: [a, b] };
  }, [config.filter, view?.filter]);

  const { data, error, isLoading } = useBasesQuery(
    view
      ? {
          filter: combinedFilter,
          // Strip the `note.` prefix so the backend only projects bare keys.
          order: columns.map((c) => (c.startsWith("note.") ? c.slice(5) : c)),
        }
      : null,
  );

  // Client-side search filter: substring match against the row's file name
  // and every projected property value (lists are joined with spaces).
  const filteredResults = useMemo(() => {
    if (!data) return null;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return data.results;
    return data.results.filter((r) => {
      if (r.item.name.toLowerCase().includes(q)) return true;
      if (r.item.path.toLowerCase().includes(q)) return true;
      for (const value of Object.values(r.properties)) {
        const s = Array.isArray(value) ? value.join(" ") : String(value ?? "");
        if (s.toLowerCase().includes(q)) return true;
      }
      return false;
    });
  }, [data, searchQuery]);

  // Client-side sort. Backend doesn't currently understand sort, so we
  // apply the view's sort spec here over the filtered results. Sort is
  // stable: subsequent criteria break ties from earlier ones.
  const sortedResults = useMemo(() => {
    if (!filteredResults) return null;
    const sortSpec = view?.sort ?? [];
    if (sortSpec.length === 0) return filteredResults;
    const out = [...filteredResults];
    out.sort((a, b) => {
      for (const s of sortSpec) {
        const av = readSortValue(a, s.property);
        const bv = readSortValue(b, s.property);
        const cmp = compareSortValues(av, bv);
        if (cmp !== 0) return s.direction === "DESC" ? -cmp : cmp;
      }
      return 0;
    });
    return out;
  }, [filteredResults, view?.sort]);

  // Apply the view's row-count cap last so search + sort run over the full
  // result set (otherwise sort would be on a truncated slice).
  const displayResults = useMemo(() => {
    if (!sortedResults) return null;
    const lim = view?.limit ?? null;
    if (lim == null || sortedResults.length <= lim) return sortedResults;
    return sortedResults.slice(0, lim);
  }, [sortedResults, view?.limit]);

  // Group the rendered rows by the view's groupBy property. Returns null
  // when no groupBy is configured so the renderer can fall back to the
  // ungrouped <tbody>. List-valued properties cause the row to appear in
  // every group it belongs to (matches Obsidian's behavior).
  const groupedResults = useMemo<
    | { label: string; rows: ResultRow[] }[]
    | null
  >(() => {
    const key = view?.groupBy ?? null;
    if (!key || !displayResults) return null;
    const groups = new Map<string, ResultRow[]>();
    for (const r of displayResults) {
      const raw = readSortValue(r, key);
      let labels: string[];
      if (Array.isArray(raw)) {
        labels = raw.length === 0 ? [""] : raw.map((v) => String(v ?? ""));
      } else {
        labels = [raw == null ? "" : String(raw)];
      }
      for (const lbl of labels) {
        const list = groups.get(lbl);
        if (list) list.push(r);
        else groups.set(lbl, [r]);
      }
    }
    // Sort group labels alphabetically; empty bucket ALWAYS goes last,
    // regardless of direction (no value is semantically "below" any real
    // value — keeping the empty bucket pinned at the bottom matches what
    // real Obsidian does for missing-property rows).
    const descending = view?.groupByDirection === "DESC";
    const entries = [...groups.entries()].sort(([a], [b]) => {
      if (a === b) return 0;
      if (a === "") return 1;
      if (b === "") return -1;
      const cmp = a.localeCompare(b);
      return descending ? -cmp : cmp;
    });
    return entries.map(([label, rows]) => ({
      label: label || `No ${headerLabelFor(key, config)}`,
      rows,
    }));
  }, [displayResults, view?.groupBy, view?.groupByDirection, config]);

  // Build the property dropdown options. Sources:
  //   1. file.name + file.path (always available — type "text" since names are strings)
  //   2. Every key from the .base file's `properties:` block
  //   3. Any key present in the live query results that wasn't declared
  //
  // For each option we also infer a coarse type by sampling values from
  // data.results so the toolbar popovers can show the right type icon and
  // direction labels (A→Z for text, 0→1 for number, dates for date, etc.).
  // Vault-wide frontmatter property catalog. Sourced from `/api/properties`
  // — the same endpoint the right-sidebar PropertiesPanel uses — so the
  // Group-by / Sort / Filter dropdowns surface EVERY property the user has
  // ever set on any note, not just the keys that happen to appear in this
  // base's filtered result set. Matches real Obsidian's behavior (its
  // Group-by lists ~30–40 properties from across the whole vault).
  const { data: vaultProperties } = useSWR<
    { name: string; type: string; count: number }[]
  >("/api/properties", fetcher);

  const propertyOptions = useMemo(() => {
    // File-system virtuals real Obsidian standardizes. Each ships with a
    // friendly display label and an inferred type so the Sort/Filter/
    // Group-by popovers show the correct icon (text/number/list/date).
    // Real Obsidian's Group-by additionally hides `file.name`/`file.path`
    // since they're unique per row — that filter is applied at the
    // GroupByRow callsite in SortPopover, NOT here, because Sort/Filter
    // DO want those keys.
    const FILE_VIRTUALS: {
      key: string;
      label: string;
      type: BasePropertyType;
    }[] = [
      // Generic "file" entry — represents the file itself, used with the
      // `links to` operator. Matches Obsidian's default placeholder for a
      // newly-added filter row.
      { key: "file", label: "file", type: "text" },
      { key: "file.name", label: "File name", type: "text" },
      { key: "file.path", label: "File path", type: "text" },
      { key: "file.folder", label: "folder", type: "text" },
      { key: "file.ext", label: "file extension", type: "text" },
      { key: "file.size", label: "file size", type: "number" },
      { key: "file.links", label: "file links", type: "list" },
      { key: "file.backlinks", label: "file backlinks", type: "list" },
      { key: "file.embeds", label: "file embeds", type: "list" },
      { key: "file.tags", label: "file tags", type: "list" },
    ];
    const opts: { key: string; label: string; type: BasePropertyType }[] = [];
    const seen = new Set<string>();
    for (const v of FILE_VIRTUALS) {
      // Honor a custom display name from the `.base` file's
      // `displayNames` if present, otherwise use the standard label.
      const label = config.displayNames[v.key] ?? v.label;
      opts.push({ key: v.key, label, type: v.type });
      seen.add(v.key);
    }

    function addOption(bareKey: string, label: string) {
      if (seen.has(bareKey)) return;
      const samples: unknown[] = [];
      if (data?.results) {
        for (const r of data.results) {
          if (bareKey in r.properties) samples.push(r.properties[bareKey]);
          if (samples.length >= 10) break;
        }
      }
      seen.add(bareKey);
      opts.push({ key: bareKey, label, type: inferPropertyType(samples) });
    }

    // Resolve a display-name override across the three key shapes the
    // .base YAML can carry: bare key, `note.<key>`, and `file.<key>`.
    // Returns `undefined` when no override exists.
    function labelOverride(bareKey: string): string | undefined {
      return (
        config.displayNames[bareKey] ??
        config.displayNames[`note.${bareKey}`] ??
        config.displayNames[`file.${bareKey}`]
      );
    }

    // Vault-wide frontmatter properties from `/api/properties`. ORDER
    // MATTERS — this loop runs BEFORE the displayNames pass so the
    // vault-wide type (e.g. `datetime`) is authoritative. If we did it
    // after, a displayNames override would shadow the property and the
    // vault-wide loop would skip it via `seen`, falling back to
    // `inferPropertyType([])` = "text" — silently reverting the user's
    // type change.
    if (vaultProperties) {
      const TYPE_MAP: Record<string, BasePropertyType> = {
        text: "text",
        list: "list",
        number: "number",
        checkbox: "checkbox",
        date: "date",
        datetime: "datetime",
        tags: "list",
        automatic: "text",
      };
      for (const p of vaultProperties) {
        if (seen.has(p.name)) continue;
        seen.add(p.name);
        opts.push({
          key: p.name,
          label: labelOverride(p.name) ?? p.name,
          type: TYPE_MAP[p.type] ?? "text",
        });
      }
    }

    // displayNames-only entries (the .base file declares a label for a
    // key that didn't make the vault catalog). Type still inferred from
    // sample data since we have no vault-wide record.
    for (const [rawKey, label] of Object.entries(config.displayNames)) {
      if (seen.has(rawKey)) continue;
      const bare = rawKey.startsWith("note.") ? rawKey.slice(5) : rawKey;
      addOption(bare, label);
    }
    // Last-resort discovery from the current result set — keeps anything
    // that's in the data but somehow missed by the vault catalog (e.g.
    // pending refresh, very fresh frontmatter). Skip `file.*` since the
    // curated virtuals are already added at the top.
    if (data?.results) {
      for (const r of data.results) {
        for (const k of Object.keys(r.properties)) {
          if (seen.has(k)) continue;
          if (k.startsWith("file.")) continue;
          addOption(k, k);
        }
      }
    }
    return opts;
  }, [config.displayNames, data?.results, vaultProperties]);

  // Bare key → type lookup, used by the table renderer to switch a cell's
  // visual when the user has retyped the column (e.g. "Checkbox" turns
  // each cell into a checkbox icon).
  const columnTypeMap = useMemo<Record<string, BasePropertyType>>(() => {
    const m: Record<string, BasePropertyType> = {};
    for (const o of propertyOptions) m[o.key] = o.type;
    return m;
  }, [propertyOptions]);

  // Filter-derived defaults (e.g. `categories: ["[[Albums]]"]`) so the new
  // note satisfies the active filter and shows up in the table immediately.
  const filterDefaultsForNew = useMemo(
    () => derivePropertyDefaults(config.filter),
    [config.filter],
  );
  // If the filter constrains "file is in folder/X", we want the new
  // record to be created INSIDE that folder so it satisfies the filter
  // and shows up in the table immediately (QA round 2 bug 46).
  const parentPathForNew = useMemo(
    () => deriveFileLocationDefault(config.filter),
    [config.filter],
  );

  // Stubs were previously seeded for every visible column so a new
  // record showed an editable cell for each one — but the user wants a
  // new note to start with ONLY the properties the active filter
  // actually constrains (has tag → tags, has property → that key, in
  // folder → parent_path). Anything else is noise / unwanted writes
  // to the frontmatter. `filterDefaults` already covers the
  // filter-derived properties via `derivePropertyDefaults`, so an
  // empty stub list collapses the create payload to exactly that
  // minimal set.
  const columnStubs = useMemo<ColumnStub[]>(() => [], []);

  // Shared write path. When the .base lives in a real vault row, PATCH it
  // and let SWR revalidate. When this is an inline ```base``` block inside a
  // note (no itemId, but a parent supplied `onSourceChange`), POST to the
  // pure-YAML transform endpoint and bubble the rewritten YAML up — the
  // caller writes it back into the ProseMirror code_block. Both paths
  // reuse the same backend op handlers, so behavior is identical between
  // standalone .base files and inline base blocks.
  const applyOp = useCallback(
    async (op: Record<string, unknown>, errLabel: string) => {
      try {
        if (itemId != null) {
          await mutationFetcher(`/api/vault/items/${itemId}/base`, {
            arg: {
              op,
              expected_updated_at: expectedUpdatedAt ?? undefined,
            },
            method: "PATCH",
          });
          await mutate(`/api/vault/items/${itemId}`);
          setConflictBanner(null);
        } else if (onSourceChange) {
          const res = await mutationFetcher<{ content: string }>(
            `/api/bases/transform`,
            { arg: { content: source, op }, method: "POST" },
          );
          onSourceChange(res.content);
          setConflictBanner(null);
        }
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          setConflictBanner(
            "This base file was changed elsewhere. Close the popover and reopen to pick up the latest version.",
          );
          if (itemId != null) await mutate(`/api/vault/items/${itemId}`);
        } else if (typeof window !== "undefined") {
          console.error((e as Error)?.message ?? errLabel);
        }
      }
    },
    [itemId, expectedUpdatedAt, mutate, source, onSourceChange],
  );

  const commitLimit = useCallback(
    async (nextLimit: number | null) => {
      if (!view) return;
      await applyOp(
        { type: "view_limit", view_name: view.name, limit: nextLimit },
        "Limit update failed",
      );
    },
    [view, applyOp],
  );

  // Persist a property type change vault-wide. Matches real Obsidian:
  // property types live at the vault level (not per-base), so the
  // `artist` column becomes "checkbox" everywhere it's used. The SWR
  // cache for `/api/properties` is invalidated so the Bases table
  // (which reads types from `propertyOptions`) re-renders with the new
  // cell visuals on the next tick.
  //
  // Skips `file.*` virtuals — those are computed from the file itself
  // and aren't real frontmatter properties; the API would 404 on them.
  const commitPropertyType = useCallback(
    async (key: string, type: string) => {
      if (key.startsWith("file.") || key === "file") return;
      try {
        await mutationFetcher(
          `/api/properties/${encodeURIComponent(key)}/type`,
          { arg: { type }, method: "PATCH" },
        );
        await mutate("/api/properties");
      } catch (e) {
        // 404 → the property exists in the popover's catalog (file
        // virtuals, vault-wide aggregate, etc.) but has zero rows
        // actually carrying it. There's nothing to retype yet, so
        // silently skip instead of throwing a scary alert.
        if (e instanceof ApiError && e.status === 404) return;
        if (typeof window !== "undefined") {
          console.error((e as Error)?.message ?? "Property type change failed");
        }
      }
    },
    [mutate],
  );

  // Persist a display-name change as a PER-BASE label override. Writes to
  // the `displayNames:` map in the .base YAML — does NOT rename the
  // underlying frontmatter key in every note. Mirrors what Obsidian's
  // Properties Edit panel does inside a base view: only the column
  // header label changes, the YAML key stays the same so data
  // continues to flow through.
  const commitDisplayName = useCallback(
    async (key: string, name: string) => {
      if (key.startsWith("file.") || key === "file") return;
      const trimmed = name.trim();
      await applyOp(
        {
          type: "set_display_name",
          key,
          // Empty / unchanged name clears the override (drops the
          // map entry). The backend tolerates both forms.
          name: trimmed && trimmed !== key ? trimmed : null,
        },
        "Display name change failed",
      );
    },
    [applyOp],
  );

  // Commit a property value change on one row. Works for ANY cell type
  // (checkbox, text, number, date, datetime, list) — the value is passed
  // through verbatim to the per-item properties PATCH endpoint, which
  // accepts any JSON serialisable scalar / list.
  //
  // Patches the bases-query SWR caches OPTIMISTICALLY so the cell flips
  // instantly — no refetch, no table reload flicker. The backend PATCH
  // runs in the background; if it fails we revalidate to sync back to
  // the server's truth.
  const commitPropertyValue = useCallback(
    async (rowItemId: number, key: string, next: unknown) => {
      const basesQueryFilter = (k: unknown): boolean =>
        Array.isArray(k) && (k as unknown[])[0] === "bases-query";

      type BasesQueryShape = {
        results: Array<{
          item: { id: number };
          properties: Record<string, unknown>;
        }>;
      };
      void mutate(
        basesQueryFilter,
        (current: BasesQueryShape | undefined) => {
          if (!current) return current;
          return {
            ...current,
            results: current.results.map((r) =>
              r.item.id === rowItemId
                ? {
                    ...r,
                    properties: { ...r.properties, [key]: next },
                  }
                : r,
            ),
          };
        },
        { revalidate: false },
      );

      try {
        await mutationFetcher(
          `/api/vault/items/${rowItemId}/properties`,
          { arg: { set: { [key]: next } }, method: "PATCH" },
        );
      } catch (e) {
        void mutate(basesQueryFilter, undefined, { revalidate: true });
        if (typeof window !== "undefined") {
          console.error((e as Error)?.message ?? "Property update failed");
        }
      }
    },
    [mutate],
  );

  // Build TSV (tab-separated, with header row) from the currently rendered
  // rows and columns — what the user sees is what gets copied. TSV is
  // Obsidian's convention; pastes cleanly into spreadsheet apps.
  const copyToClipboard = useCallback(async () => {
    if (!view || !displayResults) return;
    const headers = view.order.map((c) => headerLabelFor(c, config));
    const lines = [headers.join("\t")];
    for (const r of displayResults) {
      lines.push(
        view.order
          .map((col) => formatCellForExport(r, col))
          .map((v) => v.replace(/\t/g, " ").replace(/\r?\n/g, " "))
          .join("\t"),
      );
    }
    const text = lines.join("\n");
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
    } else {
      throw new Error("Clipboard API not available");
    }
  }, [view, displayResults, config]);

  const commitColumns = useCallback(
    async (nextOrder: string[]) => {
      if (!view) return;
      await applyOp(
        { type: "view_columns", view_name: view.name, order: nextOrder },
        "Column update failed",
      );
    },
    [view, applyOp],
  );

  const commitGroupBy = useCallback(
    async (next: string | null) => {
      if (!view) return;
      await applyOp(
        { type: "view_group_by", view_name: view.name, group_by: next },
        "Group by update failed",
      );
    },
    [view, applyOp],
  );

  const commitGroupByDirection = useCallback(
    async (next: "ASC" | "DESC" | null) => {
      if (!view) return;
      await applyOp(
        {
          type: "view_group_by_direction",
          view_name: view.name,
          direction: next,
        },
        "Group by direction update failed",
      );
    },
    [view, applyOp],
  );

  const commitSort = useCallback(
    async (nextSort: SortEntry[]) => {
      if (!view) return;
      await applyOp(
        { type: "view_sort", view_name: view.name, sort: nextSort },
        "Sort update failed",
      );
    },
    [view, applyOp],
  );

  const commitFilter = useCallback(
    async (next: Predicate | null) => {
      const { conjunction, clauses } = emitFilters(next);
      await applyOp(
        { type: "filters", conjunction, clauses },
        "Filter update failed",
      );
    },
    [applyOp],
  );

  // Per-view filter PATCH — same shape as `commitFilter` but targets the
  // active view's `filter:` block instead of the top-level one.
  const commitViewFilter = useCallback(
    async (next: Predicate | null) => {
      if (!view) return;
      const { conjunction, clauses } = emitFilters(next);
      await applyOp(
        {
          type: "view_filters",
          view_name: view.name,
          conjunction,
          clauses,
        },
        "View filter update failed",
      );
    },
    [view, applyOp],
  );

  if (!view) {
    return (
      <div className="rounded border border-dashed border-[color:var(--obs-border,rgba(255,255,255,0.1))] px-3 py-2 text-[13px] text-[color:var(--obs-text-faint,#888)]">
        Empty Bases config &mdash; no views defined.
      </div>
    );
  }

  const headerLabel = (col: string): string => headerLabelFor(col, config);

  const writable = itemId != null || onSourceChange != null;

  return (
    // `flex flex-col h-full` so the BasesView fills its parent's height
    // (the EditorPane wraps a `.base` tab's BasesView in a `flex-1
    // min-h-0` slot). Embedded `![[X.base]]` usages don't supply a fixed
    // parent height, so `h-full` just resolves to auto there — natural
    // height stays unchanged in the embedded path.
    <div className="my-3 flex flex-col h-full">
      <div className="sticky top-0 z-20 bg-[color:var(--obs-bg,#1e1e1e)]">
      <BasesToolbar
        views={config.views}
        activeViewName={activeViewName}
        onViewChange={setActiveViewName}
        // Use the LIMITED count (`displayResults`) so the toolbar reflects
        // what's actually on screen — when the user sets a limit in the
        // Limit popover, the top number should drop to that value and the
        // toolbar should read "10 of 137 results". `totalResultCount`
        // below stays on `sortedResults.length` so the "of M" suffix
        // shows the un-limited total.
        resultCount={displayResults?.length ?? null}
        isLoading={isLoading}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        // Toolbar popovers are mutually exclusive — opening one closes
        // any other that was open. Without this, clicking Filter while
        // Properties was already open left both panels on screen at the
        // same time (the user's "previous drop down doesn't disappear"
        // complaint). Each opener nulls the other four states inline.
        onFilterButtonClick={
          writable
            ? (rect) => {
                setSortPopover(null);
                setPropsPopover(null);
                setLimitPopover(null);
                setNewPopover(null);
                setFilterPopover({ rect });
              }
            : undefined
        }
        filterActive={config.filter != null}
        onSortButtonClick={
          writable
            ? (rect) => {
                setFilterPopover(null);
                setPropsPopover(null);
                setLimitPopover(null);
                setNewPopover(null);
                setSortPopover({ rect });
              }
            : undefined
        }
        sortActive={(view?.sort.length ?? 0) > 0}
        onPropertiesButtonClick={
          writable
            ? (rect) => {
                setFilterPopover(null);
                setSortPopover(null);
                setLimitPopover(null);
                setNewPopover(null);
                setPropsPopover({ rect });
              }
            : undefined
        }
        onResultCountClick={
          writable
            ? (rect) => {
                setFilterPopover(null);
                setSortPopover(null);
                setPropsPopover(null);
                setNewPopover(null);
                setLimitPopover({ rect });
              }
            : undefined
        }
        totalResultCount={sortedResults?.length ?? null}
        onNewClick={
          writable
            ? (rect) => {
                setFilterPopover(null);
                setSortPopover(null);
                setPropsPopover(null);
                setLimitPopover(null);
                setNewPopover({ rect });
              }
            : undefined
        }
      />
      </div>
      {error ? (
        <div className="mt-2 rounded border border-red-400/30 px-3 py-2 text-[13px] text-red-400">
          Failed to load query results.
        </div>
      ) : (
        <div className="mt-2 flex-1 min-h-0 overflow-auto rounded border border-[color:var(--obs-border,rgba(255,255,255,0.08))]">
          <table className="w-full border-collapse">
            <thead>
              <tr className="text-left text-[12px] text-[color:var(--obs-text-muted,#a3a3a3)]">
                {columns.map((col) => {
                  // Click-to-sort on the column header — toggles between
                  // ASC / DESC / cleared, scoped to a single property at a
                  // time (matches Obsidian's table-view UX). Persists via
                  // the same `commitSort` path the toolbar sort dropdown
                  // uses, so the YAML round-trips correctly.
                  const currentSort = view?.sort?.[0];
                  const isActive = currentSort?.property === col;
                  const nextDir: "ASC" | "DESC" | null = !isActive
                    ? "ASC"
                    : currentSort?.direction === "ASC"
                      ? "DESC"
                      : null;
                  const arrow = isActive
                    ? currentSort?.direction === "ASC"
                      ? " ▲"
                      : " ▼"
                    : "";
                  const isDragging = draggedCol === col;
                  const isDropTarget =
                    dropTargetCol === col && draggedCol !== null && draggedCol !== col;
                  // Insertion cue: line on the left edge if dragging from a
                  // column that's to the right of `col`, otherwise on the
                  // right edge. Matches the "drop before / after" feel of
                  // most table-column reorder UIs.
                  let cueClass = "";
                  if (isDropTarget && draggedCol) {
                    const fromIdx = columns.indexOf(draggedCol);
                    const toIdx = columns.indexOf(col);
                    cueClass =
                      fromIdx > toIdx
                        ? "shadow-[inset_2px_0_0_0_var(--obs-accent,#7f6df2)]"
                        : "shadow-[inset_-2px_0_0_0_var(--obs-accent,#7f6df2)]";
                  }
                  return (
                    <th
                      key={col}
                      draggable={writable}
                      onDragStart={(e) => {
                        if (!writable) return;
                        setDraggedCol(col);
                        e.dataTransfer.effectAllowed = "move";
                        // Required for Firefox to actually start the drag.
                        e.dataTransfer.setData("text/plain", col);
                      }}
                      onDragOver={(e) => {
                        if (!draggedCol || draggedCol === col) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (dropTargetCol !== col) setDropTargetCol(col);
                      }}
                      onDragLeave={(e) => {
                        // Only clear when leaving the <th> entirely, not when
                        // crossing into a child span.
                        if (
                          e.currentTarget.contains(
                            e.relatedTarget as Node | null,
                          )
                        ) {
                          return;
                        }
                        if (dropTargetCol === col) setDropTargetCol(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (!draggedCol || draggedCol === col) {
                          setDraggedCol(null);
                          setDropTargetCol(null);
                          return;
                        }
                        const fromIdx = columns.indexOf(draggedCol);
                        const toIdx = columns.indexOf(col);
                        if (fromIdx < 0 || toIdx < 0) {
                          setDraggedCol(null);
                          setDropTargetCol(null);
                          return;
                        }
                        const nextOrder = [...columns];
                        nextOrder.splice(fromIdx, 1);
                        nextOrder.splice(toIdx, 0, draggedCol);
                        justDraggedRef.current = true;
                        setDraggedCol(null);
                        setDropTargetCol(null);
                        void commitColumns(nextOrder);
                      }}
                      onDragEnd={() => {
                        setDraggedCol(null);
                        setDropTargetCol(null);
                      }}
                      onClick={() => {
                        // The synthetic click that fires right after a drop
                        // would otherwise toggle the column's sort. Swallow
                        // it once and resume normal sorting on the next
                        // click.
                        if (justDraggedRef.current) {
                          justDraggedRef.current = false;
                          return;
                        }
                        void commitSort(
                          nextDir === null
                            ? []
                            : [{ property: col, direction: nextDir }],
                        );
                      }}
                      className={`sticky top-0 z-10 bg-[color:var(--obs-bg,#1e1e1e)] border-b border-[color:var(--obs-border,rgba(255,255,255,0.08))] whitespace-nowrap px-3 py-1.5 font-medium select-none hover:text-[color:var(--obs-text,#dcddde)] ${
                        writable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
                      } ${isDragging ? "opacity-50" : ""} ${cueClass}`}
                    >
                      {headerLabel(col)}
                      <span className="text-[10px]">{arrow}</span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            {groupedResults ? (
              groupedResults.map((g) => (
                <tbody key={g.label}>
                  <tr className="bg-white/[0.03]">
                    <td
                      colSpan={columns.length || 1}
                      className="px-3 py-1 text-[11px] font-medium uppercase tracking-wide text-[color:var(--obs-text-muted,#a3a3a3)]"
                    >
                      {g.label}
                      <span className="ml-2 normal-case font-normal text-[color:var(--obs-text-faint,#888)]">
                        {g.rows.length}
                      </span>
                    </td>
                  </tr>
                  {g.rows.map((r) => (
                    <BasesRow
                      key={`${g.label}::${r.item.id}`}
                      item={r.item}
                      properties={r.properties}
                      columns={columns}
                      columnTypes={columnTypeMap}
                      onCommitProperty={(id, key, next) =>
                        void commitPropertyValue(id, key, next)
                      }
                      onOpenItem={onOpenItem}
                    />
                  ))}
                </tbody>
              ))
            ) : (
              <tbody>
                {displayResults?.map((r) => (
                  <BasesRow
                    key={r.item.id}
                    item={r.item}
                    properties={r.properties}
                    columns={columns}
                    columnTypes={columnTypeMap}
                    onCommitProperty={(id, key, next) =>
                      void commitPropertyValue(id, key, next)
                    }
                    onOpenItem={onOpenItem}
                  />
                ))}
              </tbody>
            )}
          </table>
          {displayResults && displayResults.length === 0 && searchQuery ? (
            <div className="px-3 py-3 text-center text-[12px] text-[color:var(--obs-text-faint,#888)]">
              No matches for &ldquo;{searchQuery}&rdquo;
            </div>
          ) : null}
        </div>
      )}

      <FilterPopover
        open={filterPopover != null}
        anchorRect={
          filterPopover
            ? {
                left: filterPopover.rect.left,
                top: filterPopover.rect.top,
                bottom: filterPopover.rect.bottom,
              }
            : null
        }
        current={config.filter}
        viewFilter={view?.filter ?? null}
        propertyOptions={propertyOptions}
        onCommit={(next) => void commitFilter(next)}
        onCommitViewFilter={
          // Only enable per-view editing when this base file is writable
          // (itemId present) AND a view is actually active. Without either,
          // the popover falls back to its disabled "This view" placeholder.
          writable && view ? (next) => void commitViewFilter(next) : undefined
        }
        onClose={() => setFilterPopover(null)}
        banner={conflictBanner}
        onDismissBanner={() => setConflictBanner(null)}
        // Persist the row tree per base — keyed by itemId so each .base
        // file has its own structure that survives popover close/reopen
        // and page reloads. Omitted when itemId is null (read-only embed
        // surfaces) so we don't write to a shared "anon" slot.
        storageKey={itemId != null ? `bases:filter:${itemId}` : undefined}
      />

      <SortPopover
        open={sortPopover != null}
        anchorRect={
          sortPopover
            ? {
                left: sortPopover.rect.left,
                top: sortPopover.rect.top,
                bottom: sortPopover.rect.bottom,
              }
            : null
        }
        current={view?.sort ?? []}
        groupBy={view?.groupBy ?? null}
        groupByDirection={view?.groupByDirection ?? null}
        propertyOptions={propertyOptions}
        onCommit={(next) => void commitSort(next)}
        onGroupByCommit={(next) => void commitGroupBy(next)}
        onGroupByDirectionCommit={(next) =>
          void commitGroupByDirection(next)
        }
        onClose={() => setSortPopover(null)}
        banner={conflictBanner}
        onDismissBanner={() => setConflictBanner(null)}
      />

      <PropertiesPopover
        open={propsPopover != null}
        anchorRect={
          propsPopover
            ? {
                left: propsPopover.rect.left,
                top: propsPopover.rect.top,
                bottom: propsPopover.rect.bottom,
              }
            : null
        }
        available={propertyOptions}
        currentOrder={view?.order ?? []}
        onCommit={(next) => void commitColumns(next)}
        onPropertyTypeChange={(key, type) => void commitPropertyType(key, type)}
        onDisplayNameChange={(key, name) => void commitDisplayName(key, name)}
        onClose={() => setPropsPopover(null)}
        banner={conflictBanner}
        onDismissBanner={() => setConflictBanner(null)}
      />

      <LimitPopover
        open={limitPopover != null}
        anchorRect={
          limitPopover
            ? {
                left: limitPopover.rect.left,
                top: limitPopover.rect.top,
                bottom: limitPopover.rect.bottom,
              }
            : null
        }
        current={view?.limit ?? null}
        totalCount={filteredResults?.length ?? null}
        onCommit={(next) => void commitLimit(next)}
        onCopyClipboard={copyToClipboard}
        onClose={() => setLimitPopover(null)}
        banner={conflictBanner}
        onDismissBanner={() => setConflictBanner(null)}
      />

      <NewRecordPopover
        open={newPopover != null}
        anchorRect={
          newPopover
            ? {
                left: newPopover.rect.left,
                top: newPopover.rect.top,
                bottom: newPopover.rect.bottom,
              }
            : null
        }
        filterDefaults={filterDefaultsForNew}
        parentPath={parentPathForNew}
        columnStubs={columnStubs}
        onClose={() => setNewPopover(null)}
        onOpenItem={(it) => onOpenItem?.(it)}
      />
    </div>
  );
}

// ── Sort + export helpers ───────────────────────────────────────────────

type ResultRow = {
  item: VaultItem;
  properties: Record<string, unknown>;
  /** Optional per-row aggregates (size / embeds / links / tags) computed
   *  by the backend so sort + group-by on `file.*` virtuals work without
   *  refetching each row's content. */
  file_meta?: {
    size?: number;
    embeds?: string[];
    links?: string[];
    tags?: string[];
    backlinks?: string[];
  };
};

function readSortValue(row: ResultRow, property: string): unknown {
  // ── `file.*` virtuals ────────────────────────────────────────────────
  // Mirrors the property options the BasesDropdowns expose. Without
  // these branches, picking e.g. `file.folder` in the Sort popover
  // would resolve via `row.properties["file.folder"]` (always undefined,
  // since frontmatter doesn't have that key) and the sort would silently
  // no-op — the symptom the user reported as "sort doesn't work".
  if (property === "file" || property === "file.name") return row.item.name;
  if (property === "file.path") return row.item.path;
  if (property === "file.folder") return row.item.parent_path;
  if (property === "file.ext") {
    const dot = row.item.name.lastIndexOf(".");
    return dot > 0 ? row.item.name.slice(dot + 1).toLowerCase() : "";
  }
  if (property === "file.ctime" || property === "file.created") {
    return row.item.created_at;
  }
  if (property === "file.mtime" || property === "file.modified") {
    return row.item.updated_at;
  }
  // Body-derived aggregates the backend computes per row. Returning
  // the list itself lets `compareSortValues` fall back to its
  // "compare first element" behaviour for sort, and the group-by
  // path renders one group per distinct value.
  if (property === "file.size") return row.file_meta?.size;
  if (property === "file.embeds") return row.file_meta?.embeds;
  if (property === "file.links") return row.file_meta?.links;
  if (property === "file.tags") return row.file_meta?.tags;
  if (property === "file.backlinks") return row.file_meta?.backlinks;
  // Frontmatter keys (note.<x> → bare x, and any other property name).
  if (property.startsWith("note.")) {
    return row.properties[property.slice(5)];
  }
  return row.properties[property];
}

function headerLabelFor(col: string, config: BaseConfig): string {
  if (config.displayNames[col]) return config.displayNames[col];
  // displayNames keyed with `note.X` should also match a bare `X` column.
  const noteKey = `note.${col}`;
  if (config.displayNames[noteKey]) return config.displayNames[noteKey];
  if (col === "file.name") return "Name";
  if (col === "file.path") return "Path";
  return col.startsWith("note.") ? col.slice(5) : col;
}

function formatCellForExport(row: ResultRow, col: string): string {
  const v = readSortValue(row, col);
  if (v == null) return "";
  if (Array.isArray(v)) return v.map((x) => String(x)).join(", ");
  return String(v);
}

/** Compare two property values for sort. Nulls sort to the end. Numeric
 *  values compared numerically; ISO date strings parsed as dates; everything
 *  else falls back to locale string compare. Arrays use their first element.
 */
function compareSortValues(a: unknown, b: unknown): number {
  const av = Array.isArray(a) ? a[0] : a;
  const bv = Array.isArray(b) ? b[0] : b;
  if (av == null && bv == null) return 0;
  if (av == null) return 1;
  if (bv == null) return -1;
  if (typeof av === "number" && typeof bv === "number") return av - bv;
  // ISO-date detection — `2026-05-21` and `2026-05-21T...` both parse cleanly.
  if (typeof av === "string" && typeof bv === "string") {
    const ad = Date.parse(av);
    const bd = Date.parse(bv);
    if (!Number.isNaN(ad) && !Number.isNaN(bd) && /\d{4}-\d{2}-\d{2}/.test(av) && /\d{4}-\d{2}-\d{2}/.test(bv)) {
      return ad - bd;
    }
  }
  return String(av).localeCompare(String(bv));
}
