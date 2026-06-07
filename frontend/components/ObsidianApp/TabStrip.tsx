"use client";

import { Pin, Plus, Workflow, X } from "lucide-react";
import { useRef } from "react";
import useSWR from "swr";

import { fetcher } from "@/lib/fetcher";
import { usePreviewTrigger } from "./HoverPreview";
import { TabContextMenu } from "./menus/TabContextMenu";
import type { BookmarksResponse, Tab, VaultItem } from "./types";

const DRAG_MIME = "application/x-obs-tab-id";

type Props = {
  tabs: Tab[];
  activeTabId: number;
  onSelectTab: (id: number) => void;
  onCloseTab: (id: number) => void;
  onTogglePinTab: (id: number) => void;
  onReorderTab: (fromId: number, toId: number) => void;
  onNewTab: () => void;
};

/**
 * Per-leaf tab strip — one row of clickable tabs + a `+` new-tab button.
 * Each leaf in the pane tree renders its own strip above its editor so a
 * split workspace shows one tab row per pane. Right-click on a tab opens the
 * shared TabContextMenu, whose actions dispatch `obs:command` window events
 * — the shell-level listener routes them to pin / split / close / etc.
 */
export function TabStrip({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onTogglePinTab,
  onReorderTab,
  onNewTab,
}: Props) {
  const { data: items } = useSWR<VaultItem[]>("/api/vault/items", fetcher);
  // Shared SWR cache with BookmarksPanel — no duplicate fetch. Used to flip
  // the right-click menu's "Bookmark…" entry to "Edit bookmark" when the
  // tab's underlying file is already bookmarked.
  const { data: bookmarksData } = useSWR<BookmarksResponse>(
    "/api/bookmarks",
    fetcher,
  );
  const bookmarkedItemIds = new Set<number>();
  for (const b of bookmarksData?.bookmarks ?? []) {
    if (b.kind === "file" && b.item?.id != null) bookmarkedItemIds.add(b.item.id);
  }
  const titleFor = (tab: Tab): string => {
    if (tab.kind === "graph") return "Graph view";
    if (tab.itemId == null) return "New tab";
    return items?.find((i) => i.id === tab.itemId)?.name ?? "New tab";
  };
  // Resolve the vault item kind for the right-click menu — lets it render
  // a `.base`-specific layout (no Merge / Find / Reading view / …) without
  // the menu itself having to look up vault items.
  const kindFor = (tab: Tab): VaultItem["kind"] | undefined => {
    if (tab.kind === "graph" || tab.itemId == null) return undefined;
    return items?.find((i) => i.id === tab.itemId)?.kind;
  };
  const isBookmarked = (tab: Tab): boolean =>
    tab.kind !== "graph" && tab.itemId != null && bookmarkedItemIds.has(tab.itemId);

  return (
    // Inline tab row — lives inside the TitleBar's middle slot, sharing the
    // 40px chrome row with the panel-switcher icons (left) and tab actions
    // (right). `items-end` keeps tabs hugging the bottom edge so the active
    // tab's rounded top reads as a tab, not a pill.
    //
    // Overflow is hidden (no scrollbar) — matches Obsidian, which shrinks
    // tabs together with the row so the `+` button always stays inline.
    // The full tab list lives in the chevron dropdown (Menu.tsx applies
    // `max-h-[80vh] overflow-y-auto` so it scrolls inside the viewport).
    // Bug 162.
    <div className="h-full w-full flex items-end px-2 overflow-hidden">
      {tabs.map((tab, idx) => (
        <TabEntry
          key={tab.id}
          tab={tab}
          title={titleFor(tab)}
          itemKind={kindFor(tab)}
          tabCount={tabs.length}
          isLastTab={idx === tabs.length - 1}
          bookmarked={isBookmarked(tab)}
          isCurrent={tab.id === activeTabId}
          onSelect={onSelectTab}
          onClose={onCloseTab}
          onTogglePin={onTogglePinTab}
          onReorder={onReorderTab}
        />
      ))}
      <button
        onClick={onNewTab}
        className="w-7 h-[32px] ml-1 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.067] shrink-0"
        aria-label="New tab"
        title="New tab"
      >
        <Plus className="w-[18px] h-[18px]" strokeWidth={1.5} />
      </button>
    </div>
  );
}

type TabEntryProps = {
  tab: Tab;
  title: string;
  /** Resolved vault item kind — passed to TabContextMenu so it can render
   *  a `.base`-specific layout. Optional / undefined for graph or new tabs. */
  itemKind?: VaultItem["kind"];
  /** Total tabs in this leaf — forwarded to TabContextMenu so it can hide
   *  "Close others" / "Close all" on a single-tab leaf. */
  tabCount: number;
  /** True when this is the rightmost tab — drops "Close tabs after" from
   *  the right-click menu since it would be a no-op. */
  isLastTab?: boolean;
  /** True when the underlying vault item is already bookmarked — flips the
   *  TabContextMenu's "Bookmark…" entry to "Edit bookmark". */
  bookmarked?: boolean;
  isCurrent: boolean;
  onSelect: (id: number) => void;
  onClose: (id: number) => void;
  onTogglePin: (id: number) => void;
  onReorder: (fromId: number, toId: number) => void;
};

function TabEntry({
  tab,
  title,
  itemKind,
  tabCount,
  isLastTab = false,
  bookmarked = false,
  isCurrent,
  onSelect,
  onClose,
  onTogglePin,
  onReorder,
}: TabEntryProps) {
  const tabRef = useRef<HTMLDivElement>(null);

  // Hover-preview for the tab header. Vault-backed tabs only — "New tab" /
  // graph view have no preview target. Enabled flag short-circuits.
  const previewProps = usePreviewTrigger({
    context: "tab_header",
    itemId: tab.kind === "graph" ? null : tab.itemId,
    enabled: tab.kind !== "graph" && tab.itemId != null,
  });

  // Clicking the chevron synthesises a contextmenu event on the tab body
  // so the Radix ContextMenuTrigger inside TabContextMenu opens — same UX
  // for right-click and chevron-click.
  const openMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = tabRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        view: window,
        button: 2,
        buttons: 2,
        clientX: r.left + r.width / 2,
        clientY: r.bottom,
      }),
    );
  };

  const handleAction = (_commandId: string) => {
    // Every TabContextMenu action — close, pin, split, rename, delete, etc.
    // — routes through the shared `obs:command` bus dispatched by `fire()`
    // inside the menu. The shell-level listener in ObsidianApp owns the
    // actual mutation. Re-dispatching here (the old `onClose(tab.id)` /
    // `onTogglePin(tab.id)` calls) double-fired the toggle and made Pin /
    // Close from the right-click menu silently no-op (bug 44 in QA).
  };

  return (
    <TabContextMenu
      tabId={tab.id}
      itemKind={itemKind}
      pinned={!!tab.pinned}
      tabCount={tabCount}
      isLastTab={isLastTab}
      bookmarked={bookmarked}
      onAction={handleAction}
    >
      <div
        ref={tabRef}
        role="tab"
        aria-selected={isCurrent}
        tabIndex={isCurrent ? 0 : -1}
        // Tab dragging / reordering is disabled per spec — the user can
        // still close, pin, and rearrange via the right-click menu, but
        // dragging a tab around the strip is intentionally not supported.
        onClick={() => onSelect(tab.id)}
        // Double-click anywhere on the tab opens the context menu — replaces
        // the chevron button. Single-click still selects the tab; the dblclick
        // browser event always fires AFTER the two underlying clicks, so the
        // select-then-open ordering matches what the user expects.
        onDoubleClick={openMenu}
        onContextMenuCapture={() => onSelect(tab.id)}
        {...previewProps}
        // Every tab in the strip shares the row equally — `flex-1 basis-0`
        // distributes the available width without favoring any tab, so a
        // pane with three tabs gives each ~33% and a pane with ten gives
        // each ~10%. `max-w-[200px]` keeps a single-tab pane from
        // stretching the lone tab edge-to-edge; `min-w-0` lets the label
        // truncate gracefully under heavy load so the `+` button stays
        // inline next to the tabs. The chevron dropdown lists every tab
        // (with its own scrollable viewport) for navigation.
        className={`group flex flex-1 items-center h-[32px] mr-1 rounded-t-md gap-1 cursor-pointer pl-3 pr-1 min-w-0 basis-0 max-w-[200px] text-[12.5px] outline-none ${
          isCurrent
            ? "bg-obs-bg text-obs-textNormal"
            : "bg-transparent text-obs-textMuted hover:bg-white/[0.04]"
        }`}
        title={title}
      >
        {tab.kind === "graph" ? (
          <Workflow
            className="w-3.5 h-3.5 text-obs-textFaint shrink-0"
            strokeWidth={1.5}
            aria-label="Graph view"
          />
        ) : null}
        <span className="truncate flex-1">{title}</span>
        {tab.pinned ? (
          // Pinned tabs swap the close button for a purple pin glyph in the
          // accent color — matches Obsidian's visual where the pin replaces
          // the × at the right end of the tab. Lucide's `Pin` already paints
          // the needle down-right, so no rotation is needed for the
          // canonical orientation.
          <button
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin(tab.id);
            }}
            className="w-5 h-5 flex items-center justify-center rounded text-obs-accent hover:bg-white/10 shrink-0"
            aria-label="Unpin tab"
            title="Pinned — click to unpin"
          >
            <Pin
              className="w-3.5 h-3.5"
              strokeWidth={2}
              fill="currentColor"
            />
          </button>
        ) : (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onClose(tab.id);
            }}
            className="w-5 h-5 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/10 shrink-0"
            aria-label="Close tab"
          >
            <X className="w-3.5 h-3.5" strokeWidth={2} />
          </button>
        )}
      </div>
    </TabContextMenu>
  );
}
