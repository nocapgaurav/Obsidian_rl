"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pin, X } from "lucide-react";

import { useCommandPaletteSettings } from "@/hooks/useCommandPaletteSettings";

export type PaletteCommand = {
  id: string;
  label: string;
  shortcut?: string;
  onSelect?: () => void;
  /** When true, selecting this entry does NOT close the palette. Used by
   *  "Command palette: Open command palette" — invoking it while the palette
   *  is already open should be a no-op rather than dismissing it. */
  keepOpen?: boolean;
  /** Render the row greyed out + not-allowed cursor. Click / Enter on the
   *  row become silent no-ops — useful for commands that are visible but
   *  not yet supported (e.g. "Export to PDF" without a backend renderer).
   */
  disabled?: boolean;
};

type Props = {
  open: boolean;
  commands: PaletteCommand[];
  onClose: () => void;
};

// Cap on remembered recents — keeps localStorage tiny and matches the rough
// "recent" window in Obsidian where only the last several stick around.
const RECENT_LIMIT = 8;
const RECENT_KEY = "obs:palette-recent";

function readRecents(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s) => typeof s === "string") : [];
  } catch {
    return [];
  }
}

function writeRecents(ids: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(ids));
  } catch {
    /* quota / private mode — silently ignore */
  }
}

export function CommandPaletteModal({ open, commands, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  // Recents are persisted across sessions. Reloading from storage every time
  // the palette opens keeps multiple tabs in sync; on `recordRecent` we both
  // bump local state and flush back to storage.
  const [recents, setRecents] = useState<string[]>([]);
  useEffect(() => {
    if (open) setRecents(readRecents());
  }, [open]);
  const recordRecent = useCallback((id: string) => {
    setRecents((prev) => {
      const next = [id, ...prev.filter((x) => x !== id)].slice(0, RECENT_LIMIT);
      writeRecents(next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      setHighlight(0);
    }
  }, [open]);

  // Pinned commands are persisted server-side via Settings → Command
  // palette (re-ordered there with the drag handle). Reading the same
  // SWR cache key here is free (deduped) — both call sites share the
  // single live snapshot of the pinned list.
  const { data: paletteSettings } = useCommandPaletteSettings();
  const pinnedIds = useMemo(
    () => paletteSettings?.pinned_command_ids ?? [],
    [paletteSettings?.pinned_command_ids],
  );
  // O(1) membership lookup for the per-row pin-icon render. Recomputed
  // whenever the pinned list changes (cheap since the list is small).
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Final order: PINNED (in user-chosen order from settings) →
    // RECENTS (recency, excluding any already pinned) → REST
    // (alphabetical, excluding pinned + recent). Matches the Obsidian
    // convention where pinned items always sit on top of the palette
    // and recents stack underneath. Search filters this combined
    // ordered list at the end, preserving pin/recent priority within
    // the matches.
    const alphabetical = [...commands].sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { sensitivity: "base" }),
    );
    const byId = new Map(alphabetical.map((c) => [c.id, c]));
    const pinnedHits: PaletteCommand[] = [];
    for (const id of pinnedIds) {
      const hit = byId.get(id);
      if (hit) {
        pinnedHits.push(hit);
        byId.delete(id);
      }
    }
    const recentHits: PaletteCommand[] = [];
    for (const id of recents) {
      const hit = byId.get(id);
      if (hit) {
        recentHits.push(hit);
        byId.delete(id);
      }
    }
    const rest = alphabetical.filter((c) => byId.has(c.id));
    const ordered = [...pinnedHits, ...recentHits, ...rest];
    if (!q) return ordered;
    return ordered.filter((c) => c.label.toLowerCase().includes(q));
  }, [commands, query, recents, pinnedIds]);

  useEffect(() => {
    setHighlight(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${highlight}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [highlight, open]);

  // Declared above the `!open` guard so the hook call order stays stable
  // across renders — React errors out if hook count differs between renders.
  const runCommand = useCallback(
    (hit: PaletteCommand) => {
      hit.onSelect?.();
      recordRecent(hit.id);
      if (hit.keepOpen) {
        // Treat keepOpen entries as a "re-open" of the palette: clear the
        // query and highlight so the freshly-recorded recent (this command)
        // shows up at the top of the list. Matches Obsidian's behavior when
        // the user picks "Command palette: Open command palette" — instead
        // of dismissing, the palette resets with the picked command surfaced.
        setQuery("");
        setHighlight(0);
        return;
      }
      onClose();
    },
    [onClose, recordRecent],
  );

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, Math.max(filtered.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = filtered[highlight];
      // Disabled rows are visible but inert — Enter is a no-op so the
      // palette stays open and the user can pick another command without
      // re-typing the query. `runCommand` handles `keepOpen` internally,
      // so this path also covers entries that re-open the palette
      // instead of closing.
      if (hit && !hit.disabled) runCommand(hit);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="absolute left-1/2 -translate-x-1/2 top-12 w-[720px] max-w-[92vw] bg-obs-bgAlt rounded-lg border border-white/10 shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center px-4 py-3 border-b border-white/[0.06] gap-2">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Select a command to add..."
            className="flex-1 bg-transparent outline-none text-[14px] text-obs-textNormal placeholder:text-obs-textFaint"
          />
          {/* X button is a TWO-STAGE clear: first press wipes the current
              query (if any) and keeps focus in the input; if the query is
              already empty, the press closes the palette. Matches the
              Cmd+Backspace muscle memory most palettes have — typing
              something then hitting × should let the user keep searching
              with a clean slate instead of dismissing the modal outright. */}
          <button
            onClick={() => {
              if (query.length > 0) {
                setQuery("");
                return;
              }
              onClose();
            }}
            aria-label={query.length > 0 ? "Clear search" : "Close"}
            className="w-5 h-5 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.067]"
          >
            <X className="w-3.5 h-3.5" strokeWidth={2} />
          </button>
        </div>
        <div ref={listRef} className="max-h-[480px] overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-4 py-2 text-[13px] text-obs-textFaint italic">
              No matching commands.
            </div>
          ) : (
            filtered.map((c, idx) => (
              <button
                key={c.id}
                data-idx={idx}
                disabled={c.disabled}
                aria-disabled={c.disabled ? "true" : undefined}
                onMouseEnter={() => setHighlight(idx)}
                onClick={() => {
                  if (c.disabled) return;
                  runCommand(c);
                }}
                className={`w-full flex items-center justify-between gap-2 px-4 py-1.5 text-left text-[13px] ${
                  c.disabled
                    ? "text-obs-textFaint opacity-50 cursor-not-allowed"
                    : idx === highlight
                    ? "bg-white/[0.067] text-obs-textNormal"
                    : "text-obs-textMuted"
                }`}
              >
                <span className="truncate">{c.label}</span>
                <span className="flex items-center gap-2 shrink-0">
                  {c.shortcut ? (
                    <span className="text-[11px] text-obs-textFaint bg-white/[0.06] rounded px-1.5 py-0.5">
                      {c.shortcut}
                    </span>
                  ) : null}
                  {/* Pin icon shown on rows whose id is in the user's
                      pinned list (from Settings → Command palette). The
                      icon is the same lucide `Pin` glyph the reference
                      UI uses — a small thumbtack on the right edge of
                      pinned rows, no interaction (un-pinning lives in
                      Settings, not in the palette itself). */}
                  {pinnedSet.has(c.id) ? (
                    <Pin
                      className="w-3.5 h-3.5 text-obs-textFaint shrink-0"
                      strokeWidth={1.75}
                      aria-label="Pinned"
                    />
                  ) : null}
                </span>
              </button>
            ))
          )}
        </div>
        <div className="border-t border-white/[0.06] px-4 py-2 text-[11px] text-obs-textFaint flex gap-4 flex-wrap justify-center">
          <span>
            <Kbd>↑↓</Kbd> to navigate
          </span>
          <span>
            <Kbd>↵</Kbd> to use
          </span>
          <span>
            <Kbd>esc</Kbd> to dismiss
          </span>
        </div>
      </div>
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-obs-textNormal bg-white/[0.06] rounded px-1 py-0.5 mr-0.5">
      {children}
    </span>
  );
}
