import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import type { VaultItem } from "@/components/ObsidianApp/types";
import type { BasePropertyType } from "@/lib/bases";

import { usePreviewTrigger } from "../HoverPreview";
import { WikilinkChip } from "../Wikilink/WikilinkChip";
import { dispatchWikilinkClick } from "../Wikilink/wikilinkClick";

const WIKILINK_RE = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/;
// http(s) URL — requires the protocol prefix so a plain string like
// "stephango.com" doesn't accidentally become an external link.
const URL_RE = /^https?:\/\/\S+$/i;

function parseWikilink(value: unknown): { name: string; alias: string | null } | null {
  if (typeof value !== "string") return null;
  const m = value.match(WIKILINK_RE);
  if (!m) return null;
  return { name: m[1].trim(), alias: m[2]?.trim() ?? null };
}

function isUrl(value: unknown): value is string {
  return typeof value === "string" && URL_RE.test(value.trim());
}

// External-link <a> for `http(s)://...` cell values. Always opens in a new
// browser tab — these aren't vault notes, they're external resources.
function ExternalLink({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="break-all text-[color:var(--obs-accent,#8b5cf6)] underline decoration-[color:var(--obs-accent,#8b5cf6)]/40 hover:decoration-[color:var(--obs-accent,#8b5cf6)]"
    >
      {url}
    </a>
  );
}

// Truthy-ish for the checkbox-typed cell: real booleans, `"true"`/`"yes"`
// strings, and non-zero numbers count as checked. Everything else,
// including missing values, renders as an unchecked box. Matches the
// loose coercion Obsidian uses for checkbox-typed frontmatter columns.
function asChecked(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    return v === "true" || v === "yes" || v === "1" || v === "x";
  }
  return false;
}

// Interactive checkbox cell — clicking flips the value and the parent
// PATCHes the note's frontmatter. Style mirrors the Properties popover
// checkbox so the surfaces feel like one design system.
function CheckboxCell({
  value,
  onCommit,
}: {
  value: unknown;
  onCommit?: (next: boolean) => void;
}) {
  const checked = asChecked(value);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={!onCommit}
      onClick={(e) => {
        e.stopPropagation();
        onCommit?.(!checked);
      }}
      className={
        "inline-flex h-[14px] w-[14px] shrink-0 items-center justify-center rounded-[3px] border " +
        (checked
          ? "border-[color:var(--obs-accent,#8b5cf6)] bg-[color:var(--obs-accent,#8b5cf6)]"
          : "border-white/20 bg-transparent hover:border-white/40") +
        (onCommit ? " cursor-pointer" : " cursor-default")
      }
    >
      {checked ? (
        <Check className="h-2.5 w-2.5 text-white" strokeWidth={3.5} />
      ) : (
        <span
          aria-hidden="true"
          className="block h-[2px] w-[6px] rounded-sm bg-white/30"
        />
      )}
    </button>
  );
}

// Format helpers used by the inline edit cell's display state. Each one
// turns the stored YAML value (which can be a primitive, an ISO string,
// or `null`) into something readable for the table. The unparseable
// fallback is the raw string so the user can still see + edit junk.
function formatDate(value: unknown): string {
  if (value == null || value === "") return "";
  const s = String(value);
  // Already in `YYYY-MM-DD`: keep as-is.
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toISOString().slice(0, 10);
}
function formatDatetime(value: unknown): string {
  if (value == null || value === "") return "";
  const s = String(value);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  // Local-time `YYYY-MM-DDTHH:mm` — round-trip with the native datetime
  // input expects this exact shape.
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}
function formatNumber(value: unknown): string {
  if (value == null || value === "") return "";
  const n = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(n)) return String(value);
  return n.toLocaleString();
}

// Inline-editable cell. Renders a formatted display value; click swaps
// to a native input (`text` / `number` / `date` / `datetime-local`);
// Enter or blur commits via `onCommit`; Escape cancels.
//
// Commit values are normalised back to the YAML-friendly shape:
//   text     → string
//   number   → number (NaN → null so the property gets cleared)
//   date     → "YYYY-MM-DD"
//   datetime → "YYYY-MM-DDTHH:mm:ss" (seconds zero-padded)
function InlineEditCell({
  value,
  kind,
  onCommit,
}: {
  value: unknown;
  kind: "text" | "number" | "date" | "datetime";
  onCommit?: (next: unknown) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string>("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) {
      // Focus + select-all so the user starts typing into a clean field.
      queueMicrotask(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [editing]);

  const display =
    kind === "date"
      ? formatDate(value)
      : kind === "datetime"
        ? formatDatetime(value)
        : kind === "number"
          ? formatNumber(value)
          : value == null
            ? ""
            : String(value);

  if (editing && onCommit) {
    const inputType =
      kind === "number"
        ? "number"
        : kind === "date"
          ? "date"
          : kind === "datetime"
            ? "datetime-local"
            : "text";
    const seed =
      kind === "date"
        ? formatDate(value)
        : kind === "datetime"
          ? formatDatetime(value)
          : kind === "number"
            ? value == null
              ? ""
              : String(value)
            : value == null
              ? ""
              : String(value);
    const initial = draft || seed;
    const commit = (raw: string) => {
      if (raw === "") {
        onCommit(null);
      } else if (kind === "number") {
        const n = Number(raw);
        onCommit(Number.isNaN(n) ? null : n);
      } else if (kind === "datetime") {
        // Native datetime-local emits `YYYY-MM-DDTHH:mm`; pad seconds so
        // the YAML round-trip carries a stable shape.
        onCommit(raw.length === 16 ? `${raw}:00` : raw);
      } else {
        onCommit(raw);
      }
      setEditing(false);
      setDraft("");
    };
    return (
      <input
        ref={inputRef}
        type={inputType}
        defaultValue={initial}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit((e.target as HTMLInputElement).value);
          } else if (e.key === "Escape") {
            e.preventDefault();
            setEditing(false);
            setDraft("");
          }
          e.stopPropagation();
        }}
        onClick={(e) => e.stopPropagation()}
        className={
          "w-full rounded border border-[color:var(--obs-accent,#8b5cf6)] bg-black/30 px-1.5 py-0.5 " +
          "text-[13px] text-[color:var(--obs-text,#dcddde)] outline-none " +
          (kind === "number" ? "text-right tabular-nums" : "")
        }
      />
    );
  }

  return (
    <button
      type="button"
      disabled={!onCommit}
      onClick={(e) => {
        e.stopPropagation();
        if (onCommit) setEditing(true);
      }}
      className={
        "w-full text-left text-[13px] text-[color:var(--obs-text,#dcddde)] " +
        (onCommit ? "cursor-text hover:bg-white/[0.04] rounded px-1.5 -mx-1.5 py-0.5 " : "") +
        (kind === "number" ? "text-right tabular-nums" : "")
      }
    >
      {display || (
        <span className="text-[color:var(--obs-text-faint,#666)]">—</span>
      )}
    </button>
  );
}

// Editable datetime cell — TWO side-by-side inputs (one `date`, one
// `time`) instead of a single native `datetime-local`. Reasons:
//   • The native datetime-local widget hides the time portion behind a
//     small clickable region many users miss, so they end up saving a
//     date with the time still empty.
//   • Browsers render datetime-local placeholders differently per
//     locale; the split inputs are visually identical everywhere.
//   • Empty time at commit defaults to 00:00 so the YAML always carries
//     a full `YYYY-MM-DDTHH:MM:SS` string and round-trips cleanly.
function splitDatetime(value: unknown): { date: string; time: string } {
  if (value == null || value === "") return { date: "", time: "" };
  const s = String(value);
  // Try the canonical `YYYY-MM-DDTHH:MM(:SS)?` shape first — preserves
  // the original time even when the local timezone would shift it.
  const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/);
  if (m) return { date: m[1], time: m[2] ?? "" };
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return { date: "", time: "" };
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

function DatetimeEditCell({
  value,
  onCommit,
}: {
  value: unknown;
  onCommit?: (next: unknown) => void;
}) {
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) {
      queueMicrotask(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [editing]);

  // Seed value for the native `datetime-local` input. Always returns the
  // exact `YYYY-MM-DDTHH:MM` shape the widget expects so the time portion
  // is rendered (not the empty `--:--` placeholder) whenever a value
  // exists. We pull the canonical shape via `splitDatetime` to preserve
  // the original time without a timezone shift.
  const { date: vDate, time: vTime } = splitDatetime(value);
  const seed = vDate ? `${vDate}T${vTime || "00:00"}` : "";
  // Display form when not editing — friendlier `YYYY-MM-DD HH:MM` (space,
  // no `T`) so the cell reads as a date/time, not an ISO timestamp.
  const display = vDate ? `${vDate}${vTime ? ` ${vTime}` : ""}` : "";

  function commit(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) {
      onCommit?.(null);
    } else if (trimmed.length === 16) {
      // `YYYY-MM-DDTHH:MM` from a native datetime-local that has BOTH
      // date and time set. Pad seconds for a stable YAML round-trip.
      onCommit?.(`${trimmed}:00`);
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      // Date-only commit (browser didn't capture the time, or the user
      // cleared it). Default the time to `00:00:00` so the value stays
      // a valid datetime — otherwise the cell would silently flip back
      // to date-only on reload.
      onCommit?.(`${trimmed}T00:00:00`);
    } else {
      onCommit?.(trimmed);
    }
    setEditing(false);
  }

  if (editing && onCommit) {
    return (
      <input
        ref={inputRef}
        type="datetime-local"
        defaultValue={seed}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit((e.target as HTMLInputElement).value);
          } else if (e.key === "Escape") {
            e.preventDefault();
            setEditing(false);
          }
          e.stopPropagation();
        }}
        onClick={(e) => e.stopPropagation()}
        className={
          "w-full rounded border border-[color:var(--obs-accent,#8b5cf6)] bg-black/30 px-1.5 py-0.5 " +
          "text-[13px] text-[color:var(--obs-text,#dcddde)] outline-none"
        }
      />
    );
  }

  return (
    <button
      type="button"
      disabled={!onCommit}
      onClick={(e) => {
        e.stopPropagation();
        if (onCommit) setEditing(true);
      }}
      className={
        "w-full text-left text-[13px] text-[color:var(--obs-text,#dcddde)] " +
        (onCommit
          ? "cursor-text hover:bg-white/[0.04] rounded px-1.5 -mx-1.5 py-0.5"
          : "")
      }
    >
      {display || (
        <span className="text-[color:var(--obs-text-faint,#666)]">—</span>
      )}
    </button>
  );
}

// Renders a single property value as table-cell content. Wikilink strings
// and lists of wikilink strings become real <WikilinkChip>s — clicking
// dispatches `obs:wikilink-click` (same path as the editor body), which
// ObsidianApp's listener resolves + opens. Everything else is plain text;
// objects fall back to JSON for debugging.
function CellValue({ value }: { value: unknown }) {
  if (value == null || value === "") return null;
  if (Array.isArray(value)) {
    return (
      <div className="flex flex-wrap gap-1">
        {value.map((v, i) => {
          const link = parseWikilink(v);
          if (link) {
            // Table cells reference notes (categories, author, topics, …)
            // — clicks should open the linked file, creating it if it
            // doesn't exist yet (same as a body wikilink). Hover-preview
            // toggle: `bases` (this chip is rendered inside a Bases table).
            return (
              <WikilinkChip
                key={`${link.name}-${i}`}
                target={link.name}
                alias={link.alias}
                previewContext="bases"
              />
            );
          }
          if (isUrl(v)) {
            return <ExternalLink key={`${v}-${i}`} url={String(v).trim()} />;
          }
          const target = String(v);
          return (
            <button
              key={`${target}-${i}`}
              type="button"
              onClick={(e) => {
                dispatchWikilinkClick(
                  target,
                  e.ctrlKey || e.metaKey || e.shiftKey,
                );
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  dispatchWikilinkClick(target, true);
                }
              }}
              aria-label={`Open ${target}`}
              className="inline-flex items-center"
            >
              <Badge variant="neutral">{target}</Badge>
            </button>
          );
        })}
      </div>
    );
  }
  const link = parseWikilink(value);
  if (link) {
    return (
      <WikilinkChip
        target={link.name}
        alias={link.alias}
        previewContext="bases"
      />
    );
  }
  if (isUrl(value)) {
    return <ExternalLink url={String(value).trim()} />;
  }
  if (typeof value === "object") return <span>{JSON.stringify(value)}</span>;
  return <span>{String(value)}</span>;
}

// Convert a YAML list value into a normalised string array. Accepts a real
// array, a single scalar (wrapped into a 1-item list), or `null` / empty
// → `[]`. Used by ListCell to seed both display and edit modes.
function asList(value: unknown): string[] {
  if (value == null || value === "") return [];
  if (Array.isArray(value)) return value.map((v) => String(v));
  return [String(value)];
}

// Editable list cell. Display mode renders the existing chip-style view
// (wikilink-aware, same as <CellValue> for arrays). Click swaps to a
// single-line text input populated with comma-separated values. On Enter
// or blur the input is split on commas, trimmed, empties dropped, and
// committed as an array (`null` when empty so the property gets cleared).
// Esc cancels.
function ListCell({
  value,
  onCommit,
}: {
  value: unknown;
  onCommit?: (next: unknown) => void;
}) {
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const items = asList(value);

  useEffect(() => {
    if (editing) {
      queueMicrotask(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [editing]);

  if (editing && onCommit) {
    const seed = items.join(", ");
    const commit = (raw: string) => {
      const parsed = raw
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      onCommit(parsed.length === 0 ? null : parsed);
      setEditing(false);
    };
    return (
      <input
        ref={inputRef}
        type="text"
        defaultValue={seed}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit((e.target as HTMLInputElement).value);
          } else if (e.key === "Escape") {
            e.preventDefault();
            setEditing(false);
          }
          e.stopPropagation();
        }}
        onClick={(e) => e.stopPropagation()}
        placeholder="comma, separated, values"
        className={
          "w-full rounded border border-[color:var(--obs-accent,#8b5cf6)] bg-black/30 px-1.5 py-0.5 " +
          "text-[13px] text-[color:var(--obs-text,#dcddde)] outline-none"
        }
      />
    );
  }

  // NOT a <button> — `CellValue` renders wikilink chips as buttons and
  // nested <button> is invalid HTML (hydration error). Use a div with
  // role="button" + keyboard support instead. Wikilink chips inside stay
  // independently clickable; the outer keyboard handlers only trigger
  // edit mode when the user explicitly focuses this cell.
  return (
    <div
      role={onCommit ? "button" : undefined}
      tabIndex={onCommit ? 0 : undefined}
      onClick={(e) => {
        if (!onCommit) return;
        // Don't hijack a click that landed on an inner interactive
        // element (e.g. a wikilink chip). `target !== currentTarget`
        // means an interactive descendant handled it.
        if (e.target !== e.currentTarget) {
          const inner = e.target as HTMLElement;
          if (inner.closest("button, a")) return;
        }
        e.stopPropagation();
        setEditing(true);
      }}
      onKeyDown={(e) => {
        if (!onCommit) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setEditing(true);
        }
      }}
      className={
        "block w-full text-left " +
        (onCommit
          ? "cursor-text hover:bg-white/[0.04] rounded px-1.5 -mx-1.5 py-0.5"
          : "")
      }
    >
      {items.length === 0 ? (
        <span className="text-[color:var(--obs-text-faint,#666)]">—</span>
      ) : (
        <CellValue value={items} />
      )}
    </div>
  );
}

interface BasesRowProps {
  item: VaultItem;
  properties: Record<string, unknown>;
  columns: string[];
  /** Bare-key → property type. Used to switch a cell's visual when the
   *  user has retyped a column from the Properties popover's Edit panel
   *  (e.g. `"checkbox"` flips the column to checkbox icons). Missing
   *  keys fall through to the default `<CellValue>` renderer. */
  columnTypes?: Record<string, BasePropertyType>;
  /** Called when the user commits a new value in any editable cell —
   *  checkbox toggle, text/number edit, date pick, etc. Parent PATCHes
   *  the note's frontmatter. Omit to make cells read-only. */
  onCommitProperty?: (itemId: number, key: string, next: unknown) => void;
  onOpenItem?: (item: VaultItem) => void;
}

// One row of the Bases table. The `file.name` column renders the item name
// as a clickable link; everything else dispatches to <CellValue>.
export function BasesRow({
  item,
  properties,
  columns,
  columnTypes,
  onCommitProperty,
  onOpenItem,
}: BasesRowProps) {
  // Hover-preview for the file.name cell. Bases is its own setting context.
  const nameHoverProps = usePreviewTrigger({
    context: "bases",
    itemId: item.kind === "markdown" ? item.id : null,
    enabled: item.kind === "markdown",
  });
  return (
    <tr className="border-b border-[color:var(--obs-border,rgba(255,255,255,0.06))]">
      {columns.map((col) => {
        const bareKey = col.startsWith("note.") ? col.slice(5) : col;
        if (col === "file.name") {
          return (
            <td key={col} className="px-3 py-1.5 text-[13px]">
              <button
                type="button"
                onClick={(e) => {
                  if (onOpenItem) {
                    onOpenItem(item);
                    return;
                  }
                  // No explicit handler from the parent: route through the
                  // global wikilink dispatcher so the click behaves like
                  // every other `[[Name]]` in the app — Ctrl/Cmd/Shift opens
                  // in a new tab, plain click in the current one.
                  dispatchWikilinkClick(
                    item.name,
                    e.ctrlKey || e.metaKey || e.shiftKey,
                  );
                }}
                onAuxClick={(e) => {
                  // Middle-click → new tab. Only meaningful when we're using
                  // the global dispatcher; if the parent owns `onOpenItem`
                  // it can implement its own modifier semantics.
                  if (e.button === 1 && !onOpenItem) {
                    e.preventDefault();
                    dispatchWikilinkClick(item.name, true);
                  }
                }}
                {...nameHoverProps}
                className="text-[color:var(--obs-accent,#8b5cf6)] hover:underline"
              >
                {item.name}
              </button>
            </td>
          );
        }
        if (col === "file.path") {
          return (
            <td key={col} className="px-3 py-1.5 text-[13px] text-[color:var(--obs-text-muted,#a3a3a3)]">
              {item.path}
            </td>
          );
        }
        const colType = columnTypes?.[bareKey];
        const cellCommit = onCommitProperty
          ? (next: unknown) => onCommitProperty(item.id, bareKey, next)
          : undefined;
        return (
          <td
            key={col}
            className="px-3 py-1.5 align-top text-[13px] text-[color:var(--obs-text,#dcddde)]"
          >
            {colType === "checkbox" ? (
              <CheckboxCell
                value={properties[bareKey]}
                onCommit={cellCommit}
              />
            ) : colType === "number" ? (
              <InlineEditCell
                value={properties[bareKey]}
                kind="number"
                onCommit={cellCommit}
              />
            ) : colType === "date" ? (
              <InlineEditCell
                value={properties[bareKey]}
                kind="date"
                onCommit={cellCommit}
              />
            ) : colType === "datetime" ? (
              <DatetimeEditCell
                value={properties[bareKey]}
                onCommit={cellCommit}
              />
            ) : colType === "text" ? (
              <InlineEditCell
                value={properties[bareKey]}
                kind="text"
                onCommit={cellCommit}
              />
            ) : colType === "list" ? (
              <ListCell
                value={properties[bareKey]}
                onCommit={cellCommit}
              />
            ) : (
              <CellValue value={properties[bareKey]} />
            )}
          </td>
        );
      })}
    </tr>
  );
}
