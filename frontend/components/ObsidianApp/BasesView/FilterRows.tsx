"use client";

// Row renderer components extracted from FilterPopover.tsx to keep that
// file under the 800-line limit. All state lives on the FilterSection in
// FilterPopover.tsx; these components are pure render + callback wiring.

import { Code2, Plus, Trash2, Wand2 } from "lucide-react";
import type { KeyboardEvent } from "react";

import { cn } from "@/lib/utils";

import { FileLinksValue } from "./FileLinksValue";
import {
  ConjunctionSelect,
  OperatorSelect,
  PropertySelect,
} from "./FilterDropdowns";
import {
  FolderValue,
  PropertyKeyValue,
  PropertyValueAutocomplete,
  TagValue,
} from "./FilterValueInputs";
import {
  WIKILINK_VALUE_RE,
  type ClauseRow,
  type ConjunctionKind,
  type FilterRow,
  type GroupRow,
  type OpKind,
  type PropertyOption,
  type RowItem,
} from "./filterTypes";

// Re-export ConjunctionSelect so existing FilterPopover imports keep
// working — the actual implementation now lives in FilterDropdowns.tsx.
export { ConjunctionSelect } from "./FilterDropdowns";

// ── Single row ───────────────────────────────────────────────────────────

interface FilterRowViewProps {
  row: FilterRow;
  prefixLabel: string;
  propertyOptions: PropertyOption[];
  opsFor: (property: string) => OpKind[];
  onPatch: (patch: Partial<FilterRow>) => void;
  onToggleRaw: () => void;
  onDelete: () => void;
}

export function FilterRowView({
  row,
  prefixLabel,
  propertyOptions,
  opsFor,
  onPatch,
  onToggleRaw,
  onDelete,
}: FilterRowViewProps) {
  const validOps = opsFor(row.property);

  function onPropertyChange(newProp: string) {
    const ops = opsFor(newProp);
    const newOp = ops.includes(row.operator) ? row.operator : ops[0];
    onPatch({ property: newProp, operator: newOp });
  }

  function onRawKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.currentTarget.blur();
    }
  }

  const wikiMatch = row.value.match(WIKILINK_VALUE_RE);
  // Each file-scoped operator picks its value from a different data source,
  // so the row swaps in an operator-specific autocomplete instead of the
  // generic text input.
  const isLinkOp =
    row.operator === "links_to" || row.operator === "does_not_link_to";
  const isTagOp =
    row.operator === "has_tag" || row.operator === "does_not_have_tag";
  const isFolderOp =
    row.operator === "in_folder" || row.operator === "is_not_in_folder";
  const isPropertyKeyOp =
    row.operator === "has_property" ||
    row.operator === "does_not_have_property";
  // For arbitrary frontmatter properties (everything that isn't a `file.*`
  // virtual or the `file` primitive itself), the value input should surface
  // the distinct values already used across the vault — matches Obsidian's
  // filter UX, where typing in the value field drops down a list of e.g.
  // status / system / tags / topics. Sourced from /api/properties/{name}/values.
  const isFrontmatterProperty =
    row.property !== "file" && !row.property.startsWith("file.");

  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded bg-white/[0.03] px-1 py-1">
      <span className="w-12 shrink-0 pl-1 text-[12px] text-[color:var(--obs-text-faint,#888)]">
        {prefixLabel}
      </span>

      {row.raw ? (
        <input
          type="text"
          value={row.rawText}
          onChange={(e) => onPatch({ rawText: e.target.value })}
          onKeyDown={onRawKeyDown}
          spellCheck={false}
          placeholder="Advanced filter"
          className={cn(
            "flex-1 rounded bg-white/[0.04] px-2 py-1 text-[12.5px] outline-none",
            "text-[color:var(--obs-text,#dcddde)] placeholder:text-[color:var(--obs-text-faint,#666)]",
            "hover:bg-white/[0.06] focus:bg-white/[0.06]",
          )}
        />
      ) : (
        <>
          <PropertySelect
            value={row.property}
            options={propertyOptions}
            onChange={onPropertyChange}
            className="flex-1 min-w-[100px] max-w-[180px]"
          />
          <OperatorSelect
            value={row.operator}
            options={validOps}
            onChange={(op) => onPatch({ operator: op })}
            className="min-w-[140px]"
          />
          {isLinkOp ? (
            <FileLinksValue
              value={row.value}
              onChange={(next) => onPatch({ value: next })}
            />
          ) : isTagOp ? (
            <TagValue
              value={row.value}
              onChange={(next) => onPatch({ value: next })}
            />
          ) : isFolderOp ? (
            <FolderValue
              value={row.value}
              onChange={(next) => onPatch({ value: next })}
            />
          ) : isPropertyKeyOp ? (
            <PropertyKeyValue
              value={row.value}
              onChange={(next) => onPatch({ value: next })}
              options={propertyOptions}
            />
          ) : wikiMatch ? (
            <button
              type="button"
              onClick={() => onPatch({ value: row.value })}
              className={cn(
                "flex-1 min-w-[80px] truncate rounded bg-white/[0.04] px-2 py-1 text-left",
                "text-[color:var(--obs-accent,#8b5cf6)] underline decoration-[color:var(--obs-accent,#8b5cf6)]/40",
                "hover:bg-white/[0.06]",
              )}
              title="Wikilink value"
            >
              {wikiMatch[1]}
            </button>
          ) : isFrontmatterProperty ? (
            <PropertyValueAutocomplete
              value={row.value}
              onChange={(next) => onPatch({ value: next })}
              property={row.property}
            />
          ) : (
            <input
              type="text"
              value={row.value}
              onChange={(e) => onPatch({ value: e.target.value })}
              placeholder="Empty"
              className={cn(
                "flex-1 min-w-[80px] rounded bg-white/[0.04] px-2 py-1",
                "outline-none placeholder:text-[color:var(--obs-text-faint,#666)]",
                "hover:bg-white/[0.06] focus:bg-white/[0.06]",
              )}
            />
          )}
        </>
      )}

      <button
        type="button"
        onClick={onToggleRaw}
        aria-pressed={row.raw}
        aria-label={
          row.raw ? "Switch to structured editor" : "Switch to advanced filter"
        }
        className={cn(
          "rounded p-1",
          "text-[color:var(--obs-text-faint,#888)] hover:bg-white/[0.06] hover:text-[color:var(--obs-accent,#8b5cf6)]",
        )}
        title={row.raw ? "Switch to structured editor" : "Switch to advanced filter"}
      >
        {row.raw ? (
          // Wand icon: signals "go back to the guided / structured editor"
          // — matches the Obsidian reference where the advanced-mode toggle
          // swaps the </> glyph for a wand once you're in advanced mode.
          <Wand2 className="h-3.5 w-3.5" strokeWidth={1.75} />
        ) : (
          <Code2 className="h-3.5 w-3.5" strokeWidth={1.75} />
        )}
      </button>
      <button
        type="button"
        onClick={onDelete}
        aria-label="Delete filter"
        className="rounded p-1 text-[color:var(--obs-text-faint,#888)] hover:bg-white/[0.06] hover:text-[color:var(--obs-text,#dcddde)]"
      >
        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
      </button>
    </div>
  );
}

// ── RowsList: recursive renderer for one container's rows ───────────────

interface RowsListProps {
  rows: RowItem[];
  conjunction: ConjunctionKind;
  containerId: string | null;
  propertyOptions: PropertyOption[];
  opsFor: (property: string) => OpKind[];
  onUpdateRow: (id: string, patch: Partial<ClauseRow>) => void;
  onUpdateGroupConjunction: (id: string, c: ConjunctionKind) => void;
  onToggleRaw: (id: string) => void;
  onDelete: (id: string) => void;
  onAddClause: (containerId: string | null) => void;
  onAddGroup: (containerId: string | null) => void;
}

export function RowsList({
  rows,
  conjunction,
  containerId,
  propertyOptions,
  opsFor,
  onUpdateRow,
  onUpdateGroupConjunction,
  onToggleRaw,
  onDelete,
  onAddClause,
  onAddGroup,
}: RowsListProps) {
  return (
    <>
      {rows.length === 0 ? (
        <div className="rounded border border-dashed border-white/10 px-3 py-2 text-center text-[12px] text-[color:var(--obs-text-faint,#666)]">
          No filters yet. Click &ldquo;Add filter&rdquo; below.
        </div>
      ) : (
        <div className="space-y-1">
          {rows.map((r, i) => {
            // Prefix: "where" for the first row, then either "and" or "or".
            // "none" reads naturally as a list of conjoined conditions, so
            // it shares the "and" prefix (Obsidian does the same).
            const prefix =
              i === 0 ? "where" : conjunction === "or" ? "or" : "and";
            if (r.kind === "group") {
              return (
                <GroupRowView
                  key={r.id}
                  group={r}
                  prefixLabel={prefix}
                  propertyOptions={propertyOptions}
                  opsFor={opsFor}
                  onUpdateRow={onUpdateRow}
                  onUpdateGroupConjunction={onUpdateGroupConjunction}
                  onToggleRaw={onToggleRaw}
                  onDelete={onDelete}
                  onAddClause={onAddClause}
                  onAddGroup={onAddGroup}
                />
              );
            }
            return (
              <FilterRowView
                key={r.id}
                row={r}
                prefixLabel={prefix}
                propertyOptions={propertyOptions}
                opsFor={opsFor}
                onPatch={(patch) => onUpdateRow(r.id, patch)}
                onToggleRaw={() => onToggleRaw(r.id)}
                onDelete={() => onDelete(r.id)}
              />
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => onAddClause(containerId)}
          className={cn(
            "flex items-center gap-1 rounded px-1 py-1 text-[12px]",
            "text-[color:var(--obs-text-faint,#888)] hover:bg-white/[0.04] hover:text-[color:var(--obs-text,#dcddde)]",
          )}
        >
          <Plus className="h-3 w-3" strokeWidth={1.75} />
          Add filter
        </button>
        <button
          type="button"
          onClick={() => onAddGroup(containerId)}
          className={cn(
            "flex items-center gap-1 rounded px-1 py-1 text-[12px]",
            "text-[color:var(--obs-text-faint,#888)] hover:bg-white/[0.04] hover:text-[color:var(--obs-text,#dcddde)]",
          )}
        >
          <Plus className="h-3 w-3" strokeWidth={1.75} />
          Add filter group
        </button>
      </div>
    </>
  );
}

// ── GroupRowView: one nested filter-group block ─────────────────────────

interface GroupRowViewProps {
  group: GroupRow;
  prefixLabel: string;
  propertyOptions: PropertyOption[];
  opsFor: (property: string) => OpKind[];
  onUpdateRow: (id: string, patch: Partial<ClauseRow>) => void;
  onUpdateGroupConjunction: (id: string, c: ConjunctionKind) => void;
  onToggleRaw: (id: string) => void;
  onDelete: (id: string) => void;
  onAddClause: (containerId: string | null) => void;
  onAddGroup: (containerId: string | null) => void;
}

function GroupRowView({
  group,
  prefixLabel,
  propertyOptions,
  opsFor,
  onUpdateRow,
  onUpdateGroupConjunction,
  onToggleRaw,
  onDelete,
  onAddClause,
  onAddGroup,
}: GroupRowViewProps) {
  return (
    <div className="rounded border border-white/[0.06] bg-white/[0.02] p-2 space-y-1.5">
      <div className="flex items-center gap-2">
        <span className="w-12 shrink-0 pl-1 text-[12px] text-[color:var(--obs-text-faint,#888)]">
          {prefixLabel}
        </span>
        <ConjunctionSelect
          value={group.conjunction}
          onChange={(c) => onUpdateGroupConjunction(group.id, c)}
          className="flex-1"
        />
        <button
          type="button"
          onClick={() => onDelete(group.id)}
          aria-label="Delete filter group"
          title="Delete filter group"
          className="rounded p-1 text-[color:var(--obs-text-faint,#888)] hover:bg-white/[0.06] hover:text-[color:var(--obs-text,#dcddde)]"
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </div>
      <div className="pl-3 space-y-1.5">
        <RowsList
          rows={group.rows}
          conjunction={group.conjunction}
          containerId={group.id}
          propertyOptions={propertyOptions}
          opsFor={opsFor}
          onUpdateRow={onUpdateRow}
          onUpdateGroupConjunction={onUpdateGroupConjunction}
          onToggleRaw={onToggleRaw}
          onDelete={onDelete}
          onAddClause={onAddClause}
          onAddGroup={onAddGroup}
        />
      </div>
    </div>
  );
}
