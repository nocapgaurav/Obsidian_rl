"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Menu, Search, X } from "lucide-react";

import { mutationFetcher } from "@/lib/fetcher";
import {
  COMMAND_PALETTE_SETTINGS_ENDPOINT,
  useCommandPaletteSettings,
  type CommandPaletteSettings,
  type CommandPaletteSettingsUpdate,
} from "@/hooks/useCommandPaletteSettings";

import { SectionHeader } from "./Controls";

interface Command {
  id: string;
  name: string;
}

// Source-of-truth note: every `id` here MUST match the corresponding
// entry in the modal's `commands` array (built in ObsidianApp.tsx).
// Pinning works by storing these ids server-side and the modal looking
// each one up in its commands list — if the ids drift, pinned items
// silently disappear from the palette (which was the original bug
// here, where this list used `editor:*` ids that never existed in the
// modal). When new commands land in the modal, mirror them here.
const AVAILABLE_COMMANDS: readonly Command[] = [
  // Bases / Bookmarks / Canvas
  { id: "bases-create", name: "Bases: Create new base" },
  { id: "bookmark-all", name: "Bookmarks: Bookmark all tabs..." },
  { id: "bookmark-search", name: "Bookmarks: Bookmark current search..." },
  { id: "bookmark", name: "Bookmarks: Bookmark..." },
  { id: "show-bookmarks", name: "Bookmarks: Show bookmarks" },
  { id: "canvas-create", name: "Canvas: Create new canvas" },

  // Change / Close
  { id: "change-theme", name: "Change theme..." },
  { id: "change-vault", name: "Change vault..." },
  { id: "close-all", name: "Close all tabs" },
  { id: "close-others", name: "Close all other tabs" },
  { id: "close-tab", name: "Close current tab" },
  { id: "close-window", name: "Close window" },

  // Command palette / Copy
  { id: "cmd", name: "Command palette: Open command palette" },
  { id: "copy-path-root", name: "Copy current file path from system root" },
  { id: "copy-path-vault", name: "Copy current file path from vault folder" },
  { id: "copy-url", name: "Copy Obsidian URL for current file" },

  // Create
  { id: "new-note", name: "Create new note" },
  { id: "new-note-current", name: "Create new note in current tab" },
  { id: "new-note-right", name: "Create note to the right" },

  // Daily notes
  { id: "daily-today", name: "Daily notes: Open today's daily note" },

  // File ops
  { id: "delete-file", name: "Delete current file" },
  { id: "save", name: "Save current file" },
  { id: "search-file", name: "Search current file" },
  { id: "move-file", name: "Move current file to another folder" },
  { id: "merge-file", name: "Note composer: Merge current file with another file..." },
  { id: "rename", name: "Rename file" },

  // Files / Navigation
  { id: "files-reveal", name: "Files: Reveal current file in navigation" },
  { id: "show-files", name: "Files: Show file explorer" },
  { id: "navigate-back", name: "Navigate back" },
  { id: "navigate-forward", name: "Navigate forward" },
  { id: "stack", name: "Stack tabs" },
  { id: "tab-next", name: "Go to next tab" },
  { id: "tab-prev", name: "Go to previous tab" },
  { id: "tab-last", name: "Go to last tab" },

  // Graph
  { id: "graph", name: "Graph view: Open graph view" },

  // Open
  { id: "open-help", name: "Open help" },
  { id: "settings", name: "Open settings" },
  { id: "open-vault", name: "Open vault..." },

  // Outline / Outgoing / Properties / Tags
  { id: "outgoing-open", name: "Outgoing links: Open outgoing links for the current file" },
  { id: "outline-open", name: "Outline: Open outline of the current file" },
  { id: "props-all", name: "Properties view: Show all properties" },
  { id: "tags", name: "Tags view: Show tags" },

  // Quick switcher / Misc
  { id: "qsw", name: "Quick switcher: Open quick switcher" },
  { id: "reload", name: "Reload app without saving" },
  { id: "search", name: "Search: Search in all files" },

  // Templates
  { id: "templates:insert", name: "Templates: Insert template" },

  // Tabs
  { id: "new-tab", name: "New tab" },
  { id: "undo-close-tab", name: "Undo close tab" },

  // Toggles
  { id: "toggle-left", name: "Toggle left sidebar" },
  { id: "toggle-right", name: "Toggle right sidebar" },
  { id: "toggle-ribbon", name: "Toggle ribbon" },

  // Zoom
  { id: "zoom-in", name: "Zoom in" },
  { id: "zoom-out", name: "Zoom out" },
];

// Custom MIME so foreign drags (e.g. file drops from the OS) don't trigger
// our reorder handler. Same pattern the TabStrip uses for its tab reorder.
const DRAG_MIME = "application/x-obs-pinned-cmd-id";

export function CommandPalettePage() {
  const { data, mutate, isLoading } = useCommandPaletteSettings();
  // We mirror the server list into local state so reorder feels instant
  // (drag-and-drop rebinds via setState before any PATCH lands). The
  // `useEffect` below syncs local state when the server-side list changes
  // (e.g. another tab edited the same vault).
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  useEffect(() => {
    if (data) setPinnedIds(data.pinned_command_ids);
  }, [data]);

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  // Persist a new pinned list. Optimistic so reorder/add/remove feel
  // instant; rollback on PATCH failure restores both the SWR cache and the
  // local `pinnedIds` state via the `data` -> setState sync above.
  const persist = useCallback(
    async (next: string[]) => {
      if (!data) return;
      const optimistic: CommandPaletteSettings = {
        ...data,
        pinned_command_ids: next,
      };
      await mutate(
        async () =>
          mutationFetcher<CommandPaletteSettings, CommandPaletteSettingsUpdate>(
            COMMAND_PALETTE_SETTINGS_ENDPOINT,
            { arg: { pinned_command_ids: next } },
            "PATCH",
          ),
        { optimisticData: optimistic, revalidate: false, rollbackOnError: true },
      );
    },
    [data, mutate],
  );

  // Close suggestion dropdown when the user clicks outside the wrapper.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current) return;
      if (!wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  const pinned = useMemo(
    () =>
      pinnedIds
        .map((id) => AVAILABLE_COMMANDS.find((c) => c.id === id))
        .filter((c): c is Command => Boolean(c)),
    [pinnedIds],
  );

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const remaining = AVAILABLE_COMMANDS.filter((c) => !pinnedIds.includes(c.id));
    if (!q) return remaining;
    return remaining.filter((c) => c.name.toLowerCase().includes(q));
  }, [query, pinnedIds]);

  const addCommand = (id: string) => {
    if (pinnedIds.includes(id)) return;
    const next = [...pinnedIds, id];
    setPinnedIds(next);
    setQuery("");
    setOpen(false);
    void persist(next);
  };

  const removeCommand = (id: string) => {
    const next = pinnedIds.filter((p) => p !== id);
    setPinnedIds(next);
    void persist(next);
  };

  // Reorder via HTML5 native drag-and-drop. `dataTransfer` carries the
  // source row's command id under a custom MIME so foreign drags (file
  // drops, image drags from other tabs) don't trigger our handler.
  const reorder = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    const fromIdx = pinnedIds.indexOf(sourceId);
    const toIdx = pinnedIds.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = pinnedIds.slice();
    const [moved] = next.splice(fromIdx, 1);
    if (moved === undefined) return;
    next.splice(toIdx, 0, moved);
    setPinnedIds(next);
    void persist(next);
  };

  if (isLoading || !data) {
    return (
      <div className="flex-1 flex items-center justify-center text-obs-textFaint text-[13px]">
        Loading…
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto px-8 pt-12 pb-10">
        <SectionHeader>Pinned commands</SectionHeader>

        <div className="rounded-lg bg-white/[0.02] px-5 py-4 mt-2">
          <div className="relative" ref={wrapRef}>
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-obs-textFaint pointer-events-none"
              strokeWidth={1.75}
            />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setOpen(true);
              }}
              onFocus={() => setOpen(true)}
              placeholder="Select a command to add..."
              aria-label="Select a command to add"
              className="w-full h-[42px] pl-10 pr-3 rounded-md bg-obs-base00 text-obs-textNormal text-[13.5px] border-[1.5px] border-obs-base50 outline-none focus:border-obs-textMuted"
            />
            {open && suggestions.length > 0 ? (
              <ul
                role="listbox"
                className="absolute z-10 left-0 right-0 mt-1 max-h-[260px] overflow-y-auto rounded-md bg-obs-base20 border border-white/[0.06] shadow-lg py-1"
              >
                {suggestions.map((cmd) => (
                  <li key={cmd.id}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => addCommand(cmd.id)}
                      className="w-full text-left px-3 h-[30px] text-[13px] text-obs-textNormal hover:bg-white/[0.06] cursor-pointer flex items-center"
                    >
                      {cmd.name}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {pinned.length === 0 ? (
            <div className="mt-4 text-[13px] text-obs-textMuted">No commands found.</div>
          ) : (
            <ul className="mt-3 flex flex-col gap-1">
              {pinned.map((cmd) => {
                const isDropTarget = dragOverId === cmd.id;
                // Hide the drag handle when there's only one pinned row —
                // nothing to reorder with, and the affordance would be
                // confusing. Also gate `draggable` itself so dragging that
                // one row doesn't visually pick it up for no reason.
                const reorderable = pinned.length > 1;
                return (
                  <li
                    key={cmd.id}
                    draggable={reorderable}
                    onDragStart={
                      reorderable
                        ? (e) => {
                            e.dataTransfer.setData(DRAG_MIME, cmd.id);
                            e.dataTransfer.effectAllowed = "move";
                          }
                        : undefined
                    }
                    onDragOver={
                      reorderable
                        ? (e) => {
                            if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
                            // Required to allow drop. Without preventDefault,
                            // drop never fires — HTML5 DnD gotcha.
                            e.preventDefault();
                            e.dataTransfer.dropEffect = "move";
                            if (dragOverId !== cmd.id) setDragOverId(cmd.id);
                          }
                        : undefined
                    }
                    onDragLeave={
                      reorderable
                        ? (e) => {
                            // Only clear when the pointer truly leaves the
                            // row — dragging across child elements fires
                            // `dragleave` for each, so test containment.
                            const related = e.relatedTarget as Node | null;
                            if (!related || !e.currentTarget.contains(related)) {
                              setDragOverId((cur) =>
                                cur === cmd.id ? null : cur,
                              );
                            }
                          }
                        : undefined
                    }
                    onDrop={
                      reorderable
                        ? (e) => {
                            if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
                            e.preventDefault();
                            const sourceId = e.dataTransfer.getData(DRAG_MIME);
                            setDragOverId(null);
                            if (sourceId) reorder(sourceId, cmd.id);
                          }
                        : undefined
                    }
                    onDragEnd={reorderable ? () => setDragOverId(null) : undefined}
                    className={[
                      "flex items-center gap-2 px-3 h-[36px] rounded-md border bg-white/[0.02]",
                      isDropTarget ? "border-obs-accent" : "border-white/[0.04]",
                    ].join(" ")}
                  >
                    <span className="flex-1 min-w-0 truncate text-[13px] text-obs-textNormal">
                      {cmd.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeCommand(cmd.id)}
                      aria-label={`Unpin ${cmd.name}`}
                      className="w-6 h-6 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.067] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </button>
                    {/* Drag handle — three-horizontal-lines glyph matching
                        Obsidian's pinned-commands list. Rendered AFTER the
                        unpin button (right edge). Hidden entirely when only
                        one row is pinned since reorder is meaningless. */}
                    {reorderable ? (
                      <span
                        aria-hidden
                        className="shrink-0 text-obs-textFaint cursor-grab active:cursor-grabbing select-none"
                        title="Drag to reorder"
                      >
                        <Menu className="w-4 h-4" strokeWidth={1.75} />
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
