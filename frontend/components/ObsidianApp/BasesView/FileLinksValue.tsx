"use client";

// Value field for the `links to` filter operator. Shows a text input that
// doubles as a vault-file autocomplete: typing filters the dropdown list to
// matching names, clicking a row commits that file as the row's value.
//
// The popover carries each row's value as `[[Target]]` (wikilink form) so
// the existing wikilink-chip rendering path can preview committed values
// without a separate code branch — see `WIKILINK_VALUE_RE` in FilterPopover.
// While the user is editing, `draft` is the bare typed string (no brackets);
// on commit we wrap it with `[[…]]`.

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import useSWR from "swr";

import { fetcher } from "@/lib/fetcher";
import { cn } from "@/lib/utils";
import type { VaultItem } from "@/components/ObsidianApp/types";

import { useFloatingPosition } from "./useFloatingPosition";

interface Props {
  /** Current value as stored in the FilterRow — either empty, a wikilink
   *  `[[Target]]`, or the bare typed text the user hasn't committed yet. */
  value: string;
  /** Fired with the value to store on the row. The caller decides whether
   *  to keep this as a wikilink-chip-rendered row or fall back to plain
   *  text — we just emit what the user typed/picked. */
  onChange: (next: string) => void;
}

const WIKILINK_RE = /^\[\[(.+)\]\]$/;

export function FileLinksValue({ value, onChange }: Props) {
  // Local draft so typing doesn't constantly fire onChange and force the
  // popover to rebuild the predicate on each keystroke. We sync `draft` to
  // the prop when the row's value changes externally (Reset / programmatic
  // edit). The committed format is `[[Target]]` — strip those brackets on
  // mount so the user sees the bare name to edit.
  const initial = useMemo(() => {
    const m = value.match(WIKILINK_RE);
    return m ? m[1] : value;
  }, [value]);
  const [draft, setDraft] = useState(initial);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Float the suggestion list with viewport-fixed coords AND render it via
  // a portal at document.body. Two things together fix both prior bugs:
  //   • position:fixed + viewport coords escape the FilterPopover's
  //     `overflow-y: auto` so the dropdown isn't clipped.
  //   • createPortal lifts the <ul> out of every ancestor stacking context
  //     so the z-index actually wins over the popover chrome and the
  //     dropdown overlays content beneath instead of pushing the value
  //     cell taller.
  const { listRef, coords } = useFloatingPosition(inputRef, open);

  // External value change → re-seed the draft. Only re-seed when not
  // actively focused so mid-typing changes don't snap back.
  useEffect(() => {
    if (document.activeElement === inputRef.current) return;
    setDraft(initial);
  }, [initial]);

  // Load the vault list once — same SWR key the file tree uses so the
  // cache is shared. Skip the fetch when the field isn't open (no need
  // to suspend the popover on first paint).
  const { data: items } = useSWR<VaultItem[]>(
    open ? "/api/vault/items" : null,
    fetcher,
    { revalidateOnFocus: false },
  );

  // Click-outside closes the dropdown but does NOT clear the draft — the
  // user may have typed a custom (non-vault) name they want to keep.
  // Because the suggestion list is portaled to document.body, we also
  // accept clicks inside `listRef` as "inside" — otherwise selecting a
  // suggestion would register as an outside click and close before the
  // option's onClick fires.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inWrap = wrapRef.current?.contains(target);
      const inList = listRef.current?.contains(target);
      if (!inWrap && !inList) setOpen(false);
    };
    // Capture phase so the FilterPopover root's `onMouseDown={isolate}`
    // doesn't prevent this listener from firing on clicks that
    // originate inside the popover.
    window.addEventListener("mousedown", onDown, true);
    return () => window.removeEventListener("mousedown", onDown, true);
  }, [open, listRef]);

  // Display the full vault-relative path (sans `.md` extension) — matches
  // Obsidian, which shows `Clippings/68 Bits of Unsolicited Advice` so the
  // user can distinguish files with the same name in different folders.
  const displayPath = (it: VaultItem): string => {
    const p = it.path || it.name;
    return p.replace(/\.md$/i, "");
  };

  const suggestions = useMemo<VaultItem[]>(() => {
    if (!items) return [];
    const q = draft.trim().toLowerCase();
    // Match real Obsidian: only notes (and canvases) are surfaced as
    // wikilink targets in the "links to" suggester.
    //
    //   • `.md`     → genuine link target → include.
    //   • `.canvas` → can also be wikilink'd → include.
    //   • `.base`   → query/config files, NOT link targets. Obsidian's
    //                 own [[…]] autocomplete excludes them too because
    //                 `[[Books.base]]` would render the bases table
    //                 inside a note, not link to it. Excluded here.
    //   • folders   → not link targets → already excluded.
    const filelike = items.filter(
      (it) => it.kind === "markdown" || it.kind === "canvas",
    );
    // Match against both the bare name and the full path so users can
    // filter by folder ("Clippings/") as well as filename. Sort by path
    // so the dropdown reads as an alphabetised vault listing.
    const matched = !q
      ? filelike
      : filelike.filter(
          (it) =>
            it.name.toLowerCase().includes(q) ||
            (it.path || "").toLowerCase().includes(q),
        );
    return matched
      .slice()
      .sort((a, b) => displayPath(a).localeCompare(displayPath(b)))
      .slice(0, 40);
  }, [items, draft]);

  const commit = (name: string) => {
    setDraft(name);
    // Store the committed value as a wikilink so the popover's existing
    // chip-rendering path picks it up on next render. Empty input clears
    // the row's value entirely (an empty filter is a no-op upstream).
    onChange(name ? `[[${name}]]` : "");
    setOpen(false);
  };

  return (
    <div className="relative flex-1 min-w-[80px]" ref={wrapRef}>
      <input
        ref={inputRef}
        type="text"
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setOpen(true);
          // Live: keep the row's value in sync so the popover commits even
          // for custom names that don't match any vault file. Wrap empties
          // as "" so the predicate emits as no-op.
          const trimmed = e.target.value.trim();
          onChange(trimmed ? `[[${trimmed}]]` : "");
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            setOpen(false);
          } else if (e.key === "Enter" && suggestions.length > 0) {
            // Pressing Enter while the dropdown is open accepts the top
            // suggestion — matches the QuickSwitcher / autocomplete UX.
            e.preventDefault();
            commit(displayPath(suggestions[0]));
          }
        }}
        placeholder="Empty"
        className={cn(
          "w-full rounded bg-white/[0.04] px-2 py-1",
          "outline-none placeholder:text-[color:var(--obs-text-faint,#666)]",
          "hover:bg-white/[0.06] focus:bg-white/[0.06]",
        )}
      />
      {open && suggestions.length > 0 && typeof document !== "undefined"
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
              {suggestions.map((it) => (
                <li key={it.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => commit(displayPath(it))}
                    className={cn(
                      "w-full text-left px-3 h-[28px] text-[12.5px] flex items-center",
                      "text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.06] cursor-pointer",
                    )}
                  >
                    <span className="truncate">{displayPath(it)}</span>
                    {it.kind !== "markdown" ? (
                      <span className="ml-auto text-[10.5px] uppercase tracking-wider text-[color:var(--obs-text-faint,#888)]">
                        {it.kind}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>,
            document.body,
          )
        : null}
    </div>
  );
}
