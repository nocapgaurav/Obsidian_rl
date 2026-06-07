"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import useSWR, { useSWRConfig } from "swr";
import {
  ArrowUpNarrowWide,
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  ExternalLink,
  FilePlus,
  FolderInput,
  FolderPlus,
  History,
  LayoutDashboard,
  LayoutGrid,
  MonitorUp,
  PanelTopOpen,
  Pencil,
  Search,
  SplitSquareHorizontal,
  Trash2,
} from "lucide-react";
import { SquarePen } from "@/components/icons/AppIcons";
import { fetcher, mutationFetcher, ApiError } from "@/lib/fetcher";
import { validateFileName } from "@/lib/fileNameValidation";
import { dispatchNotice } from "@/lib/notice";
import {
  MAX_VAULT_NAME_LENGTH,
  NAME_TOO_LONG_MESSAGE,
  isVaultNameTooLong,
} from "@/lib/vaultName";
import { useClickOutside } from "@/hooks/useClickOutside";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { usePreviewTrigger } from "./HoverPreview";
import { UpdateLinksDialog, type UpdateLinksChoice } from "./UpdateLinksDialog";
import type { VaultItem } from "./types";

const UPDATE_LINKS_PREF_KEY = "obs:update-links-pref";
type UpdateLinksPref = "ask" | "always" | "never";
function readUpdateLinksPref(): UpdateLinksPref {
  if (typeof window === "undefined") return "ask";
  const v = window.localStorage.getItem(UPDATE_LINKS_PREF_KEY);
  return v === "always" || v === "never" ? v : "ask";
}
function writeUpdateLinksPref(pref: UpdateLinksPref): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(UPDATE_LINKS_PREF_KEY, pref);
  } catch {
    /* quota / private mode — silently ignore */
  }
}

type Props = {
  activeItemId: number | null;
  onSelectItem: (id: number) => void;
  onOpenInNewTab: (id: number) => void;
  onOpenToRight: (id: number) => void;
  onOpenInNewWindow: (id: number) => void;
  onDuplicate: (id: number) => void;
  onRequestMove: (id: number) => void;
  onRequestBookmark: (item: VaultItem) => void;
  /** Route a delete through the shell's confirmation gate (DeleteFileDialog +
   *  the `skip_delete_confirm` general-setting). Replaces the previous
   *  in-FileList direct DELETE so the right-click menu honors the setting. */
  onRequestDelete: (id: number) => void;
  /** Drag-and-drop move handler. The drop targets (folder rows and the root
   *  file area) call this with the dragged item id + the destination folder
   *  path ("" = vault root). Implemented in ObsidianApp; backend is the same
   *  PATCH parent_path endpoint used by the Move modal. */
  onMoveItem: (itemId: number, targetParentPath: string) => Promise<void> | void;
  /** Open the search panel pre-populated with a query — used by "Search in
   *  folder" to scope results via the `path:` operator. */
  onRequestSearch: (query: string) => void;
  /** Shell-owned "create item" — handles POST + SWR revalidate AND opens the
   *  result in a new tab (matches Obsidian's explicit-create behavior). Used
   *  by the toolbar `+` buttons and the empty/folder context menus. */
  onCreateItem: (
    kind: VaultItem["kind"],
    parentPath?: string,
  ) => Promise<VaultItem>;
};

type FolderNode = {
  path: string;
  name: string;
  item: VaultItem;
  folders: FolderNode[];
  files: VaultItem[];
};

type SortKey =
  | "name-asc"
  | "name-desc"
  | "updated-desc"
  | "updated-asc"
  | "created-desc"
  | "created-asc";

type CtxTarget =
  | { kind: "empty"; x: number; y: number }
  | { kind: "file"; x: number; y: number; item: VaultItem }
  | { kind: "folder"; x: number; y: number; item: VaultItem };

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "name-asc", label: "File name (A to Z)" },
  { key: "name-desc", label: "File name (Z to A)" },
  { key: "updated-desc", label: "Modified time (new to old)" },
  { key: "updated-asc", label: "Modified time (old to new)" },
  { key: "created-desc", label: "Created time (new to old)" },
  { key: "created-asc", label: "Created time (old to new)" },
];

const SORT_STORAGE_KEY = "obs-file-sort";
const AUTO_REVEAL_KEY = "obs-auto-reveal";

// Match the unified `textMuted` chrome color + `w-8 h-8` button size used by
// TitleBar / ActivityBar so all the resting chrome controls feel consistent.
const toolbarBtn =
  "w-8 h-8 flex items-center justify-center rounded text-obs-textMuted hover:text-obs-textNormal hover:bg-white/[0.067]";
const toolbarBtnActive =
  "w-8 h-8 flex items-center justify-center rounded text-obs-textNormal bg-white/[0.067]";

function kindBadge(kind: VaultItem["kind"]): string | null {
  if (kind === "canvas") return "CANVAS";
  if (kind === "base") return "BASE";
  return null;
}

function compareItems(a: VaultItem, b: VaultItem, sort: SortKey): number {
  if (a.kind === "folder" && b.kind !== "folder") return -1;
  if (b.kind === "folder" && a.kind !== "folder") return 1;
  switch (sort) {
    case "name-asc":
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    case "name-desc":
      return b.name.toLowerCase().localeCompare(a.name.toLowerCase());
    case "updated-desc":
      return b.updated_at.localeCompare(a.updated_at);
    case "updated-asc":
      return a.updated_at.localeCompare(b.updated_at);
    case "created-desc":
      return b.created_at.localeCompare(a.created_at);
    case "created-asc":
      return a.created_at.localeCompare(b.created_at);
  }
}

function loadStored<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function storeValue(key: string, value: unknown) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

export function FileList({
  activeItemId,
  onSelectItem,
  onOpenInNewTab,
  onOpenToRight,
  onOpenInNewWindow,
  onDuplicate,
  onRequestMove,
  onRequestBookmark,
  onRequestDelete,
  onMoveItem,
  onRequestSearch,
  onCreateItem,
}: Props) {
  const { data, isLoading, error } = useSWR<VaultItem[]>("/api/vault/items", fetcher);
  const { mutate } = useSWRConfig();
  // Bookmarks SWR cache is shared with the bookmarks panel — same key, so no
  // duplicate request. Used purely to switch the context-menu label between
  // "Bookmark..." (new) and "Edit bookmark" (already-bookmarked item).
  const { data: bookmarksData } = useSWR<import("./types").BookmarksResponse>(
    "/api/bookmarks",
    fetcher,
  );
  const bookmarkedItemIds = useMemo(() => {
    const set = new Set<number>();
    for (const b of bookmarksData?.bookmarks ?? []) {
      if (b.kind === "file" && b.item?.id != null) set.add(b.item.id);
    }
    return set;
  }, [bookmarksData]);

  // `obs:reveal-in-files` is dispatched when the user clicks a folder
  // bookmark or invokes "Reveal file in navigation" from the canvas /
  // command palette. We expand every ancestor of the target path so the
  // row becomes visible inside the file tree, then briefly flash the
  // target row so the user can see WHERE they landed — matches real
  // Obsidian's reveal feedback.
  const [revealedPath, setRevealedPath] = useState<string | null>(null);
  // Path of the file whose card is currently selected on an active
  // canvas. Mirrored from the canvas via `obs:canvas-select`. Rows
  // matching this path get the same highlight as the normal `active`
  // row so the sidebar stays in sync with whatever the user is
  // pointing at on the canvas.
  const [canvasSelectedPath, setCanvasSelectedPath] = useState<string | null>(
    null,
  );
  useEffect(() => {
    function onCanvasSelect(e: Event) {
      const detail = (e as CustomEvent<{ path?: string | null }>).detail;
      setCanvasSelectedPath(detail?.path ?? null);
    }
    window.addEventListener("obs:canvas-select", onCanvasSelect);
    return () =>
      window.removeEventListener("obs:canvas-select", onCanvasSelect);
  }, []);
  const revealClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    function onReveal(e: Event) {
      const detail = (e as CustomEvent<{ path?: string }>).detail;
      const path = detail?.path;
      if (!path) return;
      const segments = path.split("/").filter(Boolean);
      if (segments.length === 0) return;
      // Build cumulative folder paths: "A", "A/B", "A/B/C". The final
      // segment is the folder itself, which we also expand so its
      // children are visible immediately on reveal.
      const next: Record<string, boolean> = {};
      let acc = "";
      for (const seg of segments) {
        acc = acc ? `${acc}/${seg}` : seg;
        next[acc] = true;
      }
      setExpanded((prev) => ({ ...prev, ...next }));
      // Flash the row. Re-set even if the same path was just revealed so
      // a second click on the same bookmark also blinks.
      setRevealedPath(null);
      if (revealClearTimerRef.current) clearTimeout(revealClearTimerRef.current);
      // Defer to next frame so React unmounts the `.obs-reveal-blink`
      // class first — without this, re-applying the same className to
      // the same DOM node doesn't restart the CSS animation.
      requestAnimationFrame(() => {
        setRevealedPath(path);
        revealClearTimerRef.current = setTimeout(() => {
          setRevealedPath(null);
        }, 1500);
      });
    }
    window.addEventListener("obs:reveal-in-files", onReveal);
    return () => {
      window.removeEventListener("obs:reveal-in-files", onReveal);
      if (revealClearTimerRef.current) clearTimeout(revealClearTimerRef.current);
    };
  }, []);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [sort, setSort] = useState<SortKey>("name-asc");
  const [autoReveal, setAutoReveal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [ctx, setCtx] = useState<CtxTarget | null>(null);

  // Pending folder drag-drop awaiting the "Update links" confirmation. The
  // dialog only fires for folder → folder moves; file drags resolve straight
  // through `requestMove` below. `null` = no pending move (dialog hidden).
  const [pendingMove, setPendingMove] = useState<
    | {
        itemId: number;
        targetPath: string;
        linkCount: number;
        fileCount: number;
      }
    | null
  >(null);

  // Wraps the prop `onMoveItem` with a "is this a folder?" gate. Folder moves
  // surface the Obsidian-style Update Links confirmation (unless the user has
  // already chosen Always update / Do not update). File moves are immediate.
  const requestMove = (itemId: number, targetPath: string) => {
    const src = data?.find((it) => it.id === itemId);
    if (!src || src.kind !== "folder") {
      void onMoveItem(itemId, targetPath);
      return;
    }
    const pref = readUpdateLinksPref();
    if (pref !== "ask") {
      void onMoveItem(itemId, targetPath);
      return;
    }
    // Approximate counts using the items metadata we already have client-side:
    // markdown descendants of the moved folder stand in for the number of
    // affected links / files. Exact link counts would need each item's body
    // content (currently only fetched on open), and this approximation is
    // good enough for the user-facing prompt.
    const prefix = src.path + "/";
    const descendants = (data ?? []).filter(
      (it) =>
        it.kind === "markdown" &&
        (it.path === src.path || it.path.startsWith(prefix)),
    );
    const fileCount = descendants.length;
    setPendingMove({
      itemId,
      targetPath,
      linkCount: fileCount,
      fileCount,
    });
  };

  const resolvePendingMove = (choice: UpdateLinksChoice) => {
    if (!pendingMove) return;
    if (choice === "always") writeUpdateLinksPref("always");
    if (choice === "never") writeUpdateLinksPref("never");
    void onMoveItem(pendingMove.itemId, pendingMove.targetPath);
    setPendingMove(null);
  };
  // Id of the item currently being renamed inline. Mirrors Obsidian / VSCode
  // behavior: the row swaps to an editable input outlined in the accent color.
  // Commit on Enter or blur, cancel on Escape.
  const [renamingId, setRenamingId] = useState<number | null>(null);
  // Inline validation message shown beneath the rename input. Set by live
  // typing checks (duplicate name detected before submit) and by 409
  // responses from the backend on Enter. Cleared on success and on cancel.
  const [renameError, setRenameError] = useState<string | null>(null);
  // Bumped whenever the parent wants to push a new value into the rename
  // input (e.g. revert to the item's current name after a rejected commit).
  // The input keys off this counter to re-seed its `defaultValue`.
  const [renameInputResetKey, setRenameInputResetKey] = useState(0);

  // Live duplicate-name check fired on every keystroke in the rename input.
  // Returns true if any other vault item shares the same name + parent_path
  // (case-insensitive). The renaming item itself is excluded so typing the
  // existing name doesn't false-positive.
  const isDuplicateName = (id: number, raw: string): boolean => {
    const next = raw.trim().toLowerCase();
    if (!next) return false;
    const items = data ?? [];
    const current = items.find((i) => i.id === id);
    if (!current) return false;
    if (next === current.name.toLowerCase()) return false;
    const parent = current.parent_path ?? "";
    return items.some(
      (i) =>
        i.id !== id &&
        (i.parent_path ?? "") === parent &&
        i.name.toLowerCase() === next,
    );
  };

  const onRenameInputChange = (id: number, raw: string) => {
    if (isDuplicateName(id, raw)) {
      setRenameError("There's already a file with the same name");
    } else {
      setRenameError(null);
    }
  };

  const commitInlineRename = async (id: number, rawName: string) => {
    const next = rawName.trim();
    const current = (data ?? []).find((i) => i.id === id);
    // No-op (and exit edit mode) on empty / unchanged input.
    if (!current || next === "" || next === current.name) {
      setRenamingId(null);
      setRenameError(null);
      return;
    }
    // Pre-flight duplicate check so the second-stage tooltip can fire even
    // when the optimistic SWR cache already shows the conflict (no network
    // round-trip needed). On hit, revert the input to the item's existing
    // name (which for newly-created folders is "Untitled") and stay in
    // edit mode.
    if (isDuplicateName(id, next)) {
      setRenameError("Destination file already exists!");
      setRenameInputResetKey((k) => k + 1);
      return;
    }
    // Length cap — Windows ENOENT past MAX_PATH otherwise. Surface a
    // top-right notice and keep the row in edit mode so the user can
    // shorten the name. Same pattern as the duplicate-name 409 below.
    if (isVaultNameTooLong(next)) {
      dispatchNotice(NAME_TOO_LONG_MESSAGE);
      return;
    }
    // Reject illegal characters (`* " \ / < > : | ?`) before the PATCH
    // even leaves the browser. Same set the RenameDialog uses; backend
    // also rejects, but flagging client-side keeps the row in edit mode
    // and gives instant feedback.
    const charErr = validateFileName(next);
    if (charErr) {
      dispatchNotice(charErr);
      return;
    }
    try {
      await mutationFetcher(`/api/vault/items/${id}`, {
        arg: { name: next },
        method: "PATCH",
      });
      await mutate("/api/vault/items");
      // Refresh the bookmarks cache so a renamed file's bookmark entry
      // picks up the new name immediately (bug 169 in QA).
      await mutate("/api/bookmarks");
      setRenamingId(null);
      setRenameError(null);
    } catch (e) {
      // 409 from the server → escalate to the "Destination file already
      // exists!" tooltip and revert the input value to the current name
      // ("Untitled" for newly-created folders). Other failures fall through
      // to a generic message.
      if (e instanceof ApiError && e.status === 409) {
        setRenameError("Destination file already exists!");
        setRenameInputResetKey((k) => k + 1);
      } else {
        setRenameError((e as Error)?.message ?? "Rename failed");
      }
    }
  };

  const cancelInlineRename = () => {
    setRenamingId(null);
    setRenameError(null);
  };

  useEffect(() => {
    setSort(loadStored<SortKey>(SORT_STORAGE_KEY, "name-asc"));
    setAutoReveal(loadStored<boolean>(AUTO_REVEAL_KEY, false));
  }, []);

  const sortMenuRef = useClickOutside<HTMLDivElement>(sortMenuOpen, () =>
    setSortMenuOpen(false),
  );

  const { folders, rootFiles } = useMemo(() => {
    const items = data ?? [];
    const foldersByPath: Record<string, FolderNode> = {};
    const rootFilesList: VaultItem[] = [];
    const rootFolders: FolderNode[] = [];

    // 1) Create a FolderNode for every folder.
    for (const item of items) {
      if (item.kind === "folder") {
        foldersByPath[item.path] = {
          path: item.path,
          name: item.name,
          item,
          folders: [],
          files: [],
        };
      }
    }
    // 2) Link folders to their parent folder, or push to root.
    for (const item of items) {
      if (item.kind !== "folder") continue;
      const node = foldersByPath[item.path];
      const parent = item.parent_path;
      if (parent && foldersByPath[parent]) {
        foldersByPath[parent].folders.push(node);
      } else {
        rootFolders.push(node);
      }
    }
    // 3) Assign files to their parent folder or root.
    for (const item of items) {
      if (item.kind === "folder") continue;
      const parent = item.parent_path;
      if (parent && foldersByPath[parent]) {
        foldersByPath[parent].files.push(item);
      } else if (!parent) {
        rootFilesList.push(item);
      }
    }
    // 4) Sort recursively (folders first, then files, both by the active sort).
    const sortNode = (node: FolderNode): void => {
      node.folders.sort((a, b) => compareItems(a.item, b.item, sort));
      node.files.sort((a, b) => compareItems(a, b, sort));
      for (const child of node.folders) sortNode(child);
    };
    rootFolders.sort((a, b) => compareItems(a.item, b.item, sort));
    for (const f of rootFolders) sortNode(f);
    rootFilesList.sort((a, b) => compareItems(a, b, sort));
    return { folders: rootFolders, rootFiles: rootFilesList };
  }, [data, sort]);

  useEffect(() => {
    if (!autoReveal || !data || activeItemId == null) return;
    const active = data.find((i) => i.id === activeItemId);
    if (!active) return;

    // Walk the full ancestor chain so deep notes aren't hidden behind a
    // collapsed grandparent. Each ancestor's parent_path takes us one level up.
    const byPath = new Map(data.map((item) => [item.path, item]));
    const ancestorPaths: string[] = [];
    let parentPath = active.parent_path;
    while (parentPath) {
      ancestorPaths.push(parentPath);
      parentPath = byPath.get(parentPath)?.parent_path ?? "";
    }

    setExpanded((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const path of ancestorPaths) {
        if (!next[path]) {
          next[path] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [autoReveal, activeItemId, data]);

  const toggleFolder = (path: string) =>
    setExpanded((prev) => ({ ...prev, [path]: !prev[path] }));

  // Latched expand-all mode. With folders, the icon is driven by whether
  // every folder is currently open. With no folders, the latch alone keeps
  // the icon flipping each click so the user still gets feedback that the
  // toolbar button responded (Obsidian behaves the same way — bug 15 in QA).
  const [allExpandedLatch, setAllExpandedLatch] = useState(false);
  const allExpanded =
    folders.length > 0
      ? folders.every((f) => expanded[f.path])
      : allExpandedLatch;
  const toggleAll = () => {
    const next = !allExpanded;
    setAllExpandedLatch(next);
    if (next) {
      const map: Record<string, boolean> = {};
      for (const f of folders) map[f.path] = true;
      setExpanded(map);
    } else {
      setExpanded({});
    }
  };

  const pickSort = (key: SortKey) => {
    setSort(key);
    storeValue(SORT_STORAGE_KEY, key);
    setSortMenuOpen(false);
  };

  const toggleAutoReveal = () => {
    const next = !autoReveal;
    setAutoReveal(next);
    storeValue(AUTO_REVEAL_KEY, next);
  };

  // Local wrapper around the shell-owned `onCreateItem`. Keeps:
  //   - the `creating` flag so the toolbar `+` buttons stay disabled while a
  //     create is in flight (prevents accidental double-clicks)
  //   - the parent-folder auto-expand side-effect so the new file is visible
  //     in the tree as soon as it lands.
  // The actual POST + SWR mutate + "open in new tab" routing all live in
  // ObsidianApp now — see `createItem(..., "new-tab")` there.
  const createItem = async (kind: VaultItem["kind"], parentPath = "") => {
    if (creating) return;
    setCreating(true);
    try {
      // Shell-owned create handles POST + SWR mutate + tab routing (see
      // ObsidianApp's `createItem` — folder context-menu creates use the
      // "none" open-mode so they don't steal the user's current tab).
      // Folder creates only: expand the parent so the new empty folder is
      // visible, then drop into rename mode for naming. Files in a folder
      // intentionally don't auto-expand or open (bugs 31 + 32 in QA).
      const created = await onCreateItem(kind, parentPath);
      if (kind === "folder") {
        if (parentPath) {
          setExpanded((prev) => ({ ...prev, [parentPath]: true }));
        }
        setRenamingId(created.id);
      }
    } finally {
      setCreating(false);
    }
  };

  // Build the context-menu items per target type.
  const ctxItems = useMemo<ContextMenuItem[]>(() => {
    if (!ctx) return [];
    if (ctx.kind === "empty") {
      return [
        { kind: "item", label: "New note", icon: SquarePen, onSelect: () => void createItem("markdown") },
        { kind: "item", label: "New folder", icon: FolderPlus, onSelect: () => void createItem("folder") },
        { kind: "item", label: "New canvas", icon: LayoutGrid, onSelect: () => void createItem("canvas") },
        { kind: "item", label: "New base", icon: LayoutDashboard, onSelect: () => void createItem("base") },
      ];
    }
    const copyToClipboard = (text: string) => {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        void navigator.clipboard.writeText(text);
      }
    };
    if (ctx.kind === "folder") {
      const item = ctx.item;
      const parent = item.path;
      return [
        { kind: "item", label: "New note", icon: SquarePen, onSelect: () => void createItem("markdown", parent) },
        { kind: "item", label: "New folder", icon: FolderPlus, onSelect: () => void createItem("folder", parent) },
        { kind: "item", label: "New canvas", icon: LayoutGrid, onSelect: () => void createItem("canvas", parent) },
        { kind: "item", label: "New base", icon: LayoutDashboard, onSelect: () => void createItem("base", parent) },
        { kind: "separator" },
        { kind: "item", label: "Duplicate", icon: FilePlus, onSelect: () => onDuplicate(item.id) },
        { kind: "item", label: "Move folder to...", icon: FolderInput, onSelect: () => onRequestMove(item.id) },
        {
          kind: "item",
          label: "Search in folder",
          icon: Search,
          // Pipes through the shared SearchPanel via a `path:` query — the
          // backend's path operator does substring matching against the
          // vault-relative path, which is exactly the scope we want.
          onSelect: () => onRequestSearch(`path:${item.path}`),
        },
        {
          kind: "item",
          label: bookmarkedItemIds.has(item.id) ? "Edit bookmark" : "Bookmark...",
          icon: Bookmark,
          onSelect: () => onRequestBookmark(item),
        },
        { kind: "separator" },
        {
          kind: "item",
          label: "Copy path",
          icon: Copy,
          disabled: true,
          submenu: [
            { kind: "item", label: "from vault folder", icon: Copy, onSelect: () => copyToClipboard(item.path) },
            { kind: "item", label: "from system root", icon: Copy, onSelect: () => copyToClipboard(`/vault/${item.path}`) },
          ],
        },
        { kind: "separator" },
        { kind: "item", label: "Show in system explorer", icon: ArrowUpRight, disabled: true },
        { kind: "separator" },
        { kind: "item", label: "Rename...", icon: Pencil, onSelect: () => setRenamingId(item.id) },
        { kind: "item", label: "Delete", icon: Trash2, danger: true, onSelect: () => onRequestDelete(item.id) },
      ];
    }
    // file row
    const fileItem = ctx.item;
    return [
      { kind: "item", label: "Open in new tab", icon: FilePlus, onSelect: () => onOpenInNewTab(fileItem.id) },
      { kind: "item", label: "Open to the right", icon: SplitSquareHorizontal, onSelect: () => onOpenToRight(fileItem.id) },
      { kind: "item", label: "Open in new window", icon: MonitorUp, onSelect: () => onOpenInNewWindow(fileItem.id) },
      { kind: "separator" },
      { kind: "item", label: "Duplicate", icon: FilePlus, onSelect: () => onDuplicate(fileItem.id) },
      { kind: "item", label: "Move file to...", icon: FolderInput, onSelect: () => onRequestMove(fileItem.id) },
      // Flip the bookmark label based on whether this item is already
      // bookmarked — the underlying handler is the same modal, which opens
      // in "edit" mode when an existing bookmark is detected.
      {
        kind: "item",
        label: bookmarkedItemIds.has(fileItem.id) ? "Edit bookmark" : "Bookmark...",
        icon: Bookmark,
        onSelect: () => onRequestBookmark(fileItem),
      },
      { kind: "separator" },
      {
        kind: "item",
        label: "Copy path",
        icon: Copy,
        disabled: true,
        submenu: [
          { kind: "item", label: "as Obsidian URL", icon: Copy, onSelect: () => copyToClipboard(`obsidian://open?vault=Obsidian%20Vault&file=${encodeURIComponent(fileItem.path)}`) },
          { kind: "item", label: "from vault folder", icon: Copy, onSelect: () => copyToClipboard(fileItem.path) },
          { kind: "item", label: "from system root", icon: Copy, onSelect: () => copyToClipboard(`/vault/${fileItem.path}`) },
        ],
      },
      { kind: "separator" },
      { kind: "item", label: "Open version history", icon: History, disabled: true },
      { kind: "separator" },
      { kind: "item", label: "Open in default app", icon: ExternalLink, disabled: true },
      { kind: "item", label: "Show in system explorer", icon: ArrowUpRight, disabled: true },
      { kind: "separator" },
      { kind: "item", label: "Rename...", icon: Pencil, onSelect: () => setRenamingId(fileItem.id) },
      { kind: "item", label: "Delete", icon: Trash2, danger: true, onSelect: () => onRequestDelete(fileItem.id) },
    ];
    // createItem is stable-ish; intentionally omit to avoid menu thrash.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx, onOpenInNewTab, onOpenToRight, onOpenInNewWindow, onDuplicate, onRequestMove, onRequestBookmark, onRequestDelete, onRequestSearch, bookmarkedItemIds]);

  const onContextEmpty = (e: React.MouseEvent) => {
    e.preventDefault();
    setCtx({ kind: "empty", x: e.clientX, y: e.clientY });
  };

  const onContextFile = (e: React.MouseEvent, item: VaultItem) => {
    e.preventDefault();
    e.stopPropagation();
    setCtx({ kind: "file", x: e.clientX, y: e.clientY, item });
  };

  const onContextFolder = (e: React.MouseEvent, item: VaultItem) => {
    e.preventDefault();
    e.stopPropagation();
    setCtx({ kind: "folder", x: e.clientX, y: e.clientY, item });
  };

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const element = e.currentTarget;
    const maxScroll = element.scrollHeight - element.clientHeight;
    const seventyFivePercentScroll = maxScroll * 0.75;

    if (element.scrollTop > seventyFivePercentScroll) {
      element.scrollTop = seventyFivePercentScroll;
    }
  };

  return (
    <>
      {/* Toolbar */}
      <div className="h-[42px] flex items-center justify-center gap-0.5 px-2 relative">
        <button
          className={toolbarBtn}
          aria-label="New note"
          title="New note"
          onClick={() => createItem("markdown")}
          disabled={creating}
        >
          <SquarePen className="w-[18px] h-[18px]" strokeWidth={1.5} />
        </button>
        <button
          className={toolbarBtn}
          aria-label="New folder"
          title="New folder"
          onClick={() => createItem("folder")}
          disabled={creating}
        >
          <FolderPlus className="w-[18px] h-[18px]" strokeWidth={1.5} />
        </button>
        <div className="relative" ref={sortMenuRef}>
          <button
            className={sortMenuOpen ? toolbarBtnActive : toolbarBtn}
            aria-label="Change sort order"
            title="Change sort order"
            onClick={() => setSortMenuOpen((v) => !v)}
          >
            <ArrowUpNarrowWide className="w-[18px] h-[18px]" strokeWidth={1.5} />
          </button>
          {sortMenuOpen ? (
            <div className="absolute z-20 left-1/2 -translate-x-1/2 top-full mt-1 w-[220px] rounded-md bg-obs-bgAlt border border-black/40 shadow-lg py-1 text-[12.5px]">
              {SORT_OPTIONS.map((opt, idx) => (
                <button
                  key={opt.key}
                  onClick={() => pickSort(opt.key)}
                  className={`w-full flex items-center pl-2 pr-3 py-1.5 text-left hover:bg-white/[0.04] ${
                    sort === opt.key ? "text-obs-textNormal" : "text-obs-textMuted"
                  } ${idx === 1 || idx === 3 ? "border-b border-white/[0.06] mb-1 pb-1.5" : ""}`}
                >
                  <span className="w-4 h-4 mr-1 flex items-center justify-center">
                    {sort === opt.key ? (
                      <Check className="w-3.5 h-3.5" strokeWidth={2} />
                    ) : null}
                  </span>
                  {opt.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <button
          className={autoReveal ? toolbarBtnActive : toolbarBtn}
          aria-label="Auto-reveal current file"
          title="Auto-reveal current file"
          onClick={toggleAutoReveal}
        >
          <PanelTopOpen className="w-[18px] h-[18px]" strokeWidth={1.5} />
        </button>
        <button
          className={toolbarBtn}
          aria-label={allExpanded ? "Collapse all" : "Expand all"}
          title={allExpanded ? "Collapse all" : "Expand all"}
          onClick={toggleAll}
        >
          {allExpanded ? (
            <ChevronsDownUp className="w-[18px] h-[18px]" strokeWidth={1.5} />
          ) : (
            <ChevronsUpDown className="w-[18px] h-[18px]" strokeWidth={1.5} />
          )}
        </button>
      </div>

      {/* File list (right-click on empty area shows the create-* menu).
          Doubles as the drop target for "drag a row out to vault root" —
          dropping anywhere not over a folder moves the item to `parent_path=""`. */}
      <div
        className="flex-1 overflow-y-auto px-1 py-1"
        onScroll={handleScroll}
        onContextMenu={onContextEmpty}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("application/x-vault-item")) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
          }
        }}
        onDrop={(e) => {
          const raw = e.dataTransfer.getData("application/x-vault-item");
          if (!raw) return;
          e.preventDefault();
          const itemId = Number(raw);
          if (!Number.isFinite(itemId)) return;
          requestMove(itemId, "");
        }}
      >
        {isLoading ? (
          <div className="px-3 py-2 text-[12.5px] text-obs-textFaint">Loading…</div>
        ) : error ? (
          <div className="px-3 py-2 text-[12.5px] text-obs-red">
            Failed to load files.
          </div>
        ) : folders.length === 0 && rootFiles.length === 0 ? (
          <div className="px-3 py-6 text-[12.5px] text-obs-textFaint text-center">
            No files yet.
            <br />
            Click <span className="text-obs-textMuted">+ note</span> to create one.
          </div>
        ) : (
          <>
            {folders.map((folder) => (
              <FolderTree
                key={folder.path}
                node={folder}
                depth={0}
                expanded={expanded}
                onToggle={toggleFolder}
                activeItemId={activeItemId}
                onSelectItem={onSelectItem}
                onContextFile={onContextFile}
                onContextFolder={onContextFolder}
                renamingId={renamingId}
                renameError={renameError}
                renameInputResetKey={renameInputResetKey}
                onRenameInputChange={onRenameInputChange}
                onCommitRename={(id, name) => void commitInlineRename(id, name)}
                onCancelRename={cancelInlineRename}
                onMoveItem={requestMove}
                revealedPath={revealedPath}
                canvasSelectedPath={canvasSelectedPath}
              />
            ))}
            {rootFiles.map((file) => (
              <FileRow
                key={file.id}
                item={file}
                depth={0}
                active={
                  // When a canvas card is currently selected, the
                  // sidebar highlights ONLY that card's file — not the
                  // canvas tab itself. Without this gate, both the
                  // canvas file (activeItemId match) and the embedded
                  // card's file (canvasSelectedPath match) would render
                  // active and the sidebar would show two highlights.
                  canvasSelectedPath != null
                    ? canvasSelectedPath === file.path
                    : activeItemId === file.id
                }
                onSelect={onSelectItem}
                onContextMenu={onContextFile}
                renaming={renamingId === file.id}
                renameError={renamingId === file.id ? renameError : null}
                renameInputResetKey={renameInputResetKey}
                onRenameInputChange={onRenameInputChange}
                onCommitRename={(name) => void commitInlineRename(file.id, name)}
                onCancelRename={cancelInlineRename}
              />
            ))}
          </>
        )}
      </div>

      <ContextMenu
        open={ctx !== null}
        x={ctx?.x ?? 0}
        y={ctx?.y ?? 0}
        items={ctxItems}
        onClose={() => setCtx(null)}
        width={ctx?.kind === "empty" ? 200 : 240}
        // File + folder right-click menus render without leading icons to
        // match Obsidian. The "empty area" menu keeps icons because it's the
        // create-new menu and benefits from quick visual scanning.
        hideIcons={ctx?.kind === "file" || ctx?.kind === "folder"}
      />

      <UpdateLinksDialog
        open={pendingMove !== null}
        linkCount={pendingMove?.linkCount ?? 0}
        fileCount={pendingMove?.fileCount ?? 0}
        onClose={() => setPendingMove(null)}
        onChoose={resolvePendingMove}
      />
    </>
  );
}

type RowProps = {
  item: VaultItem;
  depth: number;
  active: boolean;
  onSelect: (id: number) => void;
  onContextMenu: (e: React.MouseEvent, item: VaultItem) => void;
  renaming: boolean;
  renameError: string | null;
  renameInputResetKey: number;
  onRenameInputChange: (id: number, value: string) => void;
  onCommitRename: (name: string) => void;
  onCancelRename: () => void;
};

/**
 * Inline rename input for FileList rows. Owns the draft state so the live
 * forbidden-character popover can fire on every keystroke instead of only on
 * commit — matches the RenameDialog / EditableHeading behavior so all rename
 * surfaces feel identical.
 *
 * Enter / blur commit IFF the draft is valid. Pressing Enter on an invalid
 * draft (e.g. contains `/`) is ignored so the popover stays visible and the
 * caret stays in the input. Blur with an invalid draft cancels — same as
 * Escape, the parent row re-renders in display mode showing the original
 * name.
 */
type RenameInputCellProps = {
  initialValue: string;
  /** "stem" = select just the basename (drop the extension) on focus, used
   *  for files with `.md` / `.canvas` / `.base`. "full" selects everything,
   *  used for folders (no extension). */
  selectMode: "stem" | "full";
  inputClassName: string;
  onCommit: (name: string) => void;
  onCancel: () => void;
};

function RenameInputCell({
  initialValue,
  selectMode,
  inputClassName,
  onCommit,
  onCancel,
}: RenameInputCellProps) {
  const [draft, setDraft] = useState(initialValue);
  const localError = validateFileName(draft);

  // Input ref + computed popover anchor — the popover is portaled to
  // `document.body` so it escapes the sidebar's `overflow-y-auto`. Without
  // the portal the popover gets clipped to the sidebar's right edge as soon
  // as it's wider than the input column (which is always, since the message
  // is ~50 chars long and the column is ~240px).
  const inputRef = useRef<HTMLInputElement>(null);
  const [anchor, setAnchor] = useState<{ left: number; top: number } | null>(
    null,
  );

  // Recompute the popover anchor whenever the error appears OR the layout
  // could have shifted (file list scroll, window resize). `useLayoutEffect`
  // so the position is set in the same frame the popover paints — using a
  // post-paint effect causes a 1-frame flicker at the wrong position.
  useLayoutEffect(() => {
    if (!localError) {
      setAnchor(null);
      return;
    }
    const update = () => {
      const el = inputRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setAnchor({
        // Anchor to the input's LEFT edge (not center) so the popover always
        // extends to the right and never gets clipped by the sidebar's left
        // boundary or the screen edge. The input column is too narrow for a
        // centered ~340px popover to fit either way.
        left: rect.left,
        // 8px gap below the input's bottom edge (matches `mt-2`).
        top: rect.bottom + 8,
      });
    };
    update();
    // Track scroll on every ancestor (`capture: true`) so scrolling the file
    // list moves the popover with the input. Plain `addEventListener` only
    // catches window scroll, which isn't what's actually moving the input.
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [localError]);

  const tryCommit = () => {
    if (localError) {
      // Invalid input on blur → cancel (revert). Without this the row would
      // stay in edit mode forever once focus moves away because Enter is
      // gated on validity.
      onCancel();
      return;
    }
    onCommit(draft);
  };

  return (
    <>
      <input
        ref={inputRef}
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => {
          if (selectMode === "stem") {
            const dot = e.currentTarget.value.lastIndexOf(".");
            if (dot > 0) e.currentTarget.setSelectionRange(0, dot);
            else e.currentTarget.select();
          } else {
            e.currentTarget.select();
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (!draft.trim()) {
              // Empty → revert (cancel the rename). The popover was already
              // up because on-change validation flagged the empty draft;
              // pressing Enter accepts that "back out" rather than leaving
              // the row stuck in edit mode. Matches RenameDialog's behavior
              // for the same case.
              onCancel();
            } else if (!localError) {
              onCommit(draft);
            }
            // Other validation errors (forbidden chars, length) → swallow
            // Enter; popover stays, caret stays so the user can fix it.
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
        onBlur={tryCommit}
        aria-invalid={localError != null}
        maxLength={MAX_VAULT_NAME_LENGTH}
        className={inputClassName}
      />
      {/* Coral popover portaled to body so the sidebar's clip can't crop it.
          Fixed positioning anchored to the input's `getBoundingClientRect`,
          updated on scroll / resize via the useLayoutEffect above. */}
      {localError && anchor && typeof document !== "undefined"
        ? createPortal(
            <div
              role="alert"
              style={{
                position: "fixed",
                left: anchor.left,
                top: anchor.top,
                zIndex: 100,
                pointerEvents: "none",
              }}
              className="select-none"
            >
              {/* Arrow now points up at the LEFT edge of the popover (above
                  the input's left edge), not the center. Matches the new
                  left-anchored positioning. */}
              <div className="bg-[#ff5b5b] text-white text-[12.5px] font-semibold px-3 py-1.5 rounded-md shadow-md whitespace-nowrap relative before:content-[''] before:absolute before:left-3 before:-top-1 before:w-2.5 before:h-2.5 before:rotate-45 before:bg-[#ff5b5b]">
                {localError}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function FileRow({
  item,
  depth,
  active,
  onSelect,
  onContextMenu,
  renaming,
  renameError,
  renameInputResetKey,
  onRenameInputChange,
  onCommitRename,
  onCancelRename,
}: RowProps) {
  const badge = kindBadge(item.kind);
  // Only markdown rows get a hover preview — folders, canvases, and bases
  // don't have a parseable body. Enabled flag short-circuits the hook so
  // hovering a folder is a no-op.
  const previewProps = usePreviewTrigger({
    context: "files",
    itemId: item.id,
    enabled: item.kind === "markdown",
  });
  if (renaming) {
    return (
      <div
        style={{ paddingLeft: `${12 + depth * 14}px` }}
        className="w-full pr-3 py-[3px]"
        onContextMenu={(e) => onContextMenu(e, item)}
      >
        <RenameInputCell
          initialValue={item.name}
          selectMode="stem"
          inputClassName="w-full bg-obs-bg border border-obs-accent rounded outline-none px-2 py-[2px] text-[13px] text-obs-textNormal"
          onCommit={onCommitRename}
          onCancel={onCancelRename}
        />
        {renameError ? <RenameErrorCallout message={renameError} /> : null}
      </div>
    );
  }
  return (
    <button
      onClick={() => onSelect(item.id)}
      onContextMenu={(e) => onContextMenu(e, item)}
      // Drag is intentionally disabled per spec — file rows can't be
      // dragged anywhere on screen. Selection / opening still works via
      // click; folder moves go through the right-click "Move file to…"
      // dialog instead of drag-and-drop.
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      {...previewProps}
      style={{ paddingLeft: `${12 + depth * 14}px` }}
      className={`w-full flex items-center justify-between pr-3 py-[5px] rounded text-[13px] text-left ${
        active
          ? "bg-white/[0.067] text-obs-textNormal"
          : "text-obs-textMuted hover:bg-white/[0.04]"
      }`}
    >
      <span className="truncate">{item.name}</span>
      {badge ? (
        <span className="ml-2 text-[9.5px] tracking-[0.06em] font-semibold text-obs-textFaint">
          {badge}
        </span>
      ) : null}
    </button>
  );
}

type FolderTreeProps = {
  node: FolderNode;
  depth: number;
  expanded: Record<string, boolean>;
  onToggle: (path: string) => void;
  activeItemId: number | null;
  onSelectItem: (id: number) => void;
  onContextFile: (e: React.MouseEvent, item: VaultItem) => void;
  onContextFolder: (e: React.MouseEvent, item: VaultItem) => void;
  renamingId: number | null;
  renameError: string | null;
  renameInputResetKey: number;
  onRenameInputChange: (id: number, value: string) => void;
  onCommitRename: (id: number, name: string) => void;
  onCancelRename: () => void;
  onMoveItem: (itemId: number, targetParentPath: string) => Promise<void> | void;
  /** Path of the folder just revealed via `obs:reveal-in-files`. The
   *  matching row gets a transient `obs-reveal-blink` class so the user
   *  can see where they landed after the panel switch. */
  revealedPath?: string | null;
  /** Path of the file currently selected on an active canvas. Rows
   *  matching this path render in the same `active` highlight state
   *  as the workspace's `activeItemId`. Forwarded down recursively. */
  canvasSelectedPath?: string | null;
};

function FolderTree({
  node,
  depth,
  expanded,
  onToggle,
  activeItemId,
  onSelectItem,
  onContextFile,
  onContextFolder,
  renamingId,
  renameError,
  renameInputResetKey,
  onRenameInputChange,
  onCommitRename,
  onCancelRename,
  onMoveItem,
  revealedPath,
  canvasSelectedPath,
}: FolderTreeProps) {
  const isOpen = !!expanded[node.path];
  const renaming = renamingId === node.item.id;
  const [dragOver, setDragOver] = useState(false);
  // Common drag-event helpers. The folder row is BOTH a draggable (so the
  // user can move a sub-folder into another folder) and a drop target (a
  // folder is the natural destination). We stop propagation on drop so a
  // nested folder doesn't double-fire the ancestor's drop handler.
  const onFolderDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("application/x-vault-item")) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    setDragOver(true);
  };
  const onFolderDragLeave = () => setDragOver(false);
  const onFolderDrop = (e: React.DragEvent) => {
    const raw = e.dataTransfer.getData("application/x-vault-item");
    setDragOver(false);
    if (!raw) return;
    e.preventDefault();
    e.stopPropagation();
    const itemId = Number(raw);
    if (!Number.isFinite(itemId) || itemId === node.item.id) return;
    void onMoveItem(itemId, node.path);
  };
  const onFolderDragStart = (e: React.DragEvent) => {
    e.dataTransfer.setData("application/x-vault-item", String(node.item.id));
    e.dataTransfer.effectAllowed = "move";
  };
  return (
    <div
      onDragOver={onFolderDragOver}
      onDragLeave={onFolderDragLeave}
      onDrop={onFolderDrop}
    >
      {renaming ? (
        <div
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          className="w-full pr-2 py-[3px]"
          onContextMenu={(e) => onContextFolder(e, node.item)}
        >
          {/* Flex wrapper around chevron + input — without it the
              parent (no `flex`) lays chevron and input on separate
              lines, which was the QA round-2 bug 14 symptom. The input
              itself is portaled through `RenameInputCell` so its
              validation popover escapes the sidebar's overflow. */}
          <div className="flex flex-nowrap items-center gap-1 w-full">
            <ChevronRight
              className={`w-3 h-3 shrink-0 transition-transform ${isOpen ? "rotate-90" : ""}`}
              strokeWidth={2}
            />
            <RenameInputCell
              initialValue={node.name}
              selectMode="full"
              inputClassName="flex-1 min-w-0 box-border w-full bg-obs-bg border border-obs-accent rounded outline-none px-2 py-[2px] text-[13px] text-obs-textNormal"
              onCommit={(name) => onCommitRename(node.item.id, name)}
              onCancel={onCancelRename}
            />
          </div>
        </div>
      ) : (
        <button
          ref={(el) => {
            if (el && revealedPath === node.path) {
              // Scroll the revealed folder into view so it's not buried
              // off-screen after the expand cascade.
              el.scrollIntoView({ block: "nearest", behavior: "smooth" });
            }
          }}
          onClick={() => onToggle(node.path)}
          onContextMenu={(e) => onContextFolder(e, node.item)}
          // Drag is intentionally disabled per spec; folder reorganisation
          // happens through the "Move folder to…" right-click action.
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          className={`w-full flex items-center gap-1 pr-2 py-[5px] rounded text-[13px] text-left text-obs-textMuted hover:bg-white/[0.04] ${
            dragOver ? "bg-obs-accent/20 ring-1 ring-obs-accent/40" : ""
          } ${revealedPath === node.path ? "obs-reveal-blink" : ""}`}
        >
          <ChevronRight
            className={`w-3 h-3 transition-transform ${isOpen ? "rotate-90" : ""}`}
            strokeWidth={2}
          />
          <span className="truncate">{node.name}</span>
        </button>
      )}
      {isOpen ? (
        <>
          {node.folders.map((sub) => (
            <FolderTree
              key={sub.path}
              node={sub}
              depth={depth + 1}
              expanded={expanded}
              onToggle={onToggle}
              activeItemId={activeItemId}
              onSelectItem={onSelectItem}
              onContextFile={onContextFile}
              onContextFolder={onContextFolder}
              renamingId={renamingId}
              renameError={renameError}
              renameInputResetKey={renameInputResetKey}
              onRenameInputChange={onRenameInputChange}
              onCommitRename={onCommitRename}
              onCancelRename={onCancelRename}
              onMoveItem={onMoveItem}
              revealedPath={revealedPath}
              canvasSelectedPath={canvasSelectedPath}
            />
          ))}
          {node.files.map((file) => (
            <FileRow
              key={file.id}
              item={file}
              depth={depth + 1}
              active={
                // See root-level FileRow above for rationale: when a
                // canvas card is selected, only the card's file lights
                // up — the canvas tab itself does not.
                canvasSelectedPath != null
                  ? canvasSelectedPath === file.path
                  : activeItemId === file.id
              }
              onSelect={onSelectItem}
              onContextMenu={onContextFile}
              renaming={renamingId === file.id}
              renameError={renamingId === file.id ? renameError : null}
              renameInputResetKey={renameInputResetKey}
              onRenameInputChange={onRenameInputChange}
              onCommitRename={(name) => onCommitRename(file.id, name)}
              onCancelRename={onCancelRename}
            />
          ))}
        </>
      ) : null}
    </div>
  );
}

// Coral callout tucked beneath the rename input with an up-pointing arrow.
// Matches the styling used by RenameDialog so inline and dialog renames feel
// like the same control. Centered horizontally under the input.
function RenameErrorCallout({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="relative mx-auto mt-2 w-fit max-w-[90%] px-3 py-1.5 rounded-md bg-[#ff5b5b] text-white text-[12px] font-semibold text-center shadow-md before:content-[''] before:absolute before:left-1/2 before:-top-1 before:-translate-x-1/2 before:w-2.5 before:h-2.5 before:rotate-45 before:bg-[#ff5b5b]"
    >
      {message}
    </div>
  );
}
