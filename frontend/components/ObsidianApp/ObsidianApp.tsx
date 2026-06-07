"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { TitleBar } from "./TitleBar";
import { ActivityBar, type RibbonAction } from "./ActivityBar";
import { LeftSidebar } from "./LeftSidebar";
import { RightSidebar } from "./RightSidebar";
import { LeafContent } from "./LeafContent";
import { WorkspaceStatusBar } from "./WorkspaceStatusBar";
import { BookmarkModal } from "./BookmarkModal";
import { BookmarkTabsModal, type BookmarkTabEntry } from "./BookmarkTabsModal";
import { QuickSwitcherModal } from "./QuickSwitcherModal";
import {
  CommandPaletteModal,
  type PaletteCommand,
} from "./CommandPaletteModal";
import { ApiError, fetcher, mutationFetcher } from "@/lib/fetcher";
import { useAppearance } from "@/hooks/useAppearance";
import { useDailyNotesSettings } from "@/hooks/useDailyNotesSettings";
import { useEditorSettings } from "@/hooks/useEditorSettings";
import { useFilesAndLinksSettings } from "@/hooks/useFilesAndLinksSettings";
import {
  GENERAL_SETTINGS_ENDPOINT,
  useGeneralSettings,
} from "@/hooks/useGeneralSettings";
import { useGlobalHotkeys } from "@/hooks/useGlobalHotkeys";
import { HotkeyBindingsProvider } from "@/hooks/useHotkeyBindings";
import { BacklinksInDocumentProvider } from "./BacklinksInDocument";
import { EditorTabModeProvider } from "./EditorTabMode";
import { HoverPreviewProvider } from "./HoverPreview";
import { formatDate } from "@/lib/formatDate";
import { dispatchNotice } from "@/lib/notice";
import {
  NAME_TOO_LONG_MESSAGE,
  isVaultNameTooLong,
} from "@/lib/vaultName";
import { postNoteSync, subscribeNoteSync } from "@/lib/noteSync";
import { NoticeOverlay } from "./NoticeOverlay";
import { PaneRenderer } from "./PaneRenderer";
import { TabStrip } from "./TabStrip";
import {
  collectLeaves,
  countSplitsByDirection,
  findLeaf,
  type Leaf,
  newPaneId,
  type PaneNode,
  removeLeaf,
  replaceLeaf,
  updateLeaf,
} from "./paneTree";

// Hard cap on the number of "Split right" actions the workspace will accept.
// Beyond 6, every column shrinks below the editor's minimum usable width and
// the chrome stops fitting. Real Obsidian's behaviour is the same on a stock
// macOS window. See QA bug 12. Split down is uncapped — vertical real-estate
// is comfortable for more rows (QA bug 13).
const MAX_VERTICAL_SPLITS = 6;
import { DeleteFileDialog } from "./DeleteFileDialog";
import { MergeFileModal } from "./MergeFileModal";
import { MergeFileDialog } from "./MergeFileDialog";
import { MoveFileModal } from "./MoveFileModal";
import { RenameDialog } from "./RenameDialog";
import { SettingsModal } from "../SettingsModal";
import type {
  BookmarkGroup,
  BookmarksResponse,
  RightPanelKey,
  Tab,
  TabHistoryEntry,
  VaultItem,
} from "./types";

export type LeftPanelKey = "files" | "search" | "bookmarks";

const DEFAULT_RIBBON_VISIBLE: Record<RibbonAction, boolean> = {
  switcher: true,
  graph: true,
  canvas: true,
  daily: true,
  template: true,
  command: true,
  base: true,
};

/**
 * Outer shell: provides the hotkey-bindings context so:
 *   - `useGlobalHotkeys` inside `ObsidianAppInner` can read live bindings
 *   - the Hotkeys settings page can edit and persist them
 *
 * The inner component does all the work; this wrapper only mounts the
 * context provider.
 */
export function ObsidianApp() {
  return (
    <HotkeyBindingsProvider>
      <HoverPreviewProvider>
        <BacklinksInDocumentProvider>
          <EditorTabModeProvider>
            <ObsidianAppInner />
          </EditorTabModeProvider>
        </BacklinksInDocumentProvider>
      </HoverPreviewProvider>
    </HotkeyBindingsProvider>
  );
}

function ObsidianAppInner() {
  // useAppearance has two responsibilities:
  //   1. Returns the live Appearance settings for use in JSX (zoom, ribbon,
  //      tab title bar visibility, quick-font-adjust flag).
  //   2. Has a side effect — applies `data-theme` + `--obs-accent` to <html>
  //      whenever the settings change. Just mounting the hook activates it,
  //      so themes + accent color now work app-wide.
  const { data: appearance, mutate: mutateAppearance } = useAppearance();
  const showRibbonSetting = appearance?.show_ribbon ?? true;
  const showTabTitleBar = appearance?.show_tab_title_bar ?? true;
  const zoomLevel = appearance?.zoom_level ?? 100;
  const quickFontAdjust = appearance?.quick_font_size_adjustment ?? false;
  // Clamp to the same range the slider enforces (50–200). The backend
  // schema also caps at 300, but the slider's max is 200 — without a clamp
  // here, a value of 0 (stored from a broken migration or hand-edit) would
  // divide-by-zero the width/height compensation below.
  const zoomFactor = Math.max(0.5, Math.min(2, (zoomLevel || 100) / 100));
  // Editor → "Always focus new tabs" controls whether `openInNewTab` makes
  // the freshly-created tab the active one. Default-true matches the
  // backend default and Obsidian's out-of-the-box behavior.
  const { data: editorSettingsApp } = useEditorSettings();
  const alwaysFocusNewTabs = editorSettingsApp?.always_focus_new_tabs ?? true;

  // General settings hold the "Don't ask again" delete-confirm preference
  // (replaces the previous `obs:skipDeleteConfirm` localStorage flag). SWR
  // cache is shared with the Settings modal so both surfaces stay in sync.
  const { data: generalSettings, mutate: mutateGeneralSettings } =
    useGeneralSettings();
  const skipDeleteConfirm = generalSettings?.skip_delete_confirm ?? false;

  const [activePanel, setActivePanel] = useState<LeftPanelKey>("files");
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [leftSidebarWidth, setLeftSidebarWidth] = useState(260);
  const [rightCollapsed, setRightCollapsed] = useState(true);
  // Pane tree state. Each leaf carries its own `tabs[]` + `activeTabId`;
  // the shell tracks a single `focusedLeafId` so menus/hotkeys route to the
  // leaf the user last clicked into. `tabs`/`activeTabId` below are DERIVED
  // from the focused leaf, so TitleBar + every existing consumer continues
  // to read them as a plain Tab[]/number pair.
  const [root, setRoot] = useState<PaneNode>(() => ({
    type: "leaf",
    id: newPaneId(),
    tabs: [{ id: 1, itemId: null }],
    activeTabId: 1,
  }));
  const [focusedLeafId, setFocusedLeafId] = useState<string>(() =>
    root.type === "leaf" ? root.id : "",
  );
  const focusedLeaf = useMemo(
    () => findLeaf(root, focusedLeafId),
    [root, focusedLeafId],
  );
  const tabs: Tab[] = focusedLeaf?.tabs ?? [];
  const activeTabId = focusedLeaf?.activeTabId ?? 0;
  // `stacked` is per-leaf now (stored on Leaf nodes). The window-level
  // dropdown and command palette toggle stacking on the *focused* leaf only;
  // sibling panes keep whatever state they had. Derived from the focused leaf
  // so the toggle label ("Stack tabs" vs "Unstack tabs") stays accurate.
  const stacked = focusedLeaf?.stacked ?? false;
  const toggleFocusedLeafStacked = useCallback(() => {
    setRoot((prev) =>
      updateLeaf(prev, focusedLeafId, (l) => ({
        ...l,
        stacked: !(l.stacked ?? false),
      })),
    );
  }, [focusedLeafId]);
  const [rightPanel, setRightPanel] = useState<RightPanelKey>("backlinks");
  const [bookmarkTabsOpen, setBookmarkTabsOpen] = useState(false);
  const [quickSwitcherOpen, setQuickSwitcherOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Local "Show ribbon" toggle. Initialized from the persisted setting; once
  // the setting loads, we sync the local state so palette toggles still work
  // while persistence is honored.
  const [ribbonShown, setRibbonShown] = useState(true);
  useEffect(() => {
    setRibbonShown(showRibbonSetting);
  }, [showRibbonSetting]);

  // Quick font-size adjustment via Ctrl/Cmd + wheel. Persists to Appearance
  // settings so the change survives a reload. Only active when the user
  // enabled the toggle in settings.
  useEffect(() => {
    if (!quickFontAdjust) return;
    if (typeof window === "undefined") return;
    const handler = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const direction = e.deltaY > 0 ? -1 : 1;
      const current = appearance?.font_size ?? 16;
      const next = Math.max(8, Math.min(48, current + direction));
      if (next === current) return;
      void mutateAppearance(
        async () =>
          mutationFetcher(
            "/api/settings/appearance",
            { arg: { font_size: next } },
            "PATCH",
          ),
        {
          optimisticData: appearance
            ? { ...appearance, font_size: next }
            : undefined,
          revalidate: false,
          rollbackOnError: true,
        },
      );
    };
    window.addEventListener("wheel", handler, { passive: false });
    return () => window.removeEventListener("wheel", handler);
  }, [quickFontAdjust, appearance, mutateAppearance]);
  // `nonce` lets us re-apply the same value back-to-back (e.g. clicking the
  // same tag twice still drives SearchPanel to reset its query).
  const [searchRequest, setSearchRequest] = useState<{
    value: string;
    nonce: number;
  } | null>(null);
  const searchNonceRef = useRef(0);

  const requestSearch = useCallback((value: string) => {
    searchNonceRef.current += 1;
    setSearchRequest({ value, nonce: searchNonceRef.current });
    setLeftCollapsed(false);
    setActivePanel("search");
  }, []);

  // Inline `#tag` chips in note bodies (reading-mode + live-preview) dispatch
  // `obs:tag-click` on `window`. Route the click to the search panel using
  // the same query format the right-sidebar TagsPanel uses.
  useEffect(() => {
    function onTagClick(e: Event) {
      const detail = (e as CustomEvent<{ tag?: string }>).detail;
      const tag = detail?.tag;
      if (typeof tag === "string" && tag) requestSearch(`tag:#${tag}`);
    }
    window.addEventListener("obs:tag-click", onTagClick);
    return () => window.removeEventListener("obs:tag-click", onTagClick);
  }, [requestSearch]);

  // `obs:reveal-in-files` is dispatched by folder bookmarks (and the canvas
  // file-node menu) when the user asks to jump into the file explorer at a
  // specific path. We own the panel-switch + uncollapse step here; the
  // FileList component listens for the same event to expand ancestors and
  // scroll the row into view.
  //
  // FileList is conditionally mounted — only when the Files panel is the
  // active left-side panel. If the user is on Bookmarks/Search when the
  // event fires, FileList isn't mounted yet, so its own listener misses
  // the original dispatch. After we switch panels (which mounts FileList
  // on the next render), we re-dispatch on the following microtask so the
  // now-mounted listener catches up. The `relaying` closure flag stops
  // our own re-dispatch from re-entering this handler.
  useEffect(() => {
    let relaying = false;
    function onRevealInFiles(e: Event) {
      if (relaying) return;
      setLeftCollapsed(false);
      setActivePanel("files");
      const detail = (e as CustomEvent).detail;
      relaying = true;
      queueMicrotask(() => {
        window.dispatchEvent(
          new CustomEvent("obs:reveal-in-files", { detail }),
        );
        relaying = false;
      });
    }
    window.addEventListener("obs:reveal-in-files", onRevealInFiles);
    return () => window.removeEventListener("obs:reveal-in-files", onRevealInFiles);
  }, []);
  const [ribbonVisible, setRibbonVisible] = useState<Record<RibbonAction, boolean>>(
    DEFAULT_RIBBON_VISIBLE,
  );
  const nextIdRef = useRef(2);
  // Closed-tab LIFO — feeds workspace:undo-close-pane (Ctrl+Shift+T).
  const closedItemIdsRef = useRef<number[]>([]);
  // Per-app navigation history — feeds app:go-back / app:go-forward.
  // We record every itemId open transition; back/forward move the cursor
  // without recording (skipRecordRef gates that).
  const historyRef = useRef<number[]>([]);
  const historyIdxRef = useRef<number>(-1);
  const skipRecordRef = useRef<boolean>(false);
  const resizingRef = useRef<boolean>(false);
  const startXRef = useRef<number>(0);
  const startWidthRef = useRef<number>(0);

  // Handle sidebar resize drag
  const handleResizeMouseDown = (e: React.MouseEvent) => {
    resizingRef.current = true;
    startXRef.current = e.clientX;
    startWidthRef.current = leftSidebarWidth;
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!resizingRef.current) return;
      const delta = e.clientX - startXRef.current;
      const maxWidth = Math.floor(window.innerWidth * 0.65);
      const newWidth = Math.max(180, Math.min(maxWidth, startWidthRef.current + delta));
      setLeftSidebarWidth(newWidth);
    };

    const handleMouseUp = () => {
      resizingRef.current = false;
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, []);

  const { data: bookmarksData } = useSWR<BookmarksResponse>("/api/bookmarks", fetcher);
  const { data: items } = useSWR<VaultItem[]>("/api/vault/items", fetcher);
  const { mutate } = useSWRConfig();
  const bookmarkGroups: BookmarkGroup[] = bookmarksData?.groups ?? [];

  // Fresh-vault bootstrap: CreateVaultPanel fires `obs:vault-just-created`
  // after creating + activating a new vault. We hold the id here until the
  // items SWR cache catches up with the new vault's contents (specifically
  // the seeded Welcome.md), then construct a Welcome + Graph view split so
  // the layout matches Obsidian's out-of-the-box first-open behavior.
  const freshVaultPendingRef = useRef<boolean>(false);
  useEffect(() => {
    const handler = (_e: Event) => {
      freshVaultPendingRef.current = true;
    };
    window.addEventListener("obs:vault-just-created", handler);
    return () => window.removeEventListener("obs:vault-just-created", handler);
  }, []);

  const nextId = () => {
    const id = nextIdRef.current;
    nextIdRef.current += 1;
    return id;
  };

  // When the items cache finishes catching up with the freshly-created vault,
  // replace the workspace with a Welcome.md leaf + a Graph view leaf split
  // vertically (matches Obsidian's fresh-vault layout). The flag is consumed
  // exactly once so subsequent vault switches don't clobber the user's layout.
  useEffect(() => {
    if (!freshVaultPendingRef.current) return;
    if (!items) return;
    const welcome = items.find(
      (it) => it.name === "Welcome" && it.kind === "markdown",
    );
    if (!welcome) return;
    freshVaultPendingRef.current = false;
    const welcomeTabId = nextIdRef.current++;
    const graphTabId = nextIdRef.current++;
    const welcomeLeaf: Leaf = {
      type: "leaf",
      id: newPaneId(),
      tabs: [
        {
          id: welcomeTabId,
          itemId: welcome.id,
          kind: "vault",
          history: [{ kind: "vault", itemId: welcome.id }],
          historyIndex: 0,
        },
      ],
      activeTabId: welcomeTabId,
    };
    const graphLeaf: Leaf = {
      type: "leaf",
      id: newPaneId(),
      tabs: [
        {
          id: graphTabId,
          itemId: null,
          kind: "graph",
          history: [{ kind: "graph", itemId: null }],
          historyIndex: 0,
        },
      ],
      activeTabId: graphTabId,
    };
    const split: PaneNode = {
      type: "split",
      id: newPaneId(),
      direction: "vertical",
      children: [welcomeLeaf, graphLeaf],
    };
    setRoot(split);
    setFocusedLeafId(welcomeLeaf.id);
  }, [items]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? null,
    [tabs, activeTabId],
  );
  const activeItemId = activeTab?.itemId ?? null;

  // Per-tab navigation history. Each Tab carries a `history` array of
  // {kind, itemId} entries plus a `historyIndex` pointing at the current one.
  // navBack/navForward walk that index; pushTabState records a new entry,
  // truncating any forward branches past the cursor.
  const findTabAcrossLeaves = (
    rootNode: PaneNode,
    tabId: number,
  ): { leafId: string; tab: Tab } | null => {
    for (const leaf of collectLeaves(rootNode)) {
      const tab = leaf.tabs.find((t) => t.id === tabId);
      if (tab) return { leafId: leaf.id, tab };
    }
    return null;
  };

  const pushTabState = useCallback(
    (tabId: number, entry: TabHistoryEntry) => {
      setRoot((prevRoot) => {
        const hit = findTabAcrossLeaves(prevRoot, tabId);
        if (!hit) return prevRoot;
        return updateLeaf(prevRoot, hit.leafId, (l) => ({
          ...l,
          tabs: l.tabs.map((t) => {
            if (t.id !== tabId) return t;
            const history = t.history ?? [
              { kind: t.kind ?? "vault", itemId: t.itemId },
            ];
            const idx = t.historyIndex ?? history.length - 1;
            const current = history[idx];
            if (
              current &&
              current.kind === entry.kind &&
              current.itemId === entry.itemId
            ) {
              return { ...t, kind: entry.kind, itemId: entry.itemId };
            }
            const next = [...history.slice(0, idx + 1), entry];
            return {
              ...t,
              kind: entry.kind,
              itemId: entry.itemId,
              history: next,
              historyIndex: next.length - 1,
            };
          }),
        }));
      });
    },
    [],
  );

  const navBack = useCallback((tabId: number) => {
    setRoot((prevRoot) => {
      const hit = findTabAcrossLeaves(prevRoot, tabId);
      if (!hit) return prevRoot;
      const t = hit.tab;
      const history = t.history ?? [];
      const idx = t.historyIndex ?? -1;
      if (idx <= 0) return prevRoot;
      const target = history[idx - 1];
      return updateLeaf(prevRoot, hit.leafId, (l) => ({
        ...l,
        tabs: l.tabs.map((x) =>
          x.id !== tabId
            ? x
            : {
                ...x,
                kind: target.kind,
                itemId: target.itemId,
                historyIndex: idx - 1,
              },
        ),
      }));
    });
  }, []);

  const navForward = useCallback((tabId: number) => {
    setRoot((prevRoot) => {
      const hit = findTabAcrossLeaves(prevRoot, tabId);
      if (!hit) return prevRoot;
      const t = hit.tab;
      const history = t.history ?? [];
      const idx = t.historyIndex ?? -1;
      if (idx >= history.length - 1) return prevRoot;
      const target = history[idx + 1];
      return updateLeaf(prevRoot, hit.leafId, (l) => ({
        ...l,
        tabs: l.tabs.map((x) =>
          x.id !== tabId
            ? x
            : {
                ...x,
                kind: target.kind,
                itemId: target.itemId,
                historyIndex: idx + 1,
              },
        ),
      }));
    });
  }, []);

  // Open in focused leaf. If a tab in that leaf already shows the item,
  // activate it. If the active tab is pinned, open in a new tab right after
  // the pinned one. Otherwise replace the active tab's item in place.
  const openItem = useCallback(
    (itemId: number) => {
      const leaf = findLeaf(root, focusedLeafId);
      if (!leaf) return;
      const existing = leaf.tabs.find((t) => t.itemId === itemId);
      if (existing) {
        setRoot((prevRoot) =>
          updateLeaf(prevRoot, leaf.id, (l) => ({
            ...l,
            activeTabId: existing.id,
          })),
        );
        return;
      }
      const active = leaf.tabs.find((t) => t.id === leaf.activeTabId);
      if (active?.pinned) {
        const newId = nextId();
        setRoot((prevRoot) =>
          updateLeaf(prevRoot, leaf.id, (l) => {
            const nt: Tab = {
              id: newId,
              itemId,
              pinned: false,
              kind: "vault",
              history: [{ kind: "vault", itemId }],
              historyIndex: 0,
            };
            const idx = l.tabs.findIndex((t) => t.id === active.id);
            return {
              ...l,
              tabs: [...l.tabs.slice(0, idx + 1), nt, ...l.tabs.slice(idx + 1)],
              activeTabId: newId,
            };
          }),
        );
        return;
      }
      pushTabState(leaf.activeTabId, { kind: "vault", itemId });
    },
    [root, focusedLeafId, nextId, pushTabState],
  );

  // Convert the focused-leaf's active tab into a graph view tab. Reuses the
  // active tab so the user doesn't end up with a stray empty tab; if the
  // active tab is pinned we open a fresh graph tab right after it.
  const openGraphTab = useCallback(() => {
    const leaf = findLeaf(root, focusedLeafId);
    if (!leaf) return;
    const active = leaf.tabs.find((t) => t.id === leaf.activeTabId);
    if (active?.kind === "graph") return;
    if (active?.pinned) {
      const newId = nextId();
      setRoot((prevRoot) =>
        updateLeaf(prevRoot, leaf.id, (l) => {
          const nt: Tab = {
            id: newId,
            itemId: null,
            kind: "graph",
            history: [{ kind: "graph", itemId: null }],
            historyIndex: 0,
          };
          const idx = l.tabs.findIndex((t) => t.id === active.id);
          return {
            ...l,
            tabs: [...l.tabs.slice(0, idx + 1), nt, ...l.tabs.slice(idx + 1)],
            activeTabId: newId,
          };
        }),
      );
      return;
    }
    pushTabState(leaf.activeTabId, { kind: "graph", itemId: null });
  }, [root, focusedLeafId, nextId, pushTabState]);

  // Clicking a node inside a graph view tab — push the vault entry onto the
  // graph tab's history so back returns to graph view.
  const openItemFromGraph = useCallback(
    (itemId: number) => {
      const leaf = findLeaf(root, focusedLeafId);
      if (!leaf) return;
      pushTabState(leaf.activeTabId, { kind: "vault", itemId });
    },
    [root, focusedLeafId, pushTabState],
  );

  // Wrapper for TitleBar's onSelectTab — operates on focused leaf.
  const selectTab = useCallback(
    (id: number) => {
      setRoot((prevRoot) =>
        updateLeaf(prevRoot, focusedLeafId, (l) => ({ ...l, activeTabId: id })),
      );
    },
    [focusedLeafId],
  );

  // Rename dialog state — null = closed. Holds the item id being renamed
  // plus an error string when the most recent PATCH failed.
  const [renameTarget, setRenameTarget] = useState<number | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  // Move-to-folder modal state — null = closed. Holds the id of the item the
  // user is moving via the tab dropdown / more menu Move file to… action.
  const [moveTarget, setMoveTarget] = useState<number | null>(null);
  // Merge modal state — null = closed. Holds the id of the SOURCE file (its
  // content gets appended into the user's chosen destination, then it's
  // deleted).
  const [mergeTarget, setMergeTarget] = useState<number | null>(null);
  // Second-stage merge confirmation. Once the user picks a destination from
  // MergeFileModal we stash both ids here and pop MergeFileDialog — matches
  // Obsidian's flow where Merge entire file with… asks for explicit
  // confirmation before the source is deleted.
  const [pendingMerge, setPendingMerge] = useState<
    | { sourceId: number; destId: number }
    | null
  >(null);
  const [skipMergeConfirm, setSkipMergeConfirm] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("obs:skip-merge-confirm") === "1";
  });
  // Delete confirmation dialog state — null = closed. The user can opt into
  // "Don't ask again" which sets `general.skip_delete_confirm` server-side
  // (via PATCH /api/settings/general); while that flag is on, the dialog is
  // bypassed and deletes execute immediately.
  const [deleteTarget, setDeleteTarget] = useState<number | null>(null);
  // Bookmark modal target for FileList-driven "Bookmark..." action. Holds the
  // VaultItem being bookmarked (or edited if it's already in bookmarks).
  const [bookmarkTarget, setBookmarkTarget] = useState<VaultItem | null>(null);

  const submitRename = useCallback(
    async (newName: string) => {
      if (renameTarget == null) return;
      // Length cap (Windows MAX_PATH). Setting `renameError` makes the
      // dialog show the same coral pop-under it uses for duplicate-name
      // 409s — no separate UI needed.
      if (isVaultNameTooLong(newName)) {
        setRenameError(NAME_TOO_LONG_MESSAGE);
        return;
      }
      try {
        await mutationFetcher(`/api/vault/items/${renameTarget}`, {
          arg: { name: newName },
          method: "PATCH",
        });
        await mutate("/api/vault/items");
        // Bookmarks embed a snapshot of the renamed item (name + path) in
        // each `file`-kind entry. Without invalidating its cache the
        // bookmarks panel keeps showing the old name until the user
        // navigates away (bug 169 in QA).
        await mutate("/api/bookmarks");
        // Tell sibling windows the item's metadata changed.
        postNoteSync({ type: "rename", itemId: renameTarget });
        setRenameError(null);
        setRenameTarget(null);
        // Success toast — top-right banner. Fires ONLY for the tab
        // right-click → "Rename…" → RenameDialog flow (this code path).
        // The other rename surfaces (FileList inline rename row,
        // EditableHeading inline title editor) have their own immediate
        // visual feedback (the row text just updates in place), so a
        // global toast would be redundant noise there.
        dispatchNotice("Successfully renamed file.");
      } catch (err) {
        // 409 from the backend = duplicate name in the target folder. Show the
        // canonical phrasing in that case; for everything else fall back to the
        // server's `detail` string (or the raw Error message).
        if (err instanceof ApiError && err.status === 409) {
          setRenameError("There's already a file with the same name");
        } else {
          const detail =
            err instanceof ApiError &&
            err.body &&
            typeof err.body === "object" &&
            "detail" in err.body &&
            typeof (err.body as { detail: unknown }).detail === "string"
              ? ((err.body as { detail: string }).detail)
              : (err as Error).message;
          setRenameError(detail);
        }
      }
    },
    [renameTarget, mutate],
  );

  // Move an item into an existing folder (or the vault root when target is "").
  // PATCH /api/vault/items/{id} with parent_path → backend reroots path and
  // cascades to descendants for folders.
  const submitMove = useCallback(
    async (targetParentPath: string) => {
      if (moveTarget == null) return;
      try {
        await mutationFetcher(`/api/vault/items/${moveTarget}`, {
          arg: { parent_path: targetParentPath },
          method: "PATCH",
        });
        await mutate("/api/vault/items");
        postNoteSync({ type: "rename", itemId: moveTarget });
      } catch (err) {
        // Errors here are uncommon (the modal already filters out invalid
        // targets like self/descendants) — log and swallow rather than block
        // the UI; the items list refetch will surface the true state.
        console.error("Move failed:", err);
      } finally {
        setMoveTarget(null);
      }
    },
    [moveTarget, mutate],
  );

  // Direct move handler used by FileList's drag-and-drop. Bypasses the
  // MoveFileModal entirely — the destination is implicit in the drop target
  // (a folder row, or the file-list root) so there's no modal to open.
  // Backend is the same PATCH parent_path endpoint as `submitMove`.
  const moveItem = useCallback(
    async (itemId: number, targetParentPath: string) => {
      try {
        await mutationFetcher(`/api/vault/items/${itemId}`, {
          arg: { parent_path: targetParentPath },
          method: "PATCH",
        });
        await mutate("/api/vault/items");
        postNoteSync({ type: "rename", itemId });
      } catch (err) {
        // 400/409 from server (e.g. dropping a folder into its own descendant)
        // — swallow + refetch so the UI snaps back without a dialog.
        console.error("DnD move failed:", err);
        await mutate("/api/vault/items");
      }
    },
    [mutate],
  );

  // Shift+Enter from the Move modal — create the typed folder path (recursive,
  // so "a/b/c" makes any missing intermediates) and then move the item into it.
  const submitCreateAndMove = useCallback(
    async (folderPath: string) => {
      if (moveTarget == null) return;
      const segments = folderPath.split("/").filter(Boolean);
      if (segments.length === 0) return;
      try {
        // Walk segment by segment, creating any folder that doesn't exist yet.
        let parent = "";
        const existing = new Set(
          (items ?? [])
            .filter((i) => i.kind === "folder")
            .map((i) => i.path),
        );
        for (const seg of segments) {
          const candidate = parent ? `${parent}/${seg}` : seg;
          if (!existing.has(candidate)) {
            await mutationFetcher<VaultItem>("/api/vault/items", {
              arg: { kind: "folder", name: seg, parent_path: parent },
            });
            existing.add(candidate);
          }
          parent = candidate;
        }
        await mutate("/api/vault/items");
        await mutationFetcher(`/api/vault/items/${moveTarget}`, {
          arg: { parent_path: parent },
          method: "PATCH",
        });
        await mutate("/api/vault/items");
        postNoteSync({ type: "rename", itemId: moveTarget });
      } catch (err) {
        console.error("Create-and-move failed:", err);
      } finally {
        setMoveTarget(null);
      }
    },
    [moveTarget, items, mutate],
  );

  // Merge the source file's content into `destId`, then delete the source.
  // Implementation:
  //   1. Pause briefly so any pending 500ms auto-save on the source can flush.
  //   2. Fetch source + destination detail fresh (revalidate the SWR cache).
  //   3. Append source.content to destination.content (with a blank-line
  //      separator unless the destination is empty).
  //   4. PATCH destination with the merged content.
  //   5. DELETE source.
  //   6. Re-route every open tab pointing at the source to the destination so
  //      the user lands on the merged note instead of an orphaned editor view.
  // Actually run the merge — same body as before, but separated so the
  // confirmation dialog can call it after the user accepts. `sourceId` is
  // passed explicitly because `mergeTarget` is cleared the moment we hand
  // off to the confirm dialog.
  const performMerge = useCallback(
    async (sourceId: number, destId: number) => {
      if (sourceId === destId) return;
      try {
        // Give the source's debounced auto-save (~500ms) a chance to land so we
        // don't merge a stale snapshot. Conservative — if no save is pending
        // this just adds a tiny delay before the network calls.
        await new Promise((r) => setTimeout(r, 600));

        const [source, dest] = await Promise.all([
          mutate<{ id: number; content: string | null }>(
            `/api/vault/items/${sourceId}`,
          ) as Promise<{ id: number; content: string | null } | undefined>,
          mutate<{ id: number; content: string | null }>(
            `/api/vault/items/${destId}`,
          ) as Promise<{ id: number; content: string | null } | undefined>,
        ]);
        const sourceContent = source?.content ?? "";
        const destContent = dest?.content ?? "";
        const merged =
          destContent.length === 0
            ? sourceContent
            : `${destContent.replace(/\n+$/, "")}\n\n${sourceContent}`;

        await mutationFetcher(`/api/vault/items/${destId}`, {
          arg: { content: merged },
          method: "PATCH",
        });
        await mutationFetcher(`/api/vault/items/${sourceId}`, {
          method: "DELETE",
        });
        await mutate("/api/vault/items");
        await mutate(`/api/vault/items/${destId}`);
        postNoteSync({ type: "save", itemId: destId, content: merged });
        postNoteSync({ type: "delete", itemId: sourceId });

        // Swap every open tab pointing at the source to the destination so the
        // user's view follows the merged content instead of going blank.
        setRoot((prev) => {
          let next = prev;
          for (const leaf of collectLeaves(next)) {
            const hasSource = leaf.tabs.some((t) => t.itemId === sourceId);
            if (!hasSource) continue;
            next = updateLeaf(next, leaf.id, (l) => ({
              ...l,
              tabs: l.tabs.map((t) =>
                t.itemId === sourceId ? { ...t, itemId: destId } : t,
              ),
            }));
          }
          return next;
        });
      } catch (err) {
        if (typeof window !== "undefined") {
          console.error(
            `Merge failed: ${(err as Error)?.message ?? "unknown error"}`,
          );
        }
      }
    },
    [mutate],
  );

  // Picker → confirm gate. The MergeFileModal hands us the chosen
  // destination; we either run the merge straight away (when the user has
  // ticked "do not ask again" on a prior run) or stash the ids and let the
  // confirmation dialog drive the actual merge.
  const submitMerge = useCallback(
    async (destId: number) => {
      const sourceId = mergeTarget;
      if (sourceId == null || sourceId === destId) {
        setMergeTarget(null);
        return;
      }
      if (skipMergeConfirm) {
        setMergeTarget(null);
        await performMerge(sourceId, destId);
        return;
      }
      setMergeTarget(null);
      setPendingMerge({ sourceId, destId });
    },
    [mergeTarget, performMerge, skipMergeConfirm],
  );

  // Shared delete executor: hits the DELETE endpoint, refreshes the items
  // cache, broadcasts to sibling windows, and prunes every tab pointing at
  // the dead item. Used by both the `file:delete` command path (after the
  // confirmation dialog) and by the dialog's onConfirm callback directly.
  const runDelete = useCallback(
    async (targetId: number) => {
      try {
        await mutationFetcher(`/api/vault/items/${targetId}`, {
          method: "DELETE",
        });
        // Pick a sensible fallback item to navigate any "stranded" tab to,
        // instead of leaving it on a blank "New tab" screen — matches
        // Obsidian's behavior of redirecting to another open file when the
        // active note is deleted (bug 166 in QA).
        //
        // `.base` files are kind-AND-folder-locked: deleting one only falls
        // back to a SIBLING `.base` (same parent folder). Pre-existing
        // bases tucked away in other folders (e.g. seeded `Bases/Albums`)
        // shouldn't auto-open just because the user deleted a fresh base
        // they created at the top level. If no sibling base survives, the
        // tab goes blank (new tab). For non-base kinds we keep the broader
        // fallback (same kind → markdown → anything non-folder).
        const deletedItem = (items ?? []).find((it) => it.id === targetId);
        const deletedKind = deletedItem?.kind;
        const deletedParent = deletedItem?.parent_path ?? "";
        const surviving = (items ?? []).filter(
          (it) => it.id !== targetId && it.kind !== "folder",
        );
        const fallback =
          deletedKind === "base"
            ? surviving.find(
                (it) =>
                  it.kind === "base" && it.parent_path === deletedParent,
              ) ?? null
            : (deletedKind && deletedKind !== "folder"
                ? surviving.find((it) => it.kind === deletedKind)
                : undefined) ??
              surviving.find((it) => it.kind === "markdown") ??
              surviving[0] ??
              null;
        // Apply the root update BEFORE invalidating the SWR items cache.
        // Otherwise the `useEffect([items])` pruner (which doesn't know to
        // pick a same-kind fallback — it always drops in a blank tab) can
        // race ahead, blank the stranded tab, and this setRoot then no-ops
        // because the targetId tab is already gone — landing on a blank
        // "New tab" instead of the surviving base. Bug 167.
        //
        // Per affected leaf:
        //   - some tabs survive  → drop dead ones, pick fallback active tab;
        //   - leaf becomes empty → collapse split if possible; otherwise
        //                          point the active tab at the fallback
        //                          item (or blank if no fallback exists).
        setRoot((prev) => {
          let next = prev;
          for (const leaf of collectLeaves(next)) {
            if (!leaf.tabs.some((t) => t.itemId === targetId)) continue;
            const remaining = leaf.tabs.filter((t) => t.itemId !== targetId);
            if (remaining.length === 0) {
              const collapsed = removeLeaf(next, leaf.id);
              if (collapsed) {
                next = collapsed;
              } else {
                const replacement: Tab = fallback
                  ? {
                      id: nextId(),
                      itemId: fallback.id,
                      kind: "vault",
                      history: [{ kind: "vault", itemId: fallback.id }],
                      historyIndex: 0,
                    }
                  : { id: nextId(), itemId: null };
                next = updateLeaf(next, leaf.id, (l) => ({
                  ...l,
                  tabs: [replacement],
                  activeTabId: replacement.id,
                }));
              }
            } else {
              const stillThere = remaining.find(
                (t) => t.id === leaf.activeTabId,
              );
              const nextActive = stillThere
                ? leaf.activeTabId
                : remaining[0]!.id;
              next = updateLeaf(next, leaf.id, (l) => ({
                ...l,
                tabs: remaining,
                activeTabId: nextActive,
              }));
            }
          }
          return next;
        });
        await mutate("/api/vault/items");
        postNoteSync({ type: "delete", itemId: targetId });
      } catch (err) {
        if (typeof window !== "undefined") {
          console.error(`Delete failed: ${(err as Error).message}`);
        }
      }
    },
    [items, mutate, nextId],
  );

  // Request a delete for a specific item — same confirmation gate as the
  // `file:delete` command, but targets the passed id (not the active tab).
  // Used by FileList's right-click "Delete" so it shares the dialog +
  // `skip_delete_confirm` setting with the rest of the app.
  const requestDelete = useCallback(
    (id: number) => {
      if (skipDeleteConfirm) {
        void runDelete(id);
      } else {
        setDeleteTarget(id);
      }
    },
    [skipDeleteConfirm, runDelete],
  );

  // Prune tabs that point at items not in the active vault. Fires whenever
  // the items list refreshes — so vault switching (activate OR delete-and-
  // promote) doesn't leave the editor pointing at a 404'd item from the
  // previous vault. Mirrors the leaf/blank-tab handling in `runDelete`.
  useEffect(() => {
    if (!items) return;
    const validIds = new Set(items.map((it) => it.id));
    setRoot((prev) => {
      let next = prev;
      let changed = false;
      // A tab is stale only if it carries a non-null vault itemId that is no
      // longer in the active vault. Graph tabs (itemId null) and blank tabs
      // (itemId null) are always valid.
      const isStale = (t: Tab) =>
        t.itemId != null && !validIds.has(t.itemId);
      for (const leaf of collectLeaves(next)) {
        if (!leaf.tabs.some(isStale)) continue;
        changed = true;
        const remaining = leaf.tabs
          .filter((t) => !isStale(t))
          // Drop history entries pointing at stale items too, so back/forward
          // can't navigate to a dead note from the previous vault.
          .map((t) => {
            if (!t.history?.length) return t;
            const filtered = t.history.filter(
              (h) => h.itemId == null || validIds.has(h.itemId),
            );
            if (filtered.length === t.history.length) return t;
            return {
              ...t,
              history: filtered,
              historyIndex: Math.max(0, filtered.length - 1),
            };
          });
        if (remaining.length === 0) {
          const collapsed = removeLeaf(next, leaf.id);
          if (collapsed) {
            next = collapsed;
          } else {
            const blank: Tab = { id: nextId(), itemId: null };
            next = updateLeaf(next, leaf.id, (l) => ({
              ...l,
              tabs: [blank],
              activeTabId: blank.id,
            }));
          }
        } else {
          const stillThere = remaining.find((t) => t.id === leaf.activeTabId);
          const nextActive = stillThere
            ? leaf.activeTabId
            : remaining[0]!.id;
          next = updateLeaf(next, leaf.id, (l) => ({
            ...l,
            tabs: remaining,
            activeTabId: nextActive,
          }));
        }
      }
      return changed ? next : prev;
    });
  }, [items]);

  // After the prune above runs, the previously-focused leaf may have been
  // removed (vault switch wiped every tab in that pane → removeLeaf
  // collapsed it). Without re-pointing `focusedLeafId` at a still-living
  // leaf, `openItem` short-circuits on `findLeaf(root, focusedLeafId) ===
  // null` and clicking a file in the new vault silently does nothing
  // (QA round 2 bug 27). Re-pick the first available leaf in that case.
  useEffect(() => {
    if (findLeaf(root, focusedLeafId)) return;
    const leaves = collectLeaves(root);
    if (leaves.length === 0) return;
    setFocusedLeafId(leaves[0]!.id);
  }, [root, focusedLeafId]);

  // Shell-level cross-window sync — refresh the items list when a sibling
  // window renames or deletes an item. (EditorPane handles its own item-
  // detail patch for `save` events.)
  useEffect(() => {
    return subscribeNoteSync((msg) => {
      if (msg.type === "rename") {
        void mutate("/api/vault/items");
        void mutate(`/api/vault/items/${msg.itemId}`);
      } else if (msg.type === "delete") {
        void mutate("/api/vault/items");
        void mutate(`/api/vault/items/${msg.itemId}`, undefined, {
          revalidate: false,
        });
      }
    });
  }, [mutate]);

  // Drag-to-reorder within the focused leaf. Pinned tabs stay in the
  // leftmost partition (the post-move stable sort enforces that).
  const reorderTab = useCallback(
    (fromId: number, toId: number) => {
      if (fromId === toId) return;
      setRoot((prevRoot) =>
        updateLeaf(prevRoot, focusedLeafId, (l) => {
          const fromIdx = l.tabs.findIndex((t) => t.id === fromId);
          const toIdx = l.tabs.findIndex((t) => t.id === toId);
          if (fromIdx < 0 || toIdx < 0) return l;
          const next = [...l.tabs];
          const [moved] = next.splice(fromIdx, 1);
          const insertAt = next.findIndex((t) => t.id === toId);
          next.splice(insertAt, 0, moved);
          return {
            ...l,
            tabs: [...next].sort(
              (a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false),
            ),
          };
        }),
      );
    },
    [focusedLeafId],
  );

  // Toggle pin on a tab. Pin/unpin only flips the lock flag — it must NOT
  // reorder the tab. The previous implementation sorted pinned tabs to the
  // leftmost slots, which made every pin jump the tab to the front (QA
  // round 2 bug 4); Obsidian leaves the tab where it is.
  const togglePinTab = useCallback((id: number) => {
    setRoot((prevRoot) => {
      // Find the leaf that actually owns this tab — using focusedLeafId
      // here was the bug 44 root cause: right-clicking a tab in a non-
      // focused pane would no-op because the pin lookup ran against the
      // wrong leaf's tab list.
      const hit = findTabAcrossLeaves(prevRoot, id);
      if (!hit) return prevRoot;
      return updateLeaf(prevRoot, hit.leafId, (l) => ({
        ...l,
        tabs: l.tabs.map((t) =>
          t.id === id ? { ...t, pinned: !t.pinned } : t,
        ),
      }));
    });
  }, []);

  // Split right (vertical) / Split down (horizontal): replace the target
  // leaf with a Split whose children are [originalLeaf, newLeafWithDup].
  // Focus moves to the new leaf so the next action drives it.
  //
  // `targetLeafId` overrides `focusedLeafId` when supplied — the obs:command
  // handler passes the leaf that owns the tab the menu was opened from so
  // splits never land on the wrong pane just because focus hasn't caught up.
  const splitFocusedLeaf = useCallback(
    (direction: "vertical" | "horizontal", targetLeafId?: string) => {
      setRoot((prevRoot) => {
        const leafId = targetLeafId ?? focusedLeafId;
        const leaf = findLeaf(prevRoot, leafId);
        if (!leaf) return prevRoot;
        // Cap "Split right" at MAX_VERTICAL_SPLITS — bug 12.
        if (
          direction === "vertical" &&
          countSplitsByDirection(prevRoot, "vertical") >= MAX_VERTICAL_SPLITS
        ) {
          return prevRoot;
        }
        const active = leaf.tabs.find((t) => t.id === leaf.activeTabId);
        // Carry over `kind` + a fresh single-entry history so the new pane
        // renders the same view (graph view stays graph view, vault note stays
        // a note). Without `kind`, a graph-tab split would fall through to
        // EditorPane and show the empty "New tab" screen.
        const dupKind = active?.kind;
        const dupItemId = active?.itemId ?? null;
        const dupHistoryEntry =
          dupKind === "graph"
            ? { kind: "graph" as const, itemId: null }
            : { kind: "vault" as const, itemId: dupItemId };
        const duplicateTab: Tab = {
          id: nextId(),
          itemId: dupItemId,
          kind: dupKind,
          history: [dupHistoryEntry],
          historyIndex: 0,
        };
        const newLeaf: Leaf = {
          type: "leaf",
          id: newPaneId(),
          tabs: [duplicateTab],
          activeTabId: duplicateTab.id,
        };
        const split: PaneNode = {
          type: "split",
          id: newPaneId(),
          direction,
          children: [leaf, newLeaf],
        };
        queueMicrotask(() => setFocusedLeafId(newLeaf.id));
        return replaceLeaf(prevRoot, leaf.id, split);
      });
    },
    [focusedLeafId, nextId],
  );

  const newTab = useCallback(() => {
    setRoot((prevRoot) => {
      const leaf = findLeaf(prevRoot, focusedLeafId);
      if (!leaf) return prevRoot;
      const nt: Tab = { id: nextId(), itemId: null };
      return updateLeaf(prevRoot, leaf.id, (l) => ({
        ...l,
        tabs: [...l.tabs, nt],
        activeTabId: nt.id,
      }));
    });
  }, [focusedLeafId, nextId]);

  const openInNewTab = useCallback(
    (itemId: number) => {
      setRoot((prevRoot) => {
        const leaf = findLeaf(prevRoot, focusedLeafId);
        if (!leaf) return prevRoot;
        const nt: Tab = { id: nextId(), itemId };
        // Editor → "Always focus new tabs" → off keeps the user on their
        // current tab; the new one slides in at the end of the strip
        // without stealing focus. Matches Obsidian's behavior.
        return updateLeaf(prevRoot, leaf.id, (l) => ({
          ...l,
          tabs: [...l.tabs, nt],
          activeTabId: alwaysFocusNewTabs ? nt.id : l.activeTabId,
        }));
      });
    },
    [focusedLeafId, nextId, alwaysFocusNewTabs],
  );

  // Split the focused leaf vertically and open `itemId` in the new (right) leaf.
  // Unlike `splitFocusedLeaf`, this does NOT duplicate the current tab —
  // the new leaf starts on the target item directly. Used by FileList's
  // "Open to the right".
  const openItemToRight = useCallback(
    (itemId: number) => {
      setRoot((prevRoot) => {
        const leaf = findLeaf(prevRoot, focusedLeafId);
        if (!leaf) return prevRoot;
        // Same cap as splitFocusedLeaf's vertical branch — bug 12.
        if (countSplitsByDirection(prevRoot, "vertical") >= MAX_VERTICAL_SPLITS) {
          return prevRoot;
        }
        const newTab: Tab = { id: nextId(), itemId };
        const newLeaf: Leaf = {
          type: "leaf",
          id: newPaneId(),
          tabs: [newTab],
          activeTabId: newTab.id,
        };
        const split: PaneNode = {
          type: "split",
          id: newPaneId(),
          direction: "vertical",
          children: [leaf, newLeaf],
        };
        queueMicrotask(() => setFocusedLeafId(newLeaf.id));
        return replaceLeaf(prevRoot, leaf.id, split);
      });
    },
    [focusedLeafId, nextId],
  );

  // Open `itemId` in a chrome-free popup window via /popup?item=<name>.
  // The URL uses the note's display name (not its db id) so the address bar
  // matches Obsidian's `?item=Meeting%20Notes` format — see NotePopup, which
  // looks the name back up against the items SWR cache.
  const openItemInNewWindow = useCallback(
    (itemId: number) => {
      if (typeof window === "undefined") return;
      const target = items?.find((it) => it.id === itemId);
      const param = target?.name ?? String(itemId);
      const url = `${window.location.origin}/popup?item=${encodeURIComponent(param)}`;
      window.open(url, "_blank", "popup=yes,width=1100,height=800");
    },
    [items],
  );

  // Duplicate a vault item.
  //   Files:   POST a new item (server auto-suffixes the name on collision)
  //            and PATCH the source content into it.
  //   Folders: POST the root copy, then walk descendants breadth-first
  //            (parent paths created before children) and recreate each
  //            child under the newly created root. File contents are copied;
  //            empty folders are preserved.
  // The whole operation runs against the SWR-cached items list — we
  // intentionally avoid revalidating until the end so descendant lookups
  // stay against the original snapshot.
  const duplicateItem = useCallback(
    async (itemId: number) => {
      try {
        const all = items ?? [];
        const src = all.find((i) => i.id === itemId);
        if (!src) return;

        const copyFile = async (
          sourceId: number,
          name: string,
          kind: VaultItem["kind"],
          parentPath: string,
        ): Promise<VaultItem> => {
          const detail = await fetcher<{ content: string | null }>(
            `/api/vault/items/${sourceId}`,
          );
          const created = await mutationFetcher<VaultItem>("/api/vault/items", {
            arg: { kind, name, parent_path: parentPath },
          });
          if (detail.content) {
            await mutationFetcher(`/api/vault/items/${created.id}`, {
              arg: { content: detail.content },
              method: "PATCH",
            });
          }
          return created;
        };

        if (src.kind !== "folder") {
          await copyFile(src.id, src.name, src.kind, src.parent_path);
          await mutate("/api/vault/items");
          return;
        }

        // Folder copy. Collect every descendant — anything whose path is
        // under `src.path/` — and order by depth so each item's parent
        // exists in `pathMap` by the time we process it.
        const prefix = `${src.path}/`;
        const descendants = all
          .filter((i) => i.path.startsWith(prefix))
          .sort(
            (a, b) =>
              a.path.split("/").length - b.path.split("/").length,
          );

        const newRoot = await mutationFetcher<VaultItem>("/api/vault/items", {
          arg: {
            kind: "folder",
            name: src.name,
            parent_path: src.parent_path,
          },
        });

        // Maps each original path to the path of its copy. Used to resolve
        // a descendant's new `parent_path` after the server has applied
        // any auto-suffixing further up the chain.
        const pathMap = new Map<string, string>();
        pathMap.set(src.path, newRoot.path);

        for (const d of descendants) {
          const newParentPath = pathMap.get(d.parent_path);
          // Skip orphans — would mean the items snapshot is inconsistent.
          // Better to lose one node than abort the whole copy.
          if (newParentPath == null) continue;

          if (d.kind === "folder") {
            const createdFolder = await mutationFetcher<VaultItem>(
              "/api/vault/items",
              {
                arg: {
                  kind: "folder",
                  name: d.name,
                  parent_path: newParentPath,
                },
              },
            );
            pathMap.set(d.path, createdFolder.path);
          } else {
            const createdFile = await copyFile(
              d.id,
              d.name,
              d.kind,
              newParentPath,
            );
            pathMap.set(d.path, createdFile.path);
          }
        }

        await mutate("/api/vault/items");
      } catch (err) {
        if (typeof window !== "undefined") {
          console.error((err as Error)?.message ?? "Copy failed");
        }
        // Partial copy may remain on a mid-operation failure; revalidate so
        // the UI reflects whatever did make it to the backend.
        await mutate("/api/vault/items");
      }
    },
    [items, mutate],
  );

  // FileList → "Bookmark..." action. Stores the target item so the
  // BookmarkModal can render with it (creating a new bookmark, or editing the
  // existing one if it's already bookmarked).
  const requestBookmark = useCallback((item: VaultItem) => {
    setBookmarkTarget(item);
  }, []);

  const saveBookmarkForTarget = useCallback(
    async (payload: { title?: string; group_id?: number | null }) => {
      if (!bookmarkTarget) return;
      const existing = (bookmarksData?.bookmarks ?? []).find(
        (b) => b.item?.id === bookmarkTarget.id,
      );
      if (existing) {
        await mutationFetcher(`/api/bookmarks/${existing.id}`, {
          arg: {
            title: payload.title ?? null,
            group_id: payload.group_id ?? null,
          },
          method: "PATCH",
        });
      } else {
        await mutationFetcher("/api/bookmarks", {
          arg: {
            vault_item_id: bookmarkTarget.id,
            title: payload.title,
            group_id: payload.group_id ?? null,
          },
        });
      }
      await mutate("/api/bookmarks");
    },
    [bookmarkTarget, bookmarksData, mutate],
  );

  const removeBookmarkForTarget = useCallback(async () => {
    if (!bookmarkTarget) return;
    const matching = (bookmarksData?.bookmarks ?? []).filter(
      (b) => b.item?.id === bookmarkTarget.id,
    );
    if (matching.length === 0) return;
    await Promise.all(
      matching.map((b) =>
        mutationFetcher(`/api/bookmarks/${b.id}`, { method: "DELETE" }),
      ),
    );
    await mutate("/api/bookmarks");
  }, [bookmarkTarget, bookmarksData, mutate]);

  // FileList → "Move file to..." just forwards to the existing modal by
  // setting its target. (Rename is handled inline inside FileList itself.)
  const requestMove = useCallback((itemId: number) => {
    setMoveTarget(itemId);
  }, []);

  // Close a specific tab in a specific leaf. Passing leafId explicitly keeps
  // X-button clicks in a non-focused leaf's tab strip well-behaved (no race
  // against focus-then-close).
  const closeTabInLeaf = useCallback(
    (leafId: string, id: number) => {
      setRoot((prevRoot) => {
        const leaf = findLeaf(prevRoot, leafId);
        if (!leaf) return prevRoot;
        const target = leaf.tabs.find((t) => t.id === id);
        if (!target) return prevRoot;
        if (target.pinned) return prevRoot;
        if (target.itemId != null) closedItemIdsRef.current.push(target.itemId);
        const filtered = leaf.tabs.filter((t) => t.id !== id);
        if (filtered.length === 0) {
          // Last tab in this leaf — if a sibling exists in a Split,
          // collapse the parent so the sibling takes over. Otherwise keep
          // a blank tab so the editor still has a render target.
          const collapsed = removeLeaf(prevRoot, leaf.id);
          if (collapsed) {
            const remaining = collectLeaves(collapsed);
            if (remaining[0]) {
              queueMicrotask(() => setFocusedLeafId(remaining[0]!.id));
            }
            return collapsed;
          }
          const blank: Tab = { id: nextId(), itemId: null };
          return updateLeaf(prevRoot, leaf.id, (l) => ({
            ...l,
            tabs: [blank],
            activeTabId: blank.id,
          }));
        }
        let nextActive = leaf.activeTabId;
        if (id === leaf.activeTabId) {
          const idx = leaf.tabs.findIndex((t) => t.id === id);
          const fallback = filtered[idx] ?? filtered[filtered.length - 1];
          if (fallback) nextActive = fallback.id;
        }
        return updateLeaf(prevRoot, leaf.id, (l) => ({
          ...l,
          tabs: filtered,
          activeTabId: nextActive,
        }));
      });
    },
    [nextId],
  );

  // Focused-leaf close wrapper for hotkeys + global commands.
  const closeTab = useCallback(
    (id: number) => closeTabInLeaf(focusedLeafId, id),
    [closeTabInLeaf, focusedLeafId],
  );

  const closeAllTabs = useCallback(() => {
    setRoot((prevRoot) =>
      updateLeaf(prevRoot, focusedLeafId, (l) => {
        const blank: Tab = { id: nextId(), itemId: null };
        return { ...l, tabs: [blank], activeTabId: blank.id };
      }),
    );
  }, [focusedLeafId, nextId]);

  // Open a freshly-created item in the focused leaf.
  //
  // Rule: if the focused leaf's active tab is empty (no itemId, not a graph
  // tab, not pinned) → drop the new note into that tab so the strip stays
  // clean. There's no point keeping a "New tab" beside the freshly created
  // note — the empty tab was just the slot the user was sitting on. If the
  // active tab already has content → append a new tab at the end and
  // focus it.
  //
  // Always focuses, regardless of the `alwaysFocusNewTabs` editor setting —
  // creating a note is an explicit "I want to be here" action, distinct
  // from `openInNewTab` which respects that setting for *existing* items.
  const openCreatedInNewTab = useCallback(
    (itemId: number) => {
      setRoot((prev) => {
        const leaf = findLeaf(prev, focusedLeafId);
        if (!leaf) return prev;
        const active = leaf.tabs.find((t) => t.id === leaf.activeTabId);
        if (
          active &&
          active.itemId == null &&
          active.kind !== "graph" &&
          !active.pinned
        ) {
          return updateLeaf(prev, leaf.id, (l) => ({
            ...l,
            tabs: l.tabs.map((t) =>
              t.id === l.activeTabId ? { ...t, itemId } : t,
            ),
          }));
        }
        const nt: Tab = { id: nextId(), itemId };
        return updateLeaf(prev, leaf.id, (l) => ({
          ...l,
          tabs: [...l.tabs, nt],
          activeTabId: nt.id,
        }));
      });
    },
    [focusedLeafId, nextId],
  );

  // Create a new vault item, refresh the items cache, and open it.
  //
  // `openMode` decides where the created note lands:
  //   - "active" (default): replace the active tab's itemId. Used by
  //     wikilink-miss auto-create + "open today's daily note" so the user
  //     stays where they were (matches Obsidian's [[NewNote]] flow).
  //   - "new-tab": open in a brand-new tab and focus it. Used by Ctrl+N,
  //     command palette new-* items, quick switcher create-on-miss, the
  //     editor empty-state button, and FileList's `+` / context menus.
  //   - "none": create silently, do not touch any tab. Used by FileList's
  //     folder-row context menu ("New note" / "New canvas" / "New base"
  //     under a folder) — matches Obsidian's behavior of not stealing the
  //     user's current tab for an in-folder create (bugs 31 + 32 in QA).
  //
  // Honors Files & Links → "Default location for new notes" when the
  // caller didn't pass an explicit `parentPath`: "Vault folder" → root,
  // "Same folder as current file" → active item's parent, "In the folder
  // specified below" → the configured `new_notes_folder`. Refs keep the
  // settings reads OUT of useCallback's deps so createItem isn't
  // recreated every time `items` mutates (which would cascade through
  // every downstream callback that depends on createItem).
  const filesAndLinksForCreate = useFilesAndLinksSettings();
  const filesAndLinksRef = useRef(filesAndLinksForCreate.data);
  filesAndLinksRef.current = filesAndLinksForCreate.data;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const activeItemIdRef = useRef(activeItemId);
  activeItemIdRef.current = activeItemId;

  const createItem = useCallback(
    async (
      kind: VaultItem["kind"],
      name?: string,
      parentPath?: string,
      openMode: "active" | "new-tab" | "none" = "active",
    ) => {
      let resolvedParent = parentPath;
      // Treat BOTH `undefined` AND `""` as "no explicit folder
      // context". The FileList wrapper defaults its `parentPath` arg to
      // `""` when the user clicks the toolbar `+ New note` button (with
      // no folder selected) — that came through here pre-fix as the
      // empty string, which skipped this branch and sent root to the
      // backend regardless of the user's setting. No caller in the
      // codebase passes `""` to mean "vault root explicitly" (folder
      // context-menu paths come through as non-empty strings; toolbar
      // / hotkey / palette paths come through as undefined), so it's
      // safe to collapse the two into one "use defaults" branch.
      const explicitParent =
        typeof resolvedParent === "string" && resolvedParent.trim() !== "";
      if (!explicitParent && kind !== "folder") {
        // Caller didn't pin a folder explicitly — fall through to the
        // user's Files & Links preference. Folders skip this (the
        // "+ New folder" flow always lands at the explicit parent the
        // user invoked it from, never at a "default notes" location).
        const settings = filesAndLinksRef.current;
        if (settings) {
          const mode = settings.default_location_new_notes;
          if (mode === "In the folder specified below") {
            resolvedParent = settings.new_notes_folder;
          } else if (mode === "Same folder as current file") {
            const activeId = activeItemIdRef.current;
            const active =
              activeId != null
                ? itemsRef.current?.find((i) => i.id === activeId)
                : undefined;
            resolvedParent = active?.parent_path ?? "";
          }
          // "Vault folder" mode leaves resolvedParent untouched → the
          // existing "|| ''" fallback below sends an empty parent_path,
          // which the backend interprets as the vault root.
        }
      }
      let cleanParent =
        resolvedParent?.trim().replace(/^\/+/, "") || "";

      // If the parent path came from the global "Files & Links → Default
      // location for new notes" setting (i.e. the caller didn't pin a
      // folder explicitly), fall back to vault root when that folder
      // doesn't exist in the *current* vault. A user switching to a brand
      // new vault shouldn't suddenly see a "Notes" / "category" / etc.
      // folder appear just because that name happened to be their default
      // in a previous vault. Explicit parents (folder right-click → "New
      // note here") still go through unchanged — the backend's 400 is
      // appropriate for those since the user picked a real folder.
      if (!explicitParent && cleanParent && kind !== "folder") {
        const exists = (itemsRef.current ?? []).some(
          (i) => i.kind === "folder" && i.path === cleanParent,
        );
        if (!exists) cleanParent = "";
      }

      const created = await mutationFetcher<VaultItem>("/api/vault/items", {
        arg: {
          kind,
          name,
          // Empty string = vault root (backend default).
          parent_path: cleanParent,
        },
      });
      await mutate("/api/vault/items");
      if (kind !== "folder" && openMode !== "none") {
        if (openMode === "new-tab") openCreatedInNewTab(created.id);
        else openItem(created.id);
      }
      return created;
    },
    [mutate, openItem, openCreatedInNewTab],
  );

  // Shell-level `obs:command` listener. The TabContextMenu (and any future
  // menu/keybinding wiring) dispatches `obs:command` window events with a
  // command id; this listener routes the ones that affect app state —
  // rename, toggle-pin, close — to the matching handler. Other ids
  // (split / new-window / etc.) are picked up by their own listeners.
  useEffect(() => {
    const onCommand = (e: Event) => {
      const detail = (e as CustomEvent<{ commandId: string; tabId?: number | null }>)
        .detail;
      if (!detail) return;
      // Resolve the leaf that owns the dispatching tab (if the menu sent one).
      // Used by split commands so the split lands on the right pane the user
      // invoked from, not on `focusedLeafId` (which may be stale by a tick).
      const tabLeafId =
        detail.tabId != null
          ? findTabAcrossLeaves(root, detail.tabId)?.leafId ?? null
          : null;
      switch (detail.commandId) {
        case "workspace:edit-file-title":
          if (activeItemId != null) {
            setRenameError(null);
            setRenameTarget(activeItemId);
          }
          break;
        case "file:move":
          if (activeItemId != null) {
            setMoveTarget(activeItemId);
          }
          break;
        case "file:merge":
          if (activeItemId != null) {
            setMergeTarget(activeItemId);
          }
          break;
        case "file:delete": {
          if (activeItemId == null) break;
          // Honor the "Don't ask again" toggle — skip straight to delete when
          // it's set. Otherwise open the styled DeleteFileDialog (rendered
          // below); the dialog's onConfirm callback drives the actual delete.
          // Source of truth is the DB-backed `general.skip_delete_confirm`.
          if (skipDeleteConfirm) {
            void runDelete(activeItemId);
          } else {
            setDeleteTarget(activeItemId);
          }
          break;
        }
        case "workspace:toggle-pin":
          // Right-click → Pin from TabContextMenu sends the clicked tab id
          // via `detail.tabId`. Falling back to the focused leaf's active
          // tab keeps keyboard / palette invocations working.
          togglePinTab(detail.tabId ?? activeTabId);
          break;
        case "workspace:close":
          closeTab(detail.tabId ?? activeTabId);
          break;
        case "workspace:close-others": {
          // Close every tab in the clicked tab's leaf except the clicked one.
          const targetTabId = detail.tabId ?? activeTabId;
          if (!tabLeafId) {
            // Fallback: target the focused leaf if no tab id was supplied.
            setRoot((prevRoot) =>
              updateLeaf(prevRoot, focusedLeafId, (l) => ({
                ...l,
                tabs: l.tabs.filter((t) => t.id === targetTabId),
                activeTabId: targetTabId,
              })),
            );
            break;
          }
          setRoot((prevRoot) =>
            updateLeaf(prevRoot, tabLeafId, (l) => ({
              ...l,
              tabs: l.tabs.filter((t) => t.id === targetTabId),
              activeTabId: targetTabId,
            })),
          );
          break;
        }
        case "workspace:close-tabs-after": {
          const targetTabId = detail.tabId ?? activeTabId;
          const leafId = tabLeafId ?? focusedLeafId;
          setRoot((prevRoot) =>
            updateLeaf(prevRoot, leafId, (l) => {
              const idx = l.tabs.findIndex((t) => t.id === targetTabId);
              if (idx < 0) return l;
              const kept = l.tabs.slice(0, idx + 1);
              return {
                ...l,
                tabs: kept,
                // If the active tab survived, keep it; otherwise activate
                // the clicked tab so the leaf always has a valid selection.
                activeTabId: kept.some((t) => t.id === l.activeTabId)
                  ? l.activeTabId
                  : targetTabId,
              };
            }),
          );
          break;
        }
        case "workspace:close-all":
          closeAllTabs();
          break;
        case "workspace:split-vertical":
          splitFocusedLeaf("vertical", tabLeafId ?? undefined);
          break;
        case "workspace:split-horizontal":
          splitFocusedLeaf("horizontal", tabLeafId ?? undefined);
          break;
        case "file:create-new-file":
          // Lets the EditorPane empty-state "Create new note (Ctrl+N)"
          // button fire the same explicit-create flow as the Ctrl+N hotkey
          // — both end up calling `createItem(..., "new-tab")` so the new
          // note lands in a brand-new tab.
          void createItem("markdown", undefined, undefined, "new-tab");
          break;
        case "file:open-quick-switcher":
          // Lets the empty new-tab "Go to file (Ctrl+O)" button fire the
          // same quick switcher the Ctrl+O hotkey opens — QA round 2
          // bug 50 (the link existed but had no onClick handler).
          setQuickSwitcherOpen(true);
          break;
        case "workspace:bookmark-tabs":
          // Opens the shared "Bookmark all tabs" modal. Used by GraphView's
          // Bookmark... menu (graph tabs lack an item_id so they can't be
          // bookmarked individually with the current backend model).
          setBookmarkTabsOpen(true);
          break;
        case "workspace:open-in-new-window": {
          if (activeItemId == null || typeof window === "undefined") break;
          const target = items?.find((it) => it.id === activeItemId);
          const param = target?.name ?? String(activeItemId);
          const url = `${window.location.origin}/popup?item=${encodeURIComponent(param)}`;
          // popup=yes forces Chrome/Edge to spawn a real window instead of a
          // tab; w/h match a comfortable single-note view.
          window.open(url, "_blank", "popup=yes,width=1100,height=800");
          break;
        }
        case "workspace:move-to-new-window": {
          if (typeof window === "undefined") break;
          // Empty "New tab" pills have no underlying vault item; open the
          // popup with NO `item=` param so it lands on a blank editor (the
          // popup page handles `null` itemId by rendering the empty-tab
          // surface, same as the main shell). Matches Obsidian, which lets
          // users yank an empty tab into its own window.
          let url = `${window.location.origin}/popup`;
          if (activeItemId != null) {
            const target = items?.find((it) => it.id === activeItemId);
            const param = target?.name ?? String(activeItemId);
            url += `?item=${encodeURIComponent(param)}`;
          }
          const popup = window.open(url, "_blank", "popup=yes,width=1100,height=800");
          // Only close the source tab if the popup actually opened — if a
          // popup blocker stopped us, leaving the tab keeps the note
          // reachable instead of silently losing it.
          if (popup) closeTab(activeTabId);
          break;
        }
        case "note-properties:open":
          // Footer "N properties" affordance opens the per-note Properties
          // panel in the right sidebar (sister to the inline PropertiesPane
          // above the editor body — same data, side panel).
          setRightCollapsed(false);
          setRightPanel("note-properties");
          break;
        case "backlinks:open":
          // Status-bar "N backlinks" affordance opens the Backlinks panel in
          // the right sidebar — same target the hotkey/palette route to.
          setRightCollapsed(false);
          setRightPanel("backlinks");
          break;
        case "search:query": {
          // Editor right-click "Search for …" → run the selection through
          // the same `requestSearch` flow tag chips use, so the left
          // sidebar's Search panel opens with the selection prefilled.
          const q = (detail as { query?: string }).query?.trim();
          if (q) requestSearch(q);
          break;
        }
      }
    };
    window.addEventListener("obs:command", onCommand);
    return () => window.removeEventListener("obs:command", onCommand);
  }, [
    activeItemId,
    activeTabId,
    closeTab,
    createItem,
    requestSearch,
    splitFocusedLeaf,
    togglePinTab,
    skipDeleteConfirm,
    root,
  ]);

  // Inline `[[NoteName]]` clicks (reading-mode + live-preview, plus property
  // chips) dispatch `obs:wikilink-click` on `window`. Behavior depends on
  // the `mode` field:
  //   - "open-or-create" (default, body wikilinks): resolve → open; on miss
  //     create the note and open it (classic Obsidian semantics).
  //   - "search-on-miss" (property chips, table cells): resolve → open the
  //     existing note; if no file by that name exists, open the left
  //     search bar with the target as the query. Property clicks never
  //     silently create a note.
  useEffect(() => {
    function onClick(e: Event) {
      const detail = (
        e as CustomEvent<{
          target?: string;
          openInNewTab?: boolean;
          mode?: "open-or-create" | "search-on-miss";
        }>
      ).detail;
      const target = detail?.target?.trim();
      if (!target) return;
      const mode = detail?.mode ?? "open-or-create";
      const list = items ?? [];
      const needle = target.toLowerCase();

      const match = list.find(
        (i) => i.kind === "markdown" && i.name.toLowerCase() === needle,
      );
      if (match) {
        if (detail?.openInNewTab) openInNewTab(match.id);
        else openItem(match.id);
        return;
      }
      // Unresolved.
      if (mode === "search-on-miss") {
        requestSearch(target);
        return;
      }
      // Body wikilink miss → create the note at vault root, then open it.
      // Forcing `parentPath=""` (vault root) so the new file always lands at
      // a predictable spot regardless of the user's "Default location for
      // new notes" setting — this matches what the user sees in the graph
      // (phantom nodes are vault-root targets) and what real Obsidian does
      // for click-to-create. Errors (e.g. server collision after a race)
      // surface via the same alert path FileList uses.
      //
      // After creation we also bust the graph cache: the just-created note
      // replaces its phantom node in the graph, and without an explicit
      // mutate the graph view continues to render the old data (item list
      // refreshes via createItem itself).
      void (async () => {
        try {
          const detailNewTab = detail?.openInNewTab ?? false;
          const created = await createItem(
            "markdown",
            target,
            "",
            detailNewTab ? "new-tab" : "active",
          );
          await mutate("/api/graph");
          // `createItem` already opens the new note, but if the caller
          // explicitly asked for a new tab and `createItem` returned in
          // active-tab mode for any reason, the await above still leaves us
          // with the right tab focused. Keep this branch idempotent.
          void created;
        } catch (err) {
          if (typeof window !== "undefined") {
            console.error((err as Error)?.message ?? "Failed to create note");
          }
        }
      })();
    }
    window.addEventListener("obs:wikilink-click", onClick);
    return () => window.removeEventListener("obs:wikilink-click", onClick);
  }, [items, openItem, openInNewTab, createItem, requestSearch, mutate]);

  // Record every distinct activeItemId transition onto the history stack so
  // Back/Forward can replay it. Skipped while back/forward themselves are
  // driving the change (skipRecordRef = true).
  useEffect(() => {
    if (skipRecordRef.current) {
      skipRecordRef.current = false;
      return;
    }
    if (activeItemId == null) return;
    historyRef.current = historyRef.current.slice(0, historyIdxRef.current + 1);
    if (historyRef.current[historyIdxRef.current] === activeItemId) return;
    historyRef.current.push(activeItemId);
    if (historyRef.current.length > 100) historyRef.current.shift();
    historyIdxRef.current = historyRef.current.length - 1;
  }, [activeItemId]);

  const goBack = useCallback(() => {
    if (historyIdxRef.current <= 0) return;
    historyIdxRef.current -= 1;
    skipRecordRef.current = true;
    const id = historyRef.current[historyIdxRef.current];
    if (id != null) openItem(id);
  }, [openItem]);

  const goForward = useCallback(() => {
    if (historyIdxRef.current >= historyRef.current.length - 1) return;
    historyIdxRef.current += 1;
    skipRecordRef.current = true;
    const id = historyRef.current[historyIdxRef.current];
    if (id != null) openItem(id);
  }, [openItem]);

  const cycleTab = useCallback(() => {
    if (tabs.length <= 1) return;
    const idx = tabs.findIndex((t) => t.id === activeTabId);
    const next = tabs[(idx + 1) % tabs.length];
    if (next) selectTab(next.id);
  }, [tabs, activeTabId, selectTab]);

  const reopenLastClosed = useCallback(() => {
    const itemId = closedItemIdsRef.current.pop();
    if (itemId == null) return;
    openInNewTab(itemId);
  }, [openInNewTab]);

  // Daily Notes settings — drive both the filename pattern and the parent
  // folder for today's note. Falls back to ISO `YYYY-MM-DD` at the vault
  // root when settings haven't loaded yet.
  //
  // Note: `template_file_location` is intentionally NOT read here. Today's
  // daily note opens as a clean empty markdown file — only the date appears
  // (as the inline title rendered from the filename). The setting is kept
  // on the model for UI parity with Obsidian but the templater plugin
  // itself is not implemented.
  const { data: dailyNotesSettings } = useDailyNotesSettings();
  const openTodayDailyNote = useCallback(async () => {
    const fmt = dailyNotesSettings?.date_format || "YYYY-MM-DD";
    const folder = dailyNotesSettings?.new_file_location ?? "";
    const name = formatDate(new Date(), fmt);
    // Match by name + parent_path so a "2026-05-18" note at the root and the
    // same name inside `daily/` aren't treated as the same item.
    const expectedParent = folder.trim().replace(/^\/+|\/+$/g, "");
    const existing = items?.find(
      (i) =>
        i.name === name &&
        i.kind === "markdown" &&
        (i.parent_path ?? "") === expectedParent,
    );
    if (existing) {
      openItem(existing.id);
      return;
    }
    // Backend defaults markdown `initial_content` to "" — no template applied.
    await createItem("markdown", name, folder);
  }, [items, openItem, createItem, dailyNotesSettings]);

  // ---- Files & Links → "Default file to open" --------------------------------
  // Applied once per session, after the items list + Files-and-Links settings
  // have loaded AND we still have the seed empty tab (itemId == null). The
  // user manually opening anything bypasses this entirely.
  // (Settings are loaded above, before `createItem` — `filesAndLinksForCreate`
  // wraps the SAME SWR cache key so we just read its `data` here without
  // re-subscribing.)
  const filesAndLinks = filesAndLinksForCreate.data;
  const defaultFileApplied = useRef(false);
  // Persist the last-opened item id so "Last opened" mode can restore it
  // next launch.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (activeItemId == null) return;
    window.localStorage.setItem("obs:lastOpenedItem", String(activeItemId));
  }, [activeItemId]);
  useEffect(() => {
    if (defaultFileApplied.current) return;
    if (!items || !filesAndLinks) return;
    // Only apply if the user hasn't navigated yet — there should be a single
    // empty tab. If anything else is open, the user is already past the
    // initial paint and the default would be jarring.
    if (tabs.length !== 1 || tabs[0]?.itemId != null) return;
    defaultFileApplied.current = true;
    const mode = filesAndLinks.default_file_to_open;
    if (mode === "Last opened" && typeof window !== "undefined") {
      const stored = window.localStorage.getItem("obs:lastOpenedItem");
      const id = stored ? Number(stored) : NaN;
      const restored = Number.isFinite(id)
        ? items.find((i) => i.id === id)
        : undefined;
      // Only auto-restore markdown notes. Canvas/base files would land the
      // user on a non-editor surface on reload, which the user explicitly
      // didn't want — those restorations fall through to the empty editor
      // tab instead.
      if (restored && restored.kind === "markdown") {
        openItem(id);
        return;
      }
    }
    if (mode === "Daily note") {
      void openTodayDailyNote();
      return;
    }
    if (mode === "New note") {
      void createItem("markdown");
      return;
    }
    // "Specific file" — no UI to pick the specific file yet; falls through
    // to the empty tab so the user can choose manually.
  }, [
    items,
    filesAndLinks,
    tabs,
    openItem,
    openTodayDailyNote,
    createItem,
  ]);

  const handleSelectPanel = (panel: LeftPanelKey) => {
    if (leftCollapsed) {
      setLeftCollapsed(false);
      setActivePanel(panel);
      return;
    }
    if (panel === activePanel) {
      setLeftCollapsed(true);
      return;
    }
    setActivePanel(panel);
  };

  const saveTabsAsBookmarks = async (payload: {
    title: string;
    group_id: number | null;
    entries: BookmarkTabEntry[];
  }) => {
    if (payload.entries.length === 0) return;
    let targetGroupId = payload.group_id;
    if (targetGroupId == null) {
      const created = await mutationFetcher<{ id: number }, { name: string }>(
        "/api/bookmark-groups",
        { arg: { name: payload.title } },
      );
      targetGroupId = created.id;
    }
    await Promise.all(
      payload.entries.map((entry) =>
        entry.kind === "graph"
          ? mutationFetcher("/api/bookmarks", {
              arg: { kind: "graph", group_id: targetGroupId, title: "Graph" },
            })
          : mutationFetcher("/api/bookmarks", {
              arg: {
                kind: "file",
                vault_item_id: entry.itemId,
                group_id: targetGroupId,
              },
            }),
      ),
    );
    await mutate("/api/bookmarks");
  };

  // Global keyboard shortcuts go through useGlobalHotkeys → reads live
  // bindings from <HotkeyBindingsProvider>, so user rebinds in the Hotkeys
  // settings page take effect immediately. Command ids match the PRIORITY
  // hotkey catalog in @/lib/hotkeys. Suspended while the command palette /
  // quick switcher is open — Obsidian gates shortcuts on those modals so
  // typing inside the palette never triggers a background command.
  useGlobalHotkeys(
    useCallback(
      (commandId: string) => {
        switch (commandId) {
          case "command-palette:open":
            setCommandPaletteOpen(true);
            break;
          case "switcher:open":
            setQuickSwitcherOpen(true);
            break;
          case "workspace:new-tab":
            newTab();
            break;
          // `workspace:close`, `workspace:toggle-pin`,
          // `workspace:edit-file-title`, `file:create-new-file`, and
          // `backlinks:open` are handled by the `obs:command` listener
          // below. useGlobalHotkeys fires BOTH onCommand AND dispatches
          // obs:command for every match, so handling them here too would
          // double-fire — most visibly Ctrl+N creating two notes per
          // press. Keep the single dispatch path (obs:command) so the
          // button-driven entry points (EditorPane empty-state, TabContext
          // menu) stay aligned with the hotkey path.
          case "app:open-settings":
            setSettingsOpen(true);
            break;
          case "daily-notes:open-today":
            void openTodayDailyNote();
            break;
          case "app:toggle-left-sidebar":
            setLeftCollapsed((v) => !v);
            break;
          case "app:toggle-right-sidebar":
            setRightCollapsed((v) => !v);
            break;
          case "global-search:open":
            setLeftCollapsed(false);
            setActivePanel("search");
            break;
          case "workspace:next-tab":
            cycleTab();
            break;
          case "workspace:undo-close-pane":
            reopenLastClosed();
            break;
          case "app:go-back":
            goBack();
            break;
          case "app:go-forward":
            goForward();
            break;
          case "bookmarks:open":
            setLeftCollapsed(false);
            setActivePanel("bookmarks");
            break;
          // `backlinks:open` handled by the obs:command listener below to
          // avoid the double-fire described next to the workspace:* cases.
          case "outline:open":
            setRightCollapsed(false);
            setRightPanel("outline");
            break;
          case "tags:open":
            setRightCollapsed(false);
            setRightPanel("tags");
            break;
          case "random-note:open": {
            const pool = (items ?? []).filter((i) => i.kind === "markdown");
            if (pool.length === 0) break;
            const pick = pool[Math.floor(Math.random() * pool.length)];
            if (pick) openItem(pick.id);
            break;
          }
          // Editor commands (markdown:toggle-preview, editor:toggle-bold,
          // editor:toggle-italics, editor:insert-link) are handled by
          // EditorPane via its own obs:command listener.
        }
      },
      [
        activeTabId,
        closeTab,
        createItem,
        cycleTab,
        goBack,
        goForward,
        items,
        mutate,
        newTab,
        openItem,
        openTodayDailyNote,
        reopenLastClosed,
        togglePinTab,
      ],
    ),
    commandPaletteOpen || quickSwitcherOpen,
  );

  const handleRibbonAction = (action: RibbonAction) => {
    switch (action) {
      case "switcher":
        setQuickSwitcherOpen(true);
        break;
      case "command":
        setCommandPaletteOpen(true);
        break;
      case "daily":
        void openTodayDailyNote();
        break;
      case "canvas":
        void createItem("canvas", undefined, undefined, "new-tab");
        break;
      case "base":
        void createItem("base", undefined, undefined, "new-tab");
        break;
      case "graph":
        openGraphTab();
        break;
      case "template":
        // Fire the same `obs:command` the hotkey + palette + editor more-
        // menu use. EditorPane owns the gate (folder configured? markdown
        // tab? editing mode?) and either opens the picker or surfaces the
        // "no template folder" toast via `dispatchNotice`. Keeps every
        // invocation path going through one consistent handler.
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("obs:command", {
              detail: { commandId: "templates:insert" },
            }),
          );
        }
        break;
    }
  };

  // Commands surfaced in the command palette. Mirrors the full Obsidian
  // command catalog from the reference screenshots — entries without an
  // `onSelect` are intentionally inert visual stubs covering features that
  // aren't wired up yet (Bug 7's "to be disabled / implemented" set). The
  // palette modal sorts this list alphabetically at render time, so the
  // declaration order below is only for grouping during code review.
  const commands: PaletteCommand[] = useMemo(() => {
    const dispatchEditor = (commandId: string) => () => {
      if (typeof window === "undefined") return;
      window.dispatchEvent(
        new CustomEvent("obs:command", { detail: { commandId } }),
      );
    };
    // Opens the in-document Properties pane on the active note (creating the
    // section if needed) and pops the AddPropertyRow into its inline-edit
    // state with the suggestions list visible. PropertiesPane listens for
    // this event keyed by itemId so multi-pane workspaces only open the row
    // on the active note. Bails when there's no markdown item active.
    const triggerAddFileProperty = () => {
      if (typeof window === "undefined") return;
      if (activeItemId == null) return;
      window.dispatchEvent(
        new CustomEvent("obs:add-file-property", {
          detail: { itemId: activeItemId },
        }),
      );
    };
    const openVaultManager = () => {
      if (typeof window === "undefined") return;
      window.dispatchEvent(new CustomEvent("obs:open-vault-manager"));
    };
    const copyToClipboard = (text: string) => {
      if (typeof navigator === "undefined" || !navigator.clipboard) return;
      void navigator.clipboard.writeText(text);
    };
    const activeItem = activeItemId != null
      ? items?.find((it) => it.id === activeItemId) ?? null
      : null;
    const list: PaletteCommand[] = [
      // Aliases / properties
      { id: "add-alias", label: "Add alias", onSelect: triggerAddFileProperty },
      { id: "add-file-property", label: "Add file property", shortcut: "Ctrl + ;", onSelect: triggerAddFileProperty },
      { id: "clear-file-properties", label: "Clear file properties" },

      // Backlinks
      { id: "backlinks-open", label: "Backlinks: Open backlinks for the current note", onSelect: () => { setRightCollapsed(false); setRightPanel("backlinks"); } },
      { id: "backlinks-show", label: "Backlinks: Show backlinks", onSelect: () => { setRightCollapsed(false); setRightPanel("backlinks"); } },

      // Bases
      { id: "bases-create", label: "Bases: Create new base", onSelect: () => void createItem("base") },

      // Bookmarks
      { id: "bookmark-all", label: "Bookmarks: Bookmark all tabs...", onSelect: () => setBookmarkTabsOpen(true) },
      { id: "bookmark-search", label: "Bookmarks: Bookmark current search..." },
      { id: "bookmark", label: "Bookmarks: Bookmark..." },
      { id: "show-bookmarks", label: "Bookmarks: Show bookmarks", onSelect: () => { setLeftCollapsed(false); setActivePanel("bookmarks"); } },

      // Canvas
      { id: "canvas-create", label: "Canvas: Create new canvas", onSelect: () => void createItem("canvas") },

      // Change…
      { id: "change-theme", label: "Change theme...", onSelect: () => setSettingsOpen(true) },
      { id: "change-vault", label: "Change vault...", onSelect: openVaultManager },

      // Close
      { id: "close-all", label: "Close all tabs", onSelect: closeAllTabs },
      { id: "close-others", label: "Close all other tabs", onSelect: () => {
        setRoot((prevRoot) =>
          updateLeaf(prevRoot, focusedLeafId, (l) => ({
            ...l,
            tabs: l.tabs.filter((t) => t.id === l.activeTabId),
          })),
        );
      } },
      { id: "close-tab", label: "Close current tab", shortcut: "Ctrl + W", onSelect: () => closeTab(activeTabId) },
      { id: "close-window", label: "Close window", shortcut: "Ctrl + Shift + W", onSelect: () => { if (typeof window !== "undefined") window.close(); } },

      // Command palette: keepOpen so re-running "Open command palette" while
      // already inside it doesn't dismiss the surface the user is acting on
      // (matches Obsidian — selecting this command is a no-op when open).
      { id: "cmd", label: "Command palette: Open command palette", shortcut: "Ctrl + P", keepOpen: true, onSelect: () => setCommandPaletteOpen(true) },

      // Copy paths — no real filesystem path in the cloned app, so we surface
      // the vault-relative path everywhere (good enough for "Copy from vault
      // folder"; the other two fall back to the same value so the commands
      // are useful rather than silent stubs).
      { id: "copy-path-root", label: "Copy current file path from system root", onSelect: () => activeItem && copyToClipboard(`/${activeItem.path}`) },
      { id: "copy-path-vault", label: "Copy current file path from vault folder", onSelect: () => activeItem && copyToClipboard(activeItem.path) },
      { id: "copy-url", label: "Copy Obsidian URL for current file", onSelect: () => activeItem && copyToClipboard(`obsidian://open?file=${encodeURIComponent(activeItem.path)}`) },

      // Create
      { id: "new-note", label: "Create new note", shortcut: "Ctrl + N", onSelect: () => void createItem("markdown") },
      { id: "new-note-current", label: "Create new note in current tab", onSelect: () => void createItem("markdown") },
      { id: "new-note-right", label: "Create note to the right", shortcut: "Ctrl + Shift + N", onSelect: () => void createItem("markdown") },

      // Daily notes
      { id: "daily-next", label: "Daily notes: Open next daily note" },
      { id: "daily-prev", label: "Daily notes: Open previous daily note" },
      { id: "daily-today", label: "Daily notes: Open today's daily note", onSelect: () => void openTodayDailyNote() },

      // File ops
      { id: "delete-file", label: "Delete current file", onSelect: () => { if (activeItemId != null) setDeleteTarget(activeItemId); } },
      { id: "download-attachments", label: "Download attachments for current file" },
      { id: "duplicate-file", label: "Duplicate current file" },
      { id: "file-recovery", label: "File recovery: Open local history" },
      // Explicit save — flushes the debounced autosave via the focused
      // EditorPane's `editor:save-now` obs:command listener.
      { id: "save", label: "Save current file", shortcut: "Ctrl + S", onSelect: () => {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("obs:command", { detail: { commandId: "editor:save-now" } }));
        }
      } },
      // In-document find — handled by the focused EditorPane.
      { id: "search-file", label: "Search current file", shortcut: "Ctrl + F", onSelect: () => {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("obs:command", { detail: { commandId: "editor:open-search" } }));
        }
      } },

      // Files
      { id: "files-create-folder", label: "Files: Create new folder" },
      { id: "files-reveal", label: "Files: Reveal current file in navigation", onSelect: () => { setLeftCollapsed(false); setActivePanel("files"); } },
      // Disabled in the palette — the file explorer is the default left
      // panel and is always reachable via the sidebar's "Files" tab, so
      // surfacing a duplicate command here just creates a dead-end entry.
      // Kept visible (greyed) to match the reference UI's command list.
      { id: "show-files", label: "Files: Show file explorer", disabled: true },

      // Focus / navigation. Tab-by-index commands look up the Nth tab in the
      // focused leaf so they work in any pane; no-op if there's no Nth tab.
      { id: "focus-last", label: "Focus on last note" },
      // History navigation — same handlers the Ctrl+Alt+← / → hotkeys use.
      { id: "navigate-back", label: "Navigate back", shortcut: "Ctrl + Alt + ←", onSelect: () => {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("obs:command", { detail: { commandId: "app:go-back" } }));
        }
      } },
      { id: "navigate-forward", label: "Navigate forward", shortcut: "Ctrl + Alt + →", onSelect: () => {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("obs:command", { detail: { commandId: "app:go-forward" } }));
        }
      } },
      // Toggle stacked tab layout for the focused leaf — matches the
      // tab strip's right-click "Stack tabs" toggle.
      { id: "stack", label: stacked ? "Unstack tabs" : "Stack tabs", onSelect: toggleFocusedLeafStacked },
      { id: "tab-last", label: "Go to last tab", shortcut: "Ctrl + 9", onSelect: () => {
        const leaf = findLeaf(root, focusedLeafId);
        const last = leaf?.tabs[leaf.tabs.length - 1];
        if (last) selectTab(last.id);
      } },
      { id: "tab-next", label: "Go to next tab", shortcut: "Ctrl + Tab", onSelect: cycleTab },
      { id: "tab-prev", label: "Go to previous tab", shortcut: "Ctrl + Shift + Tab", onSelect: () => {
        const leaf = findLeaf(root, focusedLeafId);
        if (!leaf) return;
        const idx = leaf.tabs.findIndex((t) => t.id === leaf.activeTabId);
        const prev = leaf.tabs[(idx - 1 + leaf.tabs.length) % leaf.tabs.length];
        if (prev) selectTab(prev.id);
      } },
      { id: "tab-1", label: "Go to tab #1", shortcut: "Ctrl + 1", onSelect: () => {
        const leaf = findLeaf(root, focusedLeafId);
        if (leaf?.tabs[0]) selectTab(leaf.tabs[0].id);
      } },
      { id: "tab-2", label: "Go to tab #2", shortcut: "Ctrl + 2", onSelect: () => {
        const leaf = findLeaf(root, focusedLeafId);
        if (leaf?.tabs[1]) selectTab(leaf.tabs[1].id);
      } },
      { id: "tab-3", label: "Go to tab #3", shortcut: "Ctrl + 3", onSelect: () => {
        const leaf = findLeaf(root, focusedLeafId);
        if (leaf?.tabs[2]) selectTab(leaf.tabs[2].id);
      } },

      // Graph
      { id: "graph", label: "Graph view: Open graph view", shortcut: "Ctrl + G", onSelect: openGraphTab },
      { id: "graph-local", label: "Graph view: Open local graph" },

      // Vaults / windows
      { id: "manage-vaults", label: "Manage vaults", onSelect: openVaultManager },
      { id: "move-file", label: "Move current file to another folder", onSelect: () => { if (activeItemId != null) setMoveTarget(activeItemId); } },
      { id: "new-tab", label: "New tab", shortcut: "Ctrl + T", onSelect: newTab },
      { id: "new-window", label: "New window" },
      { id: "merge-file", label: "Note composer: Merge current file with another file...", onSelect: () => { if (activeItemId != null) setMergeTarget(activeItemId); } },

      // Open
      { id: "open-help", label: "Open help", shortcut: "F1" },
      { id: "open-default", label: "Open in default app" },
      { id: "open-sandbox", label: "Open sandbox vault" },
      { id: "settings", label: "Open settings", shortcut: "Ctrl + ,", onSelect: () => setSettingsOpen(true) },
      { id: "open-vault", label: "Open vault...", onSelect: openVaultManager },
      // Export to PDF — surfaced for parity with the reference UI but
      // disabled until an actual renderer is wired.
      { id: "export-pdf", label: "Export to PDF...", disabled: true },

      // Outgoing / outline / properties
      { id: "outgoing-open", label: "Outgoing links: Open outgoing links for the current file", onSelect: () => { setRightCollapsed(false); setRightPanel("outgoing"); } },
      { id: "outgoing-show", label: "Outgoing links: Show outgoing links", onSelect: () => { setRightCollapsed(false); setRightPanel("outgoing"); } },
      { id: "outline-open", label: "Outline: Open outline of the current file", onSelect: () => { setRightCollapsed(false); setRightPanel("outline"); } },
      { id: "outline-show", label: "Outline: Show outline", onSelect: () => { setRightCollapsed(false); setRightPanel("outline"); } },
      { id: "props-all", label: "Properties view: Show all properties", onSelect: () => { setRightCollapsed(false); setRightPanel("properties"); } },
      { id: "props-file", label: "Properties view: Show file properties", onSelect: () => { setRightCollapsed(false); setRightPanel("properties"); } },

      // Quick switcher
      { id: "qsw", label: "Quick switcher: Open quick switcher", shortcut: "Ctrl + O", onSelect: () => setQuickSwitcherOpen(true) },

      // App / misc
      { id: "reload", label: "Reload app without saving", onSelect: () => { if (typeof window !== "undefined") window.location.reload(); } },
      { id: "rename", label: "Rename file", shortcut: "F2", onSelect: () => { if (activeItemId != null) { setRenameError(null); setRenameTarget(activeItemId); } } },
      { id: "reset-zoom", label: "Reset zoom" },
      { id: "reveal-finder", label: "Reveal in Finder" },
      { id: "search", label: "Search: Search in all files", shortcut: "Ctrl + Shift + F", onSelect: () => { setLeftCollapsed(false); setActivePanel("search"); } },
      { id: "debug-info", label: "Show debug info" },
      { id: "release-notes", label: "Show release notes" },
      { id: "sync-setup", label: "Sync: Set up Sync" },
      { id: "tags", label: "Tags view: Show tags", onSelect: () => { setRightCollapsed(false); setRightPanel("tags"); } },

      // Templates plugin: dispatched to the focused EditorPane, which opens
      // the InsertTemplateModal. Gated there (markdown + non-reading only),
      // so the palette entry is unconditional — invoking it from a canvas
      // or reading view is a silent no-op rather than an error.
      { id: "templates:insert", label: "Templates: Insert template", onSelect: dispatchEditor("templates:insert") },

      // Toggles
      { id: "show-ribbon", label: "Show ribbon", onSelect: () => setRibbonShown(true) },
      { id: "hide-ribbon", label: "Hide ribbon", onSelect: () => setRibbonShown(false) },
      { id: "toggle-default-mode", label: "Toggle default mode for new tabs" },
      { id: "toggle-left", label: "Toggle left sidebar", onSelect: () => setLeftCollapsed((v) => !v) },
      { id: "toggle-theme", label: "Toggle light/dark mode" },
      { id: "toggle-line-numbers", label: "Toggle line numbers" },
      { id: "toggle-readable-width", label: "Toggle readable line length" },
      { id: "toggle-ribbon", label: "Toggle ribbon", onSelect: () => setRibbonShown((v) => !v) },
      { id: "toggle-right", label: "Toggle right sidebar", onSelect: () => setRightCollapsed((v) => !v) },
      { id: "toggle-spellcheck", label: "Toggle spellcheck" },

      // Undo / zoom
      { id: "undo-close-tab", label: "Undo close tab", shortcut: "Ctrl + Shift + T", onSelect: reopenLastClosed },
      { id: "zoom-in", label: "Zoom in" },
      { id: "zoom-out", label: "Zoom out" },
    ];
    return list;
  }, [
    activeItemId,
    activeTabId,
    closeAllTabs,
    closeTab,
    createItem,
    cycleTab,
    focusedLeafId,
    items,
    newTab,
    openGraphTab,
    openTodayDailyNote,
    reopenLastClosed,
    root,
    selectTab,
    stacked,
    toggleFocusedLeafStacked,
  ]);

  // When there's only one leaf in the workspace, host its tab strip directly
  // in the window TitleBar — no need for an extra per-pane ribbon since the
  // single pane fills the editor area. As soon as the user splits, the tab
  // strip moves into the per-pane ribbon (see LeafContent) and the TitleBar
  // sheds it — matches Obsidian's chrome where each split gets its own
  // ribbon but the sidebar-toggle / right-panel chrome stays window-level.
  const allLeaves = collectLeaves(root);
  const isSingleLeaf = allLeaves.length === 1;
  const rootLeaf = isSingleLeaf ? allLeaves[0] : null;

  const tabsArea: React.ReactNode = rootLeaf ? (
    <TabStrip
      tabs={rootLeaf.tabs}
      activeTabId={rootLeaf.activeTabId}
      onSelectTab={(id) => {
        setFocusedLeafId(rootLeaf.id);
        setRoot((prev) =>
          updateLeaf(prev, rootLeaf.id, (l) => ({ ...l, activeTabId: id })),
        );
      }}
      onCloseTab={(id) => closeTabInLeaf(rootLeaf.id, id)}
      onTogglePinTab={(id) => {
        setFocusedLeafId(rootLeaf.id);
        setRoot((prev) =>
          updateLeaf(prev, rootLeaf.id, (l) => {
            const next = l.tabs.map((t) =>
              t.id === id ? { ...t, pinned: !t.pinned } : t,
            );
            return {
              ...l,
              tabs: [...next].sort(
                (a, b) =>
                  Number(b.pinned ?? false) - Number(a.pinned ?? false),
              ),
            };
          }),
        );
      }}
      onReorderTab={(fromId, toId) => {
        if (fromId === toId) return;
        setRoot((prev) =>
          updateLeaf(prev, rootLeaf.id, (l) => {
            const fromIdx = l.tabs.findIndex((t) => t.id === fromId);
            const toIdx = l.tabs.findIndex((t) => t.id === toId);
            if (fromIdx < 0 || toIdx < 0) return l;
            const next = [...l.tabs];
            const [moved] = next.splice(fromIdx, 1);
            const insertAt = next.findIndex((t) => t.id === toId);
            next.splice(insertAt, 0, moved);
            return {
              ...l,
              tabs: [...next].sort(
                (a, b) =>
                  Number(b.pinned ?? false) - Number(a.pinned ?? false),
              ),
            };
          }),
        );
      }}
      onNewTab={() => {
        setFocusedLeafId(rootLeaf.id);
        const id = nextId();
        setRoot((prev) =>
          updateLeaf(prev, rootLeaf.id, (l) => ({
            ...l,
            tabs: [...l.tabs, { id, itemId: null }],
            activeTabId: id,
          })),
        );
      }}
    />
  ) : undefined;

  return (
    // CSS `zoom` scales rendering but does NOT change the element's CSS box,
    // so `100vh` + `zoom: 1.5` renders as 150vh visually and overflows the
    // viewport (and 50vh of empty space at zoom: 0.5). Compensate by
    // shrinking the CSS box to `100 / zoomFactor` of the viewport so the
    // scaled rendering lands exactly at 100vh × 100vw on every zoom level.
    // Replaces the old `h-screen w-screen` classes with explicit inline
    // dimensions to keep them coupled to the zoom factor.
    <div
      className="flex flex-col bg-obs-bg text-obs-textNormal font-sans"
      style={{
        zoom: zoomFactor,
        width: `${100 / zoomFactor}vw`,
        height: `${100 / zoomFactor}vh`,
      }}
    >
      {showTabTitleBar ? (
        <TitleBar
          activePanel={activePanel}
          leftCollapsed={leftCollapsed}
          rightCollapsed={rightCollapsed}
          tabs={tabs}
          activeTabId={activeTabId}
          stacked={stacked}
          rightPanel={rightPanel}
          onToggleLeft={() => setLeftCollapsed((v) => !v)}
          onToggleRight={() => setRightCollapsed((v) => !v)}
          onSelectPanel={handleSelectPanel}
          onSelectTab={selectTab}
          onCloseTab={closeTab}
          onTogglePinTab={togglePinTab}
          onReorderTab={reorderTab}
          onNewTab={newTab}
          onToggleStacked={toggleFocusedLeafStacked}
          onCloseAllTabs={closeAllTabs}
          onBookmarkTabs={() => setBookmarkTabsOpen(true)}
          onSelectRightPanel={(p) => {
            setRightPanel(p);
            setRightCollapsed(false);
          }}
          tabsArea={tabsArea}
        />
      ) : null}
      <div className="flex-1 flex min-h-0">
        {ribbonShown ? (
          <ActivityBar
            visible={ribbonVisible}
            leftCollapsed={leftCollapsed}
            onAction={handleRibbonAction}
            onToggleVisible={(action) =>
              setRibbonVisible((prev) => ({ ...prev, [action]: !prev[action] }))
            }
            onHide={() => setRibbonShown(false)}
            onToggleLeft={() => setLeftCollapsed((v) => !v)}
          />
        ) : null}
        {!leftCollapsed && (
<>
  <LeftSidebar
    activePanel={activePanel}
    activeItemId={activeItemId}
    onSelectItem={openItem}
    onOpenInNewTab={openInNewTab}
    onOpenToRight={openItemToRight}
    onOpenInNewWindow={openItemInNewWindow}
    onDuplicate={duplicateItem}
    onRequestMove={requestMove}
    onRequestBookmark={requestBookmark}
    onRequestDelete={requestDelete}
    onMoveItem={moveItem}
    onCreateItem={(kind, parentPath) =>
      // Root `+` toolbar (no parentPath) → spawn a new tab for the
      // new note so the user's current document isn't replaced —
      // matches Obsidian and the rest of the create surfaces
      // (palette / hotkey / context menu all already use
      // "new-tab"). Folder context-menu create (parentPath set)
      // → silent so the user keeps their current tab (bugs 31 +
      // 32 in QA).
      createItem(kind, undefined, parentPath, parentPath ? "none" : "new-tab")
    }
    searchRequest={searchRequest}
    onRequestSearch={requestSearch}
    onOpenGraph={openGraphTab}
    onOpenSettings={() => setSettingsOpen(true)}
    width={leftSidebarWidth}
  />
  {/* Resize handle for left sidebar */}
  <div
    onMouseDown={handleResizeMouseDown}
    className="w-1 bg-white/[0.06] hover:bg-obs-accent/60 cursor-col-resize transition-colors hover:shadow-md"
    title="Drag to resize sidebar"
    style={{ flex: "0 0 4px", background: "rgba(255,255,255,0.06)" }}
  />
</>

        )}
        {/* Editor column wrapping PaneRenderer + the workspace-level footer
            slot. The slot lives BELOW every split so the focused leaf's
            EditorPane can portal its status bar into it — bugs 12 + 13 in QA:
            one footer pinned at the bottom-right of the editor area
            regardless of how the user has split the workspace. */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <PaneRenderer
          node={root}
          focusedLeafId={focusedLeafId}
          renderLeaf={(leaf, isFocused) => (
            <LeafContent
              leaf={leaf}
              isFocused={isFocused}
              isOnlyLeaf={isSingleLeaf}
              onFocusLeaf={setFocusedLeafId}
              onNewLeafTab={(leafId) => {
                setFocusedLeafId(leafId);
                const id = nextId();
                setRoot((prev) =>
                  updateLeaf(prev, leafId, (l) => ({
                    ...l,
                    tabs: [...l.tabs, { id, itemId: null }],
                    activeTabId: id,
                  })),
                );
              }}
              onSelectLeafTab={(leafId, tabId) => {
                setFocusedLeafId(leafId);
                setRoot((prev) =>
                  updateLeaf(prev, leafId, (l) => ({
                    ...l,
                    activeTabId: tabId,
                  })),
                );
              }}
              onCloseLeafTab={closeTabInLeaf}
              onTogglePinLeafTab={(leafId, tabId) => {
                setFocusedLeafId(leafId);
                setRoot((prev) =>
                  updateLeaf(prev, leafId, (l) => {
                    const next = l.tabs.map((t) =>
                      t.id === tabId ? { ...t, pinned: !t.pinned } : t,
                    );
                    return {
                      ...l,
                      tabs: [...next].sort(
                        (a, b) =>
                          Number(b.pinned ?? false) - Number(a.pinned ?? false),
                      ),
                    };
                  }),
                );
              }}
              onReorderLeafTab={(leafId, fromId, toId) => {
                if (fromId === toId) return;
                setRoot((prev) =>
                  updateLeaf(prev, leafId, (l) => {
                    const fromIdx = l.tabs.findIndex((t) => t.id === fromId);
                    const toIdx = l.tabs.findIndex((t) => t.id === toId);
                    if (fromIdx < 0 || toIdx < 0) return l;
                    const next = [...l.tabs];
                    const [moved] = next.splice(fromIdx, 1);
                    const insertAt = next.findIndex((t) => t.id === toId);
                    next.splice(insertAt, 0, moved);
                    return {
                      ...l,
                      tabs: [...next].sort(
                        (a, b) =>
                          Number(b.pinned ?? false) - Number(a.pinned ?? false),
                      ),
                    };
                  }),
                );
              }}
              onToggleLeafStacked={(leafId) => {
                setFocusedLeafId(leafId);
                setRoot((prev) =>
                  updateLeaf(prev, leafId, (l) => ({
                    ...l,
                    stacked: !(l.stacked ?? false),
                  })),
                );
              }}
              navBack={navBack}
              navForward={navForward}
              onSelectItem={openItemFromGraph}
            />
          )}
        />
        <WorkspaceStatusBar
          focusedItemId={activeItemId}
          focusedTabKind={
            activeTab?.kind === "graph"
              ? "graph"
              : ((items?.find((it) => it.id === activeItemId)?.kind ?? null) as
                  | "markdown"
                  | "canvas"
                  | "base"
                  | "folder"
                  | null)
          }
        />
        </div>
        {!rightCollapsed && (
          <RightSidebar
            activePanel={rightPanel}
            activeItemId={activeItemId}
            onSelectItem={openItem}
            onRequestSearch={requestSearch}
            currentSearchQuery={searchRequest?.value ?? ""}
          />
        )}
      </div>

      <BookmarkTabsModal
        open={bookmarkTabsOpen}
        tabs={tabs}
        groups={bookmarkGroups}
        onClose={() => setBookmarkTabsOpen(false)}
        onSave={saveTabsAsBookmarks}
      />

      <QuickSwitcherModal
        open={quickSwitcherOpen}
        onClose={() => setQuickSwitcherOpen(false)}
        onOpenItem={openItem}
        onOpenItemInNewTab={openInNewTab}
        onCreate={async (name) => {
          await createItem("markdown", name, undefined, "new-tab");
        }}
      />

      <CommandPaletteModal
        open={commandPaletteOpen}
        commands={commands}
        onClose={() => setCommandPaletteOpen(false)}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />

      {/* Top-right transient toast renderer — driven by `dispatchNotice()`
          from `@/lib/notice`. Used by the "Insert template" entry points
          when the templates folder isn't configured. */}
      <NoticeOverlay />

      <RenameDialog
        open={renameTarget != null}
        initialName={
          items?.find((i) => i.id === renameTarget)?.name ?? ""
        }
        error={renameError}
        onClose={() => {
          setRenameError(null);
          setRenameTarget(null);
        }}
        onSubmit={submitRename}
      />

      <MoveFileModal
        open={moveTarget != null}
        itemId={moveTarget}
        currentParentPath={
          items?.find((i) => i.id === moveTarget)?.parent_path ?? ""
        }
        onClose={() => setMoveTarget(null)}
        onMove={submitMove}
        onCreateAndMove={submitCreateAndMove}
      />

      <BookmarkModal
        open={bookmarkTarget != null}
        item={bookmarkTarget}
        groups={bookmarkGroups}
        existing={
          bookmarkTarget
            ? (bookmarksData?.bookmarks ?? []).find(
                (b) => b.item?.id === bookmarkTarget.id,
              ) ?? null
            : null
        }
        onClose={() => setBookmarkTarget(null)}
        onSave={saveBookmarkForTarget}
        onRemove={removeBookmarkForTarget}
      />

      <MergeFileModal
        open={mergeTarget != null}
        sourceItemId={mergeTarget}
        onClose={() => setMergeTarget(null)}
        onMerge={submitMerge}
      />

      <MergeFileDialog
        open={pendingMerge != null}
        sourceLabel={(() => {
          if (!pendingMerge) return "";
          const it = items?.find((i) => i.id === pendingMerge.sourceId);
          return it?.name ?? "this file";
        })()}
        destLabel={(() => {
          if (!pendingMerge) return "";
          const it = items?.find((i) => i.id === pendingMerge.destId);
          return it?.name ?? "destination";
        })()}
        onClose={() => setPendingMerge(null)}
        onConfirm={async (dontAskAgain) => {
          const target = pendingMerge;
          setPendingMerge(null);
          if (!target) return;
          if (dontAskAgain) {
            setSkipMergeConfirm(true);
            if (typeof window !== "undefined") {
              try {
                window.localStorage.setItem("obs:skip-merge-confirm", "1");
              } catch {
                /* quota / private mode — ignore */
              }
            }
          }
          await performMerge(target.sourceId, target.destId);
        }}
      />

      <DeleteFileDialog
        open={deleteTarget != null}
        fileLabel={(() => {
          const it = items?.find((i) => i.id === deleteTarget);
          if (!it) return "this file";
          const extByKind: Record<string, string> = {
            markdown: ".md",
            canvas: ".canvas",
            base: ".base",
            folder: "",
          };
          return `${it.name}${extByKind[it.kind] ?? ""}`;
        })()}
        isFolder={(() => {
          const it = items?.find((i) => i.id === deleteTarget);
          return it?.kind === "folder";
        })()}
        // Walk the items list for descendants. The non-empty warning only
        // shows when at least one item lives under the target folder's path.
        isFolderEmpty={(() => {
          const it = items?.find((i) => i.id === deleteTarget);
          if (!it || it.kind !== "folder") return true;
          const prefix = `${it.path}/`;
          return !(items ?? []).some((c) => c.path.startsWith(prefix));
        })()}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async (dontAskAgain) => {
          const id = deleteTarget;
          setDeleteTarget(null);
          if (dontAskAgain && generalSettings && !skipDeleteConfirm) {
            // Persist via the shared `/api/settings/general` cache so the
            // Settings modal (and any other SWR consumer) immediately sees
            // the new value. Errors silently roll back — matches the prior
            // best-effort `localStorage.setItem` behavior.
            void mutateGeneralSettings(
              async () =>
                mutationFetcher(
                  GENERAL_SETTINGS_ENDPOINT,
                  { arg: { skip_delete_confirm: true } },
                  "PATCH",
                ),
              {
                optimisticData: {
                  ...generalSettings,
                  skip_delete_confirm: true,
                },
                rollbackOnError: true,
                revalidate: false,
              },
            ).catch(() => {
              // Silent — SWR rolls back.
            });
          }
          if (id != null) await runDelete(id);
        }}
      />
    </div>
  );
}
