"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import {
  BookmarkPlus,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Database,
  FileText,
  Folder,
  FolderPlus,
  GitFork,
  Search as SearchIcon,
  Workflow,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { fetcher, mutationFetcher } from "@/lib/fetcher";
import type { Bookmark, BookmarksResponse, VaultItem } from "./types";
import { BookmarkModal } from "./BookmarkModal";
import { usePreviewTrigger } from "./HoverPreview";

type Props = {
  activeItemId: number | null;
  onSelectItem: (id: number) => void;
  /** Invoked when the user clicks a saved search bookmark; opens the Search
   * panel pre-filled with the query (via the same pipeline that powers the
   * right-sidebar property/tag click). */
  onRunSearch?: (query: string) => void;
  /** Invoked when the user clicks a graph-view bookmark; opens (or focuses)
   * a graph tab — same code path as Ctrl+G / activity-bar graph button. */
  onOpenGraph?: () => void;
};

const toolbarBtn =
  "w-7 h-7 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.067] disabled:opacity-40 disabled:cursor-not-allowed";

export function BookmarksPanel({ activeItemId, onSelectItem, onRunSearch, onOpenGraph }: Props) {
  const { data, isLoading, error } = useSWR<BookmarksResponse>(
    "/api/bookmarks",
    fetcher,
  );
  const { data: items } = useSWR<VaultItem[]>("/api/vault/items", fetcher);
  const { mutate } = useSWRConfig();

  const [modalOpen, setModalOpen] = useState(false);
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [editingGroupId, setEditingGroupId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState("");
  // Group id (or -1 for the ungrouped drop zone) currently being hovered
  // over by a bookmark drag — drives the highlight ring.
  const [dragOverGroupId, setDragOverGroupId] = useState<number | null>(null);
  const editingRef = useRef<HTMLInputElement>(null);
  // Set while a bookmark is mid-drag so the otherwise-invisible ungrouped
  // drop zone renders a labelled placeholder. Updated from BookmarkRow's
  // dragStart / dragEnd handlers.
  const [draggingBookmark, setDraggingBookmark] = useState(false);

  const activeItem = useMemo(
    () => items?.find((i) => i.id === activeItemId) ?? null,
    [items, activeItemId],
  );

  const groups = useMemo(() => data?.groups ?? [], [data]);
  const bookmarks = useMemo(() => data?.bookmarks ?? [], [data]);
  const grouped = useMemo(() => {
    const byGroup: Record<number, Bookmark[]> = {};
    const ungrouped: Bookmark[] = [];
    for (const b of bookmarks) {
      if (b.group_id != null) {
        (byGroup[b.group_id] ??= []).push(b);
      } else {
        ungrouped.push(b);
      }
    }
    return { byGroup, ungrouped };
  }, [bookmarks]);

  // Default new groups to expanded; preserve user toggles otherwise.
  useEffect(() => {
    if (!data) return;
    setExpanded((prev) => {
      const next: Record<number, boolean> = { ...prev };
      for (const g of data.groups) {
        if (!(g.id in next)) next[g.id] = true;
      }
      return next;
    });
  }, [data]);

  // Focus + select when entering inline rename.
  useEffect(() => {
    if (editingGroupId != null) {
      requestAnimationFrame(() => {
        editingRef.current?.focus();
        editingRef.current?.select();
      });
    }
  }, [editingGroupId]);

  const allCollapsed =
    groups.length > 0 && groups.every((g) => !expanded[g.id]);
  const toggleAll = () => {
    if (allCollapsed) {
      const next: Record<number, boolean> = {};
      for (const g of groups) next[g.id] = true;
      setExpanded(next);
    } else {
      setExpanded({});
    }
  };

  const createGroup = async () => {
    const created = await mutationFetcher<{ id: number; name: string }>(
      "/api/bookmark-groups",
      { arg: {} },
    );
    await mutate("/api/bookmarks");
    setExpanded((prev) => ({ ...prev, [created.id]: true }));
    setEditingGroupId(created.id);
    setEditingName(created.name);
  };

  // Guards against Enter + onBlur firing in the same edit interaction. The ref
  // pattern (vs a state flag) avoids re-render churn that would race with the
  // blur handler.
  const renameInFlightRef = useRef(false);
  const commitRename = async () => {
    if (editingGroupId == null || renameInFlightRef.current) return;
    renameInFlightRef.current = true;
    const id = editingGroupId;
    const newName = editingName.trim() || "Untitled group";
    setEditingGroupId(null);
    try {
      await mutationFetcher(`/api/bookmark-groups/${id}`, {
        arg: { name: newName },
        method: "PATCH",
      });
      await mutate("/api/bookmarks");
    } finally {
      renameInFlightRef.current = false;
    }
  };

  const cancelRename = () => {
    setEditingGroupId(null);
    setEditingName("");
  };

  const saveBookmark = async (payload: {
    title?: string;
    group_id?: number | null;
  }) => {
    if (!activeItem) return;
    await mutationFetcher("/api/bookmarks", {
      arg: {
        vault_item_id: activeItem.id,
        title: payload.title,
        group_id: payload.group_id ?? null,
      },
    });
    await mutate("/api/bookmarks");
  };

  const deleteBookmark = async (id: number) => {
    await mutationFetcher(`/api/bookmarks/${id}`, { method: "DELETE" });
    await mutate("/api/bookmarks");
  };

  // Drag-and-drop move. Same-group → just `order_index`. Cross-group →
  // patches `group_id` + `order_index` in one call; backend updates
  // `group_id` first, then rewrites the destination group's contiguous
  // order. `targetGroupId === undefined` keeps the current group;
  // `null` means "move to the ungrouped pool".
  const moveBookmark = async (
    bookmarkId: number,
    targetSlot: number,
    targetGroupId?: number | null,
  ): Promise<void> => {
    const arg: { order_index: number; group_id?: number | null } = {
      order_index: targetSlot,
    };
    if (targetGroupId !== undefined) arg.group_id = targetGroupId;
    await mutationFetcher(`/api/bookmarks/${bookmarkId}`, {
      arg,
      method: "PATCH",
    });
    await mutate("/api/bookmarks");
  };

  // Cross-group move: dropping a bookmark on a group header re-parents it
  // into that group (or back to the ungrouped pool when `groupId` is null).
  // Server places the moved bookmark at the bottom of the target group's
  // order — same shape as a fresh bookmark created with that group_id.
  const moveBookmarkToGroup = async (
    bookmarkId: number,
    groupId: number | null,
  ): Promise<void> => {
    const dragged = bookmarks.find((b) => b.id === bookmarkId);
    if (!dragged || dragged.group_id === groupId) return;
    await mutationFetcher(`/api/bookmarks/${bookmarkId}`, {
      arg: { group_id: groupId },
      method: "PATCH",
    });
    await mutate("/api/bookmarks");
  };

  const deleteGroup = async (id: number) => {
    await mutationFetcher(`/api/bookmark-groups/${id}`, { method: "DELETE" });
    await mutate("/api/bookmarks");
  };

  const isEmpty = groups.length === 0 && bookmarks.length === 0;

  return (
    <>
      {/* Toolbar */}
      <div className="h-[42px] flex items-center justify-center gap-0.5">
        <button
          className={toolbarBtn}
          aria-label="Bookmark the active tab"
          title="Bookmark the active tab..."
          onClick={() => setModalOpen(true)}
          disabled={!activeItem}
        >
          <BookmarkPlus className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          className={toolbarBtn}
          aria-label="New group"
          title="New group"
          onClick={createGroup}
        >
          <FolderPlus className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          className={toolbarBtn}
          aria-label={allCollapsed ? "Expand all" : "Collapse all"}
          title={allCollapsed ? "Expand all" : "Collapse all"}
          onClick={toggleAll}
          disabled={groups.length === 0}
        >
          {allCollapsed ? (
            <ChevronsUpDown className="w-4 h-4" strokeWidth={1.5} />
          ) : (
            <ChevronsDownUp className="w-4 h-4" strokeWidth={1.5} />
          )}
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-1 pb-2">
        {isLoading ? (
          <div className="px-3 pt-3 text-[12.5px] text-obs-textFaint">Loading…</div>
        ) : error ? (
          <div className="px-3 pt-3 text-[12.5px] text-obs-red">
            Failed to load bookmarks.
          </div>
        ) : isEmpty ? (
          <div className="flex items-start justify-center pt-12 text-[13px] text-obs-textFaint">
            No bookmarks found
          </div>
        ) : (
          <>
            {groups.map((group) => {
              const isOpen = !!expanded[group.id];
              const items = grouped.byGroup[group.id] ?? [];
              const isEditing = editingGroupId === group.id;
              return (
                <GroupDropZone
                  key={group.id}
                  groupId={group.id}
                  itemsLength={items.length}
                  onMoveBookmark={moveBookmark}
                  onExpand={() =>
                    setExpanded((prev) => ({ ...prev, [group.id]: true }))
                  }
                >
                  {isEditing ? (
                    <div className="px-2 py-1">
                      <input
                        ref={editingRef}
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onBlur={commitRename}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commitRename();
                          } else if (e.key === "Escape") {
                            cancelRename();
                          }
                        }}
                        className="w-full bg-obs-bg border border-obs-accent rounded px-2 py-1 text-[13px] text-obs-accent outline-none"
                      />
                    </div>
                  ) : (
                    <div
                      // Group header doubles as a drop target — dragging a
                      // bookmark onto it re-parents the bookmark into this
                      // group (PATCH group_id). Reorder-within-group still
                      // works because BookmarkRow rows handle their own
                      // drop events independently.
                      onDragOver={(e) => {
                        if (!e.dataTransfer.types.includes(BOOKMARK_DRAG_MIME)) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        setDragOverGroupId(group.id);
                      }}
                      onDragLeave={() => {
                        setDragOverGroupId((cur) => (cur === group.id ? null : cur));
                      }}
                      onDrop={(e) => {
                        setDragOverGroupId(null);
                        const raw = e.dataTransfer.getData(BOOKMARK_DRAG_MIME);
                        if (!raw) return;
                        e.preventDefault();
                        const fromId = Number(raw);
                        if (!Number.isFinite(fromId)) return;
                        // Auto-expand the group so the user can see the
                        // moved item land.
                        if (!isOpen) {
                          setExpanded((prev) => ({ ...prev, [group.id]: true }));
                        }
                        void moveBookmarkToGroup(fromId, group.id);
                      }}
                      className={`group flex items-center px-2 py-[5px] rounded hover:bg-white/[0.04] ${
                        dragOverGroupId === group.id
                          ? "ring-1 ring-obs-accent/60 bg-white/[0.04]"
                          : ""
                      }`}
                    >
                      <button
                        onClick={() =>
                          setExpanded((prev) => ({ ...prev, [group.id]: !isOpen }))
                        }
                        className="flex items-center gap-1 flex-1 min-w-0 text-left text-[13px] text-obs-textMuted"
                      >
                        <ChevronRight
                          className={`w-3 h-3 transition-transform ${isOpen ? "rotate-90" : ""}`}
                          strokeWidth={2}
                        />
                        <span
                          className="truncate"
                          onDoubleClick={() => {
                            setEditingGroupId(group.id);
                            setEditingName(group.name);
                          }}
                        >
                          {group.name}
                        </span>
                      </button>
                      <button
                        onClick={() => deleteGroup(group.id)}
                        aria-label="Delete group"
                        title="Delete group"
                        className="opacity-0 group-hover:opacity-100 w-5 h-5 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-red hover:bg-white/[0.067]"
                      >
                        <X className="w-3 h-3" strokeWidth={2} />
                      </button>
                    </div>
                  )}
                  {isOpen &&
                    items.map((b, idx) => (
                      <BookmarkRow
                        key={b.id}
                        bookmark={b}
                        depth={1}
                        siblings={items}
                        slotIndex={idx}
                        active={b.item != null && activeItemId === b.item.id}
                        onSelect={onSelectItem}
                        onRunSearch={onRunSearch}
                        onOpenGraph={onOpenGraph}
                        onDelete={deleteBookmark}
                        onReorder={moveBookmark}
                        onDragStateChange={setDraggingBookmark}
                      />
                    ))}
                </GroupDropZone>
              );
            })}
            <UngroupedDropZone
              itemsLength={grouped.ungrouped.length}
              onMoveBookmark={moveBookmark}
              draggingBookmark={draggingBookmark}
            >
              {grouped.ungrouped.map((b, idx) => (
                <BookmarkRow
                  key={b.id}
                  bookmark={b}
                  depth={0}
                  siblings={grouped.ungrouped}
                  slotIndex={idx}
                  active={b.item != null && activeItemId === b.item.id}
                  onSelect={onSelectItem}
                  onRunSearch={onRunSearch}
                  onOpenGraph={onOpenGraph}
                  onReorder={moveBookmark}
                  onDelete={deleteBookmark}
                  onDragStateChange={setDraggingBookmark}
                />
              ))}
            </UngroupedDropZone>
          </>
        )}
      </div>

      <BookmarkModal
        open={modalOpen}
        item={activeItem}
        groups={groups}
        onClose={() => setModalOpen(false)}
        onSave={saveBookmark}
      />
    </>
  );
}

type RowProps = {
  bookmark: Bookmark;
  depth: number;
  /** Sibling bookmarks the row sits among in the visible list. Used to
   *  compute the drop's target slot when this row is the drop target. */
  siblings: Bookmark[];
  slotIndex: number;
  active: boolean;
  onSelect: (id: number) => void;
  onRunSearch?: (query: string) => void;
  onOpenGraph?: () => void;
  onDelete: (id: number) => void;
  /** Bookmark drag-and-drop reorder / move. Called with the dragged
   *  bookmark's id, the target slot index (0-based) inside the destination
   *  sibling list, and optionally a destination group id (`null` for the
   *  ungrouped pool, `undefined` to keep the bookmark's current group). */
  onReorder: (
    bookmarkId: number,
    targetSlot: number,
    targetGroupId?: number | null,
  ) => Promise<void> | void;
  /** Flips panel-level state so other drop targets (e.g. the empty
   *  ungrouped pool) can render a visible hint while a drag is active. */
  onDragStateChange: (dragging: boolean) => void;
};

const BOOKMARK_DRAG_MIME = "application/x-obs-bookmark-id";
// Carries the dragged bookmark's current group_id so a drop target can tell
// same-group reorder from cross-group move. Empty string == ungrouped pool.
const BOOKMARK_DRAG_GROUP_MIME = "application/x-obs-bookmark-group";

// Wraps a whole group (header + rows). Acts as a catch-all drop target so
// dropping a bookmark anywhere in the group's blank space (or directly on
// the header) moves it into that group. Drops landing on individual rows
// are handled by `BookmarkRow` and bubble-stopped before reaching here.
function GroupDropZone({
  groupId,
  itemsLength,
  onMoveBookmark,
  onExpand,
  children,
}: {
  groupId: number;
  itemsLength: number;
  onMoveBookmark: (
    bookmarkId: number,
    targetSlot: number,
    targetGroupId?: number | null,
  ) => Promise<void> | void;
  onExpand: () => void;
  children: React.ReactNode;
}) {
  const [dragOver, setDragOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(BOOKMARK_DRAG_MIME)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        // Ignore leave events fired when the pointer moves between children.
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setDragOver(false);
      }}
      onDrop={(e) => {
        setDragOver(false);
        const raw = e.dataTransfer.getData(BOOKMARK_DRAG_MIME);
        if (!raw) return;
        e.preventDefault();
        const fromId = Number(raw);
        if (!Number.isFinite(fromId)) return;
        const sourceGroupRaw = e.dataTransfer.getData(BOOKMARK_DRAG_GROUP_MIME);
        const sourceGroup: number | null =
          sourceGroupRaw === "" ? null : Number(sourceGroupRaw);
        // Same-group drop on empty space → no-op (keep the existing slot).
        if (sourceGroup === groupId) return;
        // Cross-group drop on the group wrapper → append at the end of the
        // destination group. `itemsLength` is the current size, so this slot
        // lands the bookmark just after the last existing row.
        onExpand();
        void onMoveBookmark(fromId, itemsLength, groupId);
      }}
      className={dragOver ? "ring-1 ring-obs-accent/60 rounded" : ""}
    >
      {children}
    </div>
  );
}

// Drop target for the "no group" pool below all groups. Lets the user drag
// a bookmark out of any group back to the top level. When the pool is
// empty AND a bookmark is mid-drag, renders a labelled placeholder so the
// drop target is visible / discoverable.
function UngroupedDropZone({
  itemsLength,
  onMoveBookmark,
  draggingBookmark,
  children,
}: {
  itemsLength: number;
  onMoveBookmark: (
    bookmarkId: number,
    targetSlot: number,
    targetGroupId?: number | null,
  ) => Promise<void> | void;
  draggingBookmark: boolean;
  children: React.ReactNode;
}) {
  const [dragOver, setDragOver] = useState(false);
  const showPlaceholder = draggingBookmark && itemsLength === 0;
  return (
    <div
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(BOOKMARK_DRAG_MIME)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setDragOver(false);
      }}
      onDrop={(e) => {
        setDragOver(false);
        const raw = e.dataTransfer.getData(BOOKMARK_DRAG_MIME);
        if (!raw) return;
        e.preventDefault();
        const fromId = Number(raw);
        if (!Number.isFinite(fromId)) return;
        const sourceGroupRaw = e.dataTransfer.getData(BOOKMARK_DRAG_GROUP_MIME);
        const sourceGroup: number | null =
          sourceGroupRaw === "" ? null : Number(sourceGroupRaw);
        // Already ungrouped → row-level handler covers reorder; skip.
        if (sourceGroup === null) return;
        void onMoveBookmark(fromId, itemsLength, null);
      }}
      // Min-height ensures the drop zone is reachable even when the
      // ungrouped pool is empty (otherwise it would collapse to 0px).
      className={`min-h-[24px] mt-1 ${
        dragOver ? "ring-1 ring-obs-accent/60 rounded" : ""
      }`}
    >
      {showPlaceholder ? (
        <div
          className={`mx-2 my-1 px-3 py-2 rounded border border-dashed text-[12.5px] text-center transition-colors ${
            dragOver
              ? "border-obs-accent text-obs-accent bg-obs-accent/[0.08]"
              : "border-white/15 text-obs-textFaint"
          }`}
        >
          Drop here to remove from group
        </div>
      ) : null}
      {children}
    </div>
  );
}

// Per-kind icon resolver. Mirrors Obsidian: each bookmark row renders a
// small kind glyph to its left so the user can spot a folder / canvas /
// base / search-query at a glance instead of relying on the file
// extension alone (Bug 7 — QA round 2 reported these were missing).
const iconForBookmark = (
  bookmark: Bookmark,
): { Icon: LucideIcon; label: string } => {
  if (bookmark.kind === "search") {
    return { Icon: SearchIcon, label: "Saved search" };
  }
  if (bookmark.kind === "graph") {
    return { Icon: GitFork, label: "Graph view" };
  }
  const k = bookmark.item?.kind;
  if (k === "folder") return { Icon: Folder, label: "Folder" };
  if (k === "canvas") return { Icon: Workflow, label: "Canvas" };
  if (k === "base") return { Icon: Database, label: "Base" };
  return { Icon: FileText, label: "Note" };
};

function BookmarkRow({
  bookmark,
  depth,
  siblings,
  slotIndex,
  active,
  onSelect,
  onRunSearch,
  onOpenGraph,
  onDelete,
  onReorder,
  onDragStateChange,
}: RowProps) {
  const [dragOver, setDragOver] = useState(false);
  const isSearch = bookmark.kind === "search";
  const isGraph = bookmark.kind === "graph";
  // Display label: explicit title wins; then the file name (file kind), the
  // raw query (search kind), or a "Graph" fallback (graph kind). For
  // non-markdown items we append the extension (`.base`, `.canvas`) so
  // bookmarked bases / canvases are visually distinct from markdown notes —
  // matches Obsidian (bug 170).
  const nameWithExt = (() => {
    const it = bookmark.item;
    if (!it) return "";
    if (it.kind === "base") return `${it.name}.base`;
    if (it.kind === "canvas") return `${it.name}.canvas`;
    return it.name;
  })();
  const label =
    bookmark.title ||
    (isSearch ? bookmark.query ?? "" : isGraph ? "Graph" : nameWithExt);
  // Hover-preview only for file bookmarks pointing at a markdown note.
  // Search / graph bookmarks have no preview target.
  const previewProps = usePreviewTrigger({
    context: "bookmarks",
    itemId:
      !isSearch && !isGraph && bookmark.item?.kind === "markdown"
        ? bookmark.item.id
        : null,
    enabled: !isSearch && !isGraph && bookmark.item?.kind === "markdown",
  });
  const handleClick = () => {
    if (isSearch) {
      if (bookmark.query) onRunSearch?.(bookmark.query);
      return;
    }
    if (isGraph) {
      onOpenGraph?.();
      return;
    }
    if (!bookmark.item) return;
    // Folder bookmarks can't open as tabs (the editor pane doesn't render
    // folders). Match Obsidian's behavior: switch to the files panel and
    // ask it to reveal the folder. The shell listens for this event and
    // expands ancestors / scrolls the row into view.
    if (bookmark.item.kind === "folder") {
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("obs:reveal-in-files", {
            detail: { path: bookmark.item.path },
          }),
        );
      }
      return;
    }
    onSelect(bookmark.item.id);
  };
  return (
    <div
      // Drag-and-drop reorder inside a single sibling list. Dropping on a
      // peer row computes the target slot index from the sibling array,
      // then PATCHes the bookmark's `order_index` server-side (which
      // rewrites the contiguous order across the group).
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(BOOKMARK_DRAG_MIME, String(bookmark.id));
        // Encode the source group so the drop target can tell same-group
        // reorder ("") from cross-group move. `null` is sent as an empty
        // string (HTML5 dataTransfer values must be strings).
        e.dataTransfer.setData(
          BOOKMARK_DRAG_GROUP_MIME,
          bookmark.group_id == null ? "" : String(bookmark.group_id),
        );
        e.dataTransfer.effectAllowed = "move";
        onDragStateChange(true);
      }}
      onDragEnd={() => onDragStateChange(false)}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(BOOKMARK_DRAG_MIME)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        setDragOver(false);
        const raw = e.dataTransfer.getData(BOOKMARK_DRAG_MIME);
        if (!raw) return;
        e.preventDefault();
        e.stopPropagation();
        const fromId = Number(raw);
        if (!Number.isFinite(fromId) || fromId === bookmark.id) return;
        const sourceGroupRaw = e.dataTransfer.getData(BOOKMARK_DRAG_GROUP_MIME);
        const sourceGroup: number | null =
          sourceGroupRaw === "" ? null : Number(sourceGroupRaw);
        const destGroup: number | null = bookmark.group_id;
        const sameGroup = sourceGroup === destGroup;
        if (sameGroup) {
          // Translate the visual drop point into a slot in the post-removal
          // sequence: when the dragged row originally sat above the drop
          // target, the destination slot shifts down by one.
          const fromIdx = siblings.findIndex((b) => b.id === fromId);
          const adjusted =
            fromIdx >= 0 && fromIdx < slotIndex ? slotIndex - 1 : slotIndex;
          void onReorder(fromId, Math.max(0, adjusted));
        } else {
          // Cross-group: drop on this row → insert AT this row's slot in
          // the destination group, with group_id explicitly set.
          void onReorder(fromId, slotIndex, destGroup);
        }
      }}
      className={`group flex items-center pr-1 py-[5px] rounded ${
        active
          ? "bg-white/[0.067] text-obs-textNormal"
          : "text-obs-textMuted hover:bg-white/[0.04]"
      } ${dragOver ? "ring-1 ring-obs-accent/60" : ""}`}
      style={{ paddingLeft: `${12 + depth * 14}px` }}
    >
      <button
        onClick={handleClick}
        {...previewProps}
        className="flex-1 min-w-0 text-left text-[13px] flex items-center gap-1.5"
        title={
          isSearch
            ? `Search: ${bookmark.query ?? ""}`
            : isGraph
              ? "Graph view"
              : undefined
        }
      >
        {(() => {
          const { Icon, label: iconLabel } = iconForBookmark(bookmark);
          return (
            <Icon
              className="w-3.5 h-3.5 shrink-0 text-obs-textFaint"
              strokeWidth={1.5}
              aria-label={iconLabel}
            />
          );
        })()}
        <span className="truncate block">{label}</span>
      </button>
      <button
        onClick={() => onDelete(bookmark.id)}
        aria-label="Remove bookmark"
        title="Remove bookmark"
        className="opacity-0 group-hover:opacity-100 w-5 h-5 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-red hover:bg-white/[0.067]"
      >
        <X className="w-3 h-3" strokeWidth={2} />
      </button>
    </div>
  );
}
