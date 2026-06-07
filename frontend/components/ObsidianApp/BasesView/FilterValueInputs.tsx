"use client";

// Operator-specific value inputs for the filter row. Each picks its
// suggestion list from a different data source:
//
//   • TagValue        — vault tags from `/api/tags`
//   • FolderValue     — folder paths from `/api/vault/items`
//   • PropertyKeyValue — frontmatter property keys from the propertyOptions
//                        already loaded by BasesView (no extra fetch)
//
// All three share `AutocompleteInput` for consistent UX and styling: dark
// popup, click-outside to close, Enter accepts the top match, Escape
// closes without committing.

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import useSWR from "swr";

import { fetcher } from "@/lib/fetcher";
import { cn } from "@/lib/utils";
import { usePropertyValueSuggestions } from "@/hooks/usePropertyValueSuggestions";
import type { VaultItem } from "@/components/ObsidianApp/types";

import type { PropertyOption } from "./filterTypes";
import { useFloatingPosition } from "./useFloatingPosition";

interface TagSummary {
  name: string;
  count: number;
}

interface ValueProps {
  value: string;
  onChange: (next: string) => void;
}

interface AutocompleteInputProps extends ValueProps {
  suggestions: string[];
  placeholder?: string;
  loading?: boolean;
  /** Optional formatter for the dropdown row text — used by TagValue to
   *  prepend `#` for visual fidelity even though the stored value is the
   *  bare tag name. */
  formatItem?: (s: string) => string;
}

function AutocompleteInput({
  value,
  onChange,
  suggestions,
  placeholder = "Empty",
  loading = false,
  formatItem,
}: AutocompleteInputProps) {
  const [draft, setDraft] = useState(value);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Float the suggestion list with viewport-fixed coords AND portal it to
  // document.body — escapes the FilterPopover's `overflow-y: auto` so the
  // dropdown isn't clipped, and overlays content below without pushing the
  // value cell taller.
  const { listRef, coords } = useFloatingPosition(inputRef, open);

  // Re-sync the draft from the prop only when the field isn't focused, so
  // mid-typing changes from elsewhere don't snap back over the user's
  // input.
  useEffect(() => {
    if (document.activeElement === inputRef.current) return;
    setDraft(value);
  }, [value]);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      const target = e.target as Node;
      const inWrap = wrapRef.current?.contains(target);
      const inList = listRef.current?.contains(target);
      if (!inWrap && !inList) setOpen(false);
    }
    // Capture phase so the FilterPopover root's `onMouseDown={isolate}`
    // (e.stopPropagation()) doesn't prevent this listener from firing
    // on clicks that originate inside the popover (e.g. opening a
    // sibling dropdown should close this one).
    window.addEventListener("mousedown", onDown, true);
    return () => window.removeEventListener("mousedown", onDown, true);
  }, [open, listRef]);

  const filtered = useMemo(() => {
    const q = draft.trim().toLowerCase();
    if (!q) return suggestions.slice(0, 40);
    return suggestions
      .filter((s) => s.toLowerCase().includes(q))
      .slice(0, 40);
  }, [suggestions, draft]);

  function commit(next: string) {
    setDraft(next);
    onChange(next);
    setOpen(false);
  }

  return (
    <div ref={wrapRef} className="relative flex-1 min-w-[80px]">
      <input
        ref={inputRef}
        type="text"
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setOpen(true);
          onChange(e.target.value);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            setOpen(false);
          } else if (e.key === "Enter" && filtered.length > 0) {
            e.preventDefault();
            commit(filtered[0]);
          }
        }}
        placeholder={placeholder}
        className={cn(
          "w-full rounded bg-white/[0.04] px-2 py-1",
          "outline-none placeholder:text-[color:var(--obs-text-faint,#666)]",
          "hover:bg-white/[0.06] focus:bg-white/[0.06]",
        )}
      />
      {open && (filtered.length > 0 || loading) && typeof document !== "undefined"
        ? createPortal(
            <ul
              ref={listRef}
              role="listbox"
              data-bases-dropdown="filter"
              onMouseDown={(e) => e.stopPropagation()}
              style={{
                position: "fixed",
                top: coords?.top,
                left: coords?.left,
                width: coords?.width,
                maxHeight: coords?.maxHeight,
                visibility: coords ? "visible" : "hidden",
                zIndex: 1000,
                overflowY: "auto",
              }}
              className={cn(
                "rounded-md border border-black/40 bg-[#2a2a2a] shadow-lg py-1",
              )}
            >
              {loading && filtered.length === 0 ? (
                <li className="px-3 py-1.5 text-[12px] text-[color:var(--obs-text-faint,#666)]">
                  Loading…
                </li>
              ) : (
                filtered.map((s) => (
                  <li key={s}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => commit(s)}
                      className={cn(
                        "w-full text-left px-3 h-[28px] text-[12.5px] flex items-center cursor-pointer",
                        "text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.06]",
                      )}
                    >
                      <span className="truncate">
                        {formatItem ? formatItem(s) : s}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>,
            document.body,
          )
        : null}
    </div>
  );
}

// ── TagValue ────────────────────────────────────────────────────────────

export function TagValue({ value, onChange }: ValueProps) {
  const { data, isLoading } = useSWR<TagSummary[]>("/api/tags", fetcher, {
    revalidateOnFocus: false,
  });
  const suggestions = useMemo(() => {
    if (!data) return [];
    return data.map((t) => t.name).sort((a, b) => a.localeCompare(b));
  }, [data]);
  return (
    <AutocompleteInput
      value={value}
      onChange={onChange}
      suggestions={suggestions}
      loading={isLoading}
      formatItem={(s) => (s.startsWith("#") ? s : `#${s}`)}
    />
  );
}

// ── FolderValue ─────────────────────────────────────────────────────────

export function FolderValue({ value, onChange }: ValueProps) {
  const { data: items } = useSWR<VaultItem[]>("/api/vault/items", fetcher, {
    revalidateOnFocus: false,
  });
  const suggestions = useMemo(() => {
    if (!items) return [];
    const folders = new Set<string>();
    for (const it of items) {
      if (it.kind === "folder" && it.path) folders.add(it.path);
    }
    return Array.from(folders).sort((a, b) => a.localeCompare(b));
  }, [items]);
  return (
    <AutocompleteInput
      value={value}
      onChange={onChange}
      suggestions={suggestions}
    />
  );
}

// ── PropertyValueAutocomplete ───────────────────────────────────────────
//
// Generic value autocomplete for a frontmatter property — pulls the
// distinct values seen across the vault for the given key via
// `/api/properties/{name}/values`. Used by FilterRowView for any
// frontmatter-property clause whose operator isn't one of the special
// link/tag/folder/property-key cases, so typing a value (e.g. for
// `categories`, `status`, `topics`) gets the same "available options"
// dropdown that real Obsidian shows below the input.

interface PropertyValueAutocompleteProps extends ValueProps {
  /** Bare frontmatter key (no `note.` prefix). */
  property: string;
}

export function PropertyValueAutocomplete({
  value,
  onChange,
  property,
}: PropertyValueAutocompleteProps) {
  const { values, isLoading } = usePropertyValueSuggestions(property);
  const suggestions = useMemo(
    () => values.slice().sort((a, b) => a.localeCompare(b)),
    [values],
  );
  return (
    <AutocompleteInput
      value={value}
      onChange={onChange}
      suggestions={suggestions}
      loading={isLoading}
    />
  );
}

// ── PropertyKeyValue ────────────────────────────────────────────────────

interface PropertyKeyValueProps extends ValueProps {
  options: PropertyOption[];
}

export function PropertyKeyValue({
  value,
  onChange,
  options,
}: PropertyKeyValueProps) {
  // Filter out the file-system virtuals (`file`, `file.*`) — `has property`
  // is for frontmatter keys, not the file primitives.
  const suggestions = useMemo(
    () =>
      options
        .filter((o) => o.key !== "file" && !o.key.startsWith("file."))
        .map((o) => o.key)
        .sort((a, b) => a.localeCompare(b)),
    [options],
  );
  return (
    <AutocompleteInput
      value={value}
      onChange={onChange}
      suggestions={suggestions}
    />
  );
}
