"use client";

// Inline editor for a single property value. Click the value → edit → commit
// on Enter/blur → revert on Esc. Each property type renders a different
// control; click semantics match Obsidian:
//
//   text / number / date / datetime  →  click switches to <input>, blur
//                                       commits, Esc cancels.
//   checkbox                         →  click toggles immediately (no edit
//                                       mode — there's nothing to type).
//   list / tags                      →  each value is a removable chip; an
//                                       inline "+" affordance adds new ones.
//
// All commit/remove side effects are delegated to the parent via callbacks.
// This component never touches the network.

import { CheckSquare, Square, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { usePropertyValueSuggestions } from "@/hooks/usePropertyValueSuggestions";
import { cn } from "@/lib/utils";
import type { Property, PropertyType } from "@/lib/types/properties";

import { usePreviewTrigger } from "../HoverPreview";
import { dispatchWikilinkClick } from "../Wikilink/wikilinkClick";
import { ValueSuggestions, filterSuggestions } from "./ValueSuggestions";

// Opens a wikilink target from a property value. Mode depends on the
// property's type:
//   - `tags`-typed property → "search-on-miss". Tags aren't notes — a miss
//     should pop the search panel, not create a stray file.
//   - everything else (list / categories / author / topics / status / …) →
//     "open-or-create". If the linked note exists, open it; otherwise
//     create it (matches the behavior of body `[[X]]` wikilinks).
// Callers may still pass an explicit override for custom navigation.
function openLink(
  name: string,
  modifiers: { ctrl?: boolean; meta?: boolean; shift?: boolean },
  options: {
    mode?: "open-or-create" | "search-on-miss";
    override?: (name: string) => void;
  } = {},
): void {
  if (options.override) {
    options.override(name);
    return;
  }
  dispatchWikilinkClick(
    name,
    !!modifiers.ctrl || !!modifiers.meta || !!modifiers.shift,
    options.mode ?? "open-or-create",
  );
}

// `[[Some Note]]` (with optional `|Alias`) is how Obsidian stores cross-note
// references inside YAML — detected to render as link buttons in read mode.
const WIKILINK_RE = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/;

function parseWikilink(value: unknown): { name: string; alias: string | null } | null {
  if (typeof value !== "string") return null;
  const m = value.match(WIKILINK_RE);
  if (!m) return null;
  return { name: m[1].trim(), alias: m[2]?.trim() ?? null };
}

function formatDateDisplay(value: unknown, withTime: boolean): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  const time = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (value instanceof Date) {
    return withTime ? `${day(value)} ${time(value)}` : day(value);
  }
  if (typeof value !== "string") return String(value ?? "");
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return withTime ? `${day(d)} ${time(d)}` : day(d);
}

// ── HTML input value adapters ───────────────────────────────────────────

// `<input type="date">` wants YYYY-MM-DD.
function toDateInputValue(value: unknown): string {
  if (typeof value === "string") {
    // Already ISO date — pass through unchanged so quoted strings survive.
    if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) {
      const pad = (n: number) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }
  }
  if (value instanceof Date) {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return "";
}

// `<input type="datetime-local">` wants YYYY-MM-DDTHH:MM.
function toDatetimeInputValue(value: unknown): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) {
    return value.slice(0, 16);
  }
  const d = value instanceof Date ? value : typeof value === "string" ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

// ── Props ───────────────────────────────────────────────────────────────

export interface EditableValueProps {
  property: Property;
  /** Persist a brand-new value for this property. Resolves on success. */
  onCommit: (next: unknown) => Promise<void> | void;
  /** Wikilink target click — read-only navigation. */
  onOpenLink?: (name: string) => void;
  /** Mount directly into the edit affordance instead of the read-only
   *  display. PropertiesPane sets this on the row that was just added
   *  via `+ Add property` so the caret lands in the value field for fast
   *  typing of the value — no extra click needed. Honoured only on
   *  mount: subsequent `autoFocus` changes don't re-enter edit mode. */
  autoFocus?: boolean;
}

// ── Single-line scalar inline editor (text / number / date / datetime) ──

interface ScalarFieldProps {
  type: Extract<PropertyType, "text" | "number" | "date" | "datetime">;
  value: unknown;
  /** Bare property key — drives the per-property suggestions hook. */
  propertyKey: string;
  onCommit: (next: unknown) => Promise<void> | void;
  onOpenLink?: (name: string) => void;
  autoFocus?: boolean;
}

function ScalarField({
  type,
  value,
  propertyKey,
  onCommit,
  onOpenLink,
  autoFocus,
}: ScalarFieldProps) {
  // Auto-enter edit mode on mount when the row was just added — only the
  // initial useState value matters here; later autoFocus changes are
  // intentionally ignored so toggling the prop can't bounce an in-flight
  // edit back to read-only state.
  const [editing, setEditing] = useState(autoFocus ?? false);
  const [draft, setDraft] = useState<string>("");
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);

  // Suggestions are only fetched while the user is actively editing a `text`
  // field — number/date inputs use native pickers and don't benefit from a
  // value list. Hook accepts `null` to disable the fetch.
  const suggestionsEnabled = editing && type === "text";
  const { values: suggestionValues } = usePropertyValueSuggestions(
    suggestionsEnabled ? propertyKey : null,
  );
  const visibleSuggestions = suggestionsEnabled
    ? filterSuggestions(suggestionValues, draft)
    : [];

  useEffect(() => {
    if (editing) {
      // Pre-populate from current value, then select all so the user can
      // either replace it whole or arrow into it.
      const initial =
        type === "date"
          ? toDateInputValue(value)
          : type === "datetime"
            ? toDatetimeInputValue(value)
            : value == null
              ? ""
              : String(value);
      setDraft(initial);
      // Defer focus until the controlled input has rendered with `draft`.
      queueMicrotask(() => {
        inputRef.current?.focus();
        if (type === "text" || type === "number") inputRef.current?.select();
      });
    }
  }, [editing, type, value]);

  async function commit(override?: string) {
    if (!editing) return;
    setEditing(false);
    setActiveSuggestion(-1);
    const raw = override ?? draft;
    const next = coerceScalar(type, raw);
    // Skip the API call when the value didn't actually change. This keeps the
    // audit log clean and avoids a needless cache invalidation flicker.
    if (sameScalar(type, value, next)) return;
    await onCommit(next);
  }

  function cancel() {
    setEditing(false);
    setActiveSuggestion(-1);
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (visibleSuggestions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveSuggestion((i) =>
          i + 1 >= visibleSuggestions.length ? 0 : i + 1,
        );
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveSuggestion((i) =>
          i <= 0 ? visibleSuggestions.length - 1 : i - 1,
        );
        return;
      }
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (activeSuggestion >= 0 && visibleSuggestions[activeSuggestion]) {
        void commit(visibleSuggestions[activeSuggestion]);
      } else {
        void commit();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancel();
    }
  }

  if (!editing) {
    return <ScalarDisplay type={type} value={value} onOpenLink={onOpenLink} onActivate={() => setEditing(true)} />;
  }

  return (
    <div className="relative w-full">
      <input
        ref={inputRef}
        type={
          type === "number"
            ? "number"
            : type === "date"
              ? "date"
              : type === "datetime"
                ? "datetime-local"
                : "text"
        }
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setActiveSuggestion(-1);
        }}
        onBlur={() => void commit()}
        onKeyDown={onKey}
        className={cn(
          "w-full bg-transparent border-b border-[color:var(--obs-accent,#8b5cf6)]/40",
          "outline-none text-[13px] text-[color:var(--obs-text,#dcddde)] py-0.5",
        )}
      />
      {suggestionsEnabled ? (
        <ValueSuggestions
          values={suggestionValues}
          query={draft}
          activeIndex={activeSuggestion}
          onHover={setActiveSuggestion}
          onSelect={(v) => void commit(v)}
          anchorRef={inputRef}
        />
      ) : null}
    </div>
  );
}

function coerceScalar(type: ScalarFieldProps["type"], raw: string): unknown {
  if (type === "number") {
    if (raw.trim() === "") return "";
    const n = Number(raw);
    return Number.isFinite(n) ? n : raw;
  }
  // text / date / datetime — pass through as a plain string. ruamel.yaml on
  // the backend will keep date values as quoted strings; the frontend's
  // `inferPropertyType` still tags them as `date` / `datetime` on the next
  // read, so the user sees the same row type.
  return raw;
}

function sameScalar(type: ScalarFieldProps["type"], a: unknown, b: unknown): boolean {
  if (type === "number") return Number(a) === Number(b);
  // Compare string representations so `"5"` vs `5` doesn't cause a write.
  return String(a ?? "") === String(b ?? "");
}

// HTTP(S) URL — render as an external link that opens in a new browser tab.
// We require the protocol prefix so things like "stephango.com" (a plain
// string the user might be authoring) don't accidentally become links.
const URL_RE = /^https?:\/\/\S+$/i;

function isUrl(value: unknown): value is string {
  return typeof value === "string" && URL_RE.test(value.trim());
}

function ScalarDisplay({
  type,
  value,
  onOpenLink,
  onActivate,
}: {
  type: ScalarFieldProps["type"];
  value: unknown;
  onOpenLink?: (name: string) => void;
  onActivate: () => void;
}) {
  // Wikilink target inside a text value: still clickable, but stop the parent
  // click from putting the row in edit mode.
  const link = type === "text" ? parseWikilink(value) : null;
  // Hover-preview trigger for the wikilink branch. Computed unconditionally
  // because hooks must be called in the same order on every render; the
  // `enabled` flag short-circuits when this isn't a wikilink.
  const wikilinkPreviewProps = usePreviewTrigger({
    context: "properties_view",
    targetName: link?.name ?? null,
    enabled: !!link,
  });
  if (link) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          openLink(
            link.name,
            { ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey },
            { override: onOpenLink },
          );
        }}
        onAuxClick={(e) => {
          if (e.button === 1) {
            e.preventDefault();
            e.stopPropagation();
            openLink(link.name, { ctrl: true }, { override: onOpenLink });
          }
        }}
        {...wikilinkPreviewProps}
        onDoubleClick={onActivate}
        className="text-[color:var(--obs-accent,#8b5cf6)] hover:underline"
      >
        {link.alias ?? link.name}
      </button>
    );
  }

  // http(s) URL value → real external link. Single click opens in a new
  // browser tab (these are external resources, not vault notes — they
  // shouldn't replace the current app view). Double-click still puts the
  // row into edit mode so the user can change the URL.
  if (type === "text" && isUrl(value)) {
    const url = String(value).trim();
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => {
          // Editing wins over navigation on double-click — match the
          // wikilink-edit affordance above.
          e.preventDefault();
          e.stopPropagation();
          onActivate();
        }}
        className="break-all text-[color:var(--obs-accent,#8b5cf6)] underline decoration-[color:var(--obs-accent,#8b5cf6)]/40 hover:decoration-[color:var(--obs-accent,#8b5cf6)]"
      >
        {url}
      </a>
    );
  }

  const display =
    type === "date"
      ? formatDateDisplay(value, false)
      : type === "datetime"
        ? formatDateDisplay(value, true)
        : value == null
          ? ""
          : String(value);

  return (
    <button
      type="button"
      onClick={onActivate}
      className={cn(
        "w-full text-left py-0.5 rounded hover:bg-white/[0.04]",
        display === "" && "text-[color:var(--obs-text-faint,#666)] italic",
      )}
    >
      {display || "Empty"}
    </button>
  );
}

// ── Checkbox ────────────────────────────────────────────────────────────

function CheckboxField({
  value,
  onCommit,
}: {
  value: unknown;
  onCommit: (next: unknown) => Promise<void> | void;
}) {
  const checked = Boolean(value);
  const Icon = checked ? CheckSquare : Square;
  return (
    <button
      type="button"
      onClick={() => void onCommit(!checked)}
      className="rounded hover:bg-white/[0.04] p-0.5 -ml-0.5"
      aria-pressed={checked}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

// ── List / Tags chip editor ─────────────────────────────────────────────

// Single chip inside the editable list/tags field. Extracted as its own
// component so it can host `usePreviewTrigger` (hooks can't be called
// inside the `.map` callback in ListField).
function ListFieldChipRow({
  item,
  isTags,
  onOpenLink,
  onRemove,
}: {
  item: unknown;
  isTags: boolean;
  onOpenLink?: (name: string) => void;
  onRemove: () => void;
}) {
  const wikilink = parseWikilink(item);
  const target = wikilink ? wikilink.name : String(item);
  const label = wikilink ? (wikilink.alias ?? wikilink.name) : String(item);
  const previewProps = usePreviewTrigger({
    context: "properties_view",
    targetName: target,
    // Tags route to a search, not a note — skip the popover for them.
    enabled: !isTags,
  });
  return (
    <span className="inline-flex items-center">
      <button
        type="button"
        onClick={(e) =>
          openLink(
            target,
            { ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey },
            {
              // Always open-or-create on chip click — both list and tags
              // properties resolve their value as a note name. Tags used
              // to route to "search-on-miss" (open the search panel when
              // no matching note exists), but the user wants chip clicks
              // to navigate to the file instead of switching to search.
              mode: "open-or-create",
              override: onOpenLink,
            },
          )
        }
        onAuxClick={(e) => {
          if (e.button === 1) {
            e.preventDefault();
            openLink(
              target,
              { ctrl: true },
              {
                // Always open-or-create on chip click — both list and tags
              // properties resolve their value as a note name. Tags used
              // to route to "search-on-miss" (open the search panel when
              // no matching note exists), but the user wants chip clicks
              // to navigate to the file instead of switching to search.
              mode: "open-or-create",
                override: onOpenLink,
              },
            );
          }
        }}
        {...previewProps}
        className={cn(
          "mr-0.5 rounded transition-colors",
          wikilink
            ? "text-[color:var(--obs-accent,#8b5cf6)] hover:underline"
            : "inline-flex items-center",
        )}
        aria-label={`Open ${target}`}
      >
        {wikilink ? (
          label
        ) : (
          <Badge variant={isTags ? "tag" : "neutral"}>{label}</Badge>
        )}
      </button>
      <button
        type="button"
        onClick={onRemove}
        className="ml-0.5 text-[color:var(--obs-text-faint,#888)] hover:text-[color:var(--obs-text,#dcddde)]"
        aria-label={`Remove ${label}`}
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}

interface ListFieldProps {
  property: Property;
  onCommit: (next: unknown) => Promise<void> | void;
  onOpenLink?: (name: string) => void;
  autoFocus?: boolean;
}

function ListField({
  property,
  onCommit,
  onOpenLink,
  autoFocus,
}: ListFieldProps) {
  const isTags = property.type === "tags";
  // Tags can legally be stored as a single string in YAML — render it as a
  // one-item list so the rest of the editor flow is uniform.
  const items: unknown[] = Array.isArray(property.value)
    ? property.value
    : property.value == null
      ? []
      : [property.value];

  // Auto-open the inline add-input on mount when the row was just added
  // (same one-shot semantics as ScalarField's `autoFocus`). Empty string
  // means "input is open with no draft yet"; `null` means "show the chips
  // / placeholder only".
  const [addingDraft, setAddingDraft] = useState<string | null>(
    autoFocus ? "" : null,
  );
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const addInputRef = useRef<HTMLInputElement>(null);

  // Vault-wide existing values for this property → autocomplete dropdown.
  // Hook is hot only while the inline add-input is open so we don't fan
  // out fetches for every read-only chip row.
  const suggestionsEnabled = addingDraft !== null;
  const { values: suggestionValues } = usePropertyValueSuggestions(
    suggestionsEnabled ? property.key : null,
  );
  const excludedFromSuggestions = items.map((it) => String(it));
  const visibleSuggestions = suggestionsEnabled
    ? filterSuggestions(suggestionValues, addingDraft ?? "", excludedFromSuggestions)
    : [];

  useEffect(() => {
    if (addingDraft !== null) {
      queueMicrotask(() => addInputRef.current?.focus());
    }
  }, [addingDraft]);

  async function removeAt(idx: number) {
    const next = items.filter((_, i) => i !== idx);
    // Tags property: if the user removes the last value, send an empty
    // array so the property still exists (matches Obsidian's behavior of
    // leaving the row in the pane).
    await onCommit(next);
  }

  // `keepInputOpen` lets the Enter handler chain multiple additions
  // without re-clicking the row. Blur still closes (set to false there)
  // so an unfocused field doesn't keep a stranded empty input on screen.
  async function addValue(raw: string, keepInputOpen = false) {
    setActiveSuggestion(-1);
    const trimmed = raw.trim();
    if (!trimmed) {
      setAddingDraft(keepInputOpen ? "" : null);
      return;
    }
    // Don't append duplicates — applies to both list and tags fields since
    // the suggestion dropdown is meant to encourage reuse, not duplication.
    if (items.some((it) => String(it) === trimmed)) {
      setAddingDraft(keepInputOpen ? "" : null);
      return;
    }
    setAddingDraft(keepInputOpen ? "" : null);
    await onCommit([...items, trimmed]);
  }

  async function addFromDraft(keepInputOpen = false) {
    if (addingDraft === null) return;
    await addValue(addingDraft, keepInputOpen);
  }

  function onAddKey(e: KeyboardEvent<HTMLInputElement>) {
    if (visibleSuggestions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveSuggestion((i) =>
          i + 1 >= visibleSuggestions.length ? 0 : i + 1,
        );
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveSuggestion((i) =>
          i <= 0 ? visibleSuggestions.length - 1 : i - 1,
        );
        return;
      }
    }
    if (e.key === "Enter") {
      e.preventDefault();
      // Keep the input mounted after Enter so the user can immediately
      // type the next entry — Obsidian's behavior for list / tags fields.
      // Escape / blur close the input as before.
      if (activeSuggestion >= 0 && visibleSuggestions[activeSuggestion]) {
        void addValue(visibleSuggestions[activeSuggestion], true);
      } else {
        void addFromDraft(true);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setAddingDraft(null);
      setActiveSuggestion(-1);
    }
  }

  return (
    // Click anywhere in the row (outside a chip / input) to start adding
    // a new value — keeps the cell looking clean (no `+` button) and gives
    // a click target that grows to fill the row. Matches Obsidian's
    // properties-cell affordance.
    <div
      className="flex flex-wrap items-center gap-1 min-h-[24px] cursor-text"
      onClick={(e) => {
        if (e.target === e.currentTarget && addingDraft === null) {
          setAddingDraft("");
        }
      }}
    >
      {items.map((item, i) => (
        <ListFieldChipRow
          key={`${String(item)}-${i}`}
          item={item}
          isTags={isTags}
          onOpenLink={onOpenLink}
          onRemove={() => void removeAt(i)}
        />
      ))}

      {addingDraft !== null ? (
        // Stable `key` keeps React from unmounting/remounting the input
        // when a new chip pushes its position in the parent — without
        // this, rapid Enter-Enter-Enter sometimes lost focus between
        // entries because the input's DOM node was being recreated.
        <span key="list-add-input" className="relative inline-flex">
          <input
            ref={addInputRef}
            type="text"
            value={addingDraft}
            onChange={(e) => {
              setAddingDraft(e.target.value);
              setActiveSuggestion(-1);
            }}
            onBlur={() => void addFromDraft()}
            onKeyDown={onAddKey}
            placeholder={isTags ? "tag" : "value"}
            className={cn(
              "bg-transparent border-b border-[color:var(--obs-accent,#8b5cf6)]/40",
              "outline-none text-[12px] text-[color:var(--obs-text,#dcddde)] w-24 py-0.5",
            )}
          />
          <ValueSuggestions
            values={suggestionValues}
            query={addingDraft}
            exclude={excludedFromSuggestions}
            activeIndex={activeSuggestion}
            onHover={setActiveSuggestion}
            onSelect={(v) => void addValue(v)}
            anchorRef={addInputRef}
          />
        </span>
      ) : items.length === 0 ? (
        // Empty placeholder. Acts as the click-to-edit affordance when
        // the field has no values yet — same visual as the scalar Empty
        // state. The wrapper-level click handler also catches clicks on
        // the surrounding empty space, but having an explicit text label
        // makes it discoverable.
        <button
          type="button"
          onClick={() => setAddingDraft("")}
          className="text-[12px] italic text-[color:var(--obs-text-faint,#666)] hover:text-[color:var(--obs-text,#dcddde)]"
        >
          Empty
        </button>
      ) : null}
    </div>
  );
}

// ── Public component ────────────────────────────────────────────────────

export function EditableValue({
  property,
  onCommit,
  onOpenLink,
  autoFocus,
}: EditableValueProps) {
  const { type, value } = property;

  if (type === "checkbox") {
    return <CheckboxField value={value} onCommit={onCommit} />;
  }

  if (type === "list" || type === "tags") {
    return (
      <ListField
        property={property}
        onCommit={onCommit}
        onOpenLink={onOpenLink}
        autoFocus={autoFocus}
      />
    );
  }

  // text / number / date / datetime
  return (
    <ScalarField
      type={type}
      value={value}
      propertyKey={property.key}
      onCommit={onCommit}
      onOpenLink={onOpenLink}
      autoFocus={autoFocus}
    />
  );
}
