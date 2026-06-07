"use client";

import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import {
  Archive,
  ChevronDown,
  FolderClosed,
  Layers,
  ListTree,
  Search,
  Tags,
} from "lucide-react";
import {
  BacklinksIcon,
  Bookmark,
  OutgoingLinksIcon,
  Pin,
  SidebarRightIcon,
  SidebarToggleIcon,
  X,
} from "@/components/icons/AppIcons";
import { fetcher } from "@/lib/fetcher";
import { Menu, type MenuItem } from "./Menu";
import { TabContextMenu } from "./menus/TabContextMenu";
import type { LeftPanelKey } from "./ObsidianApp";
import type { RightPanelKey, Tab, VaultItem } from "./types";

// All chrome icons (navbar, toolbar, activity bar) share the same `textMuted`
// resting color as the file-tree text — Obsidian uses one consistent muted
// shade for inactive chrome. Hover/active bump to `textNormal`.
const headerBtn =
  "flex items-center justify-center w-8 h-8 rounded text-obs-textMuted hover:text-obs-textNormal hover:bg-white/[0.067]";

const headerBtnActive =
  "flex items-center justify-center w-8 h-8 rounded text-obs-textNormal bg-white/[0.067]";

type Props = {
  activePanel: LeftPanelKey;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  tabs: Tab[];
  activeTabId: number;
  stacked: boolean;
  rightPanel: RightPanelKey;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onSelectPanel: (panel: LeftPanelKey) => void;
  onSelectTab: (id: number) => void;
  onCloseTab: (id: number) => void;
  onTogglePinTab: (id: number) => void;
  onReorderTab: (fromId: number, toId: number) => void;
  onNewTab: () => void;
  onToggleStacked: () => void;
  onCloseAllTabs: () => void;
  onBookmarkTabs: () => void;
  onSelectRightPanel: (panel: RightPanelKey) => void;
  /**
   * Slot for the per-leaf tab strips. Rendered between the panel-switcher
   * icons (left) and the right-side actions, so the file-name tabs share the
   * top row with the panel switcher — matching Obsidian. The shell passes a
   * PaneRenderer that mirrors the editor's pane tree so split tab rows align
   * with their editors below. When omitted, falls back to a flex spacer.
   */
  tabsArea?: React.ReactNode;
};

type PanelIcon = React.ComponentType<{ className?: string; strokeWidth?: number }>;

const RIGHT_PANELS: { key: RightPanelKey; label: string; tooltip: (name: string) => string; Icon: PanelIcon }[] = [
  { key: "backlinks", label: "Backlinks", tooltip: (n) => `Backlinks for ${n}`, Icon: BacklinksIcon },
  { key: "outgoing", label: "Outgoing links", tooltip: (n) => `Outgoing links from ${n}`, Icon: OutgoingLinksIcon },
  { key: "tags", label: "Tags", tooltip: () => "Tags", Icon: Tags },
  { key: "properties", label: "All properties", tooltip: () => "All properties", Icon: Archive },
  { key: "outline", label: "Outline", tooltip: (n) => `Outline of ${n}`, Icon: ListTree },
];

export function TitleBar({
  activePanel,
  leftCollapsed,
  rightCollapsed,
  tabs,
  activeTabId,
  stacked,
  rightPanel,
  onToggleLeft,
  onToggleRight,
  onSelectPanel,
  onSelectTab,
  onCloseTab,
  onTogglePinTab,
  onReorderTab,
  onNewTab,
  onToggleStacked,
  onCloseAllTabs,
  onBookmarkTabs,
  onSelectRightPanel,
  tabsArea,
}: Props) {
  const { data: items } = useSWR<VaultItem[]>("/api/vault/items", fetcher);
  const [tabsMenuOpen, setTabsMenuOpen] = useState(false);
  const isActive = (panel: LeftPanelKey) => !leftCollapsed && activePanel === panel;

  // Single-open-dropdown coordination — when a split pane opens its tab-
  // actions menu it broadcasts `obs:tab-menu-open`; the title-bar dropdown
  // listens and closes itself so only one menu is ever visible. Bug 162.
  useEffect(() => {
    if (!tabsMenuOpen) return;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail !== "titlebar") setTabsMenuOpen(false);
    };
    window.addEventListener("obs:tab-menu-open", handler);
    return () => window.removeEventListener("obs:tab-menu-open", handler);
  }, [tabsMenuOpen]);

  const toggleTabsMenu = () => {
    setTabsMenuOpen((v) => {
      const next = !v;
      if (next) {
        window.dispatchEvent(
          new CustomEvent("obs:tab-menu-open", { detail: "titlebar" }),
        );
      }
      return next;
    });
  };

  const titleFor = (tab: Tab): string => {
    if (tab.itemId == null) return "New tab";
    return items?.find((i) => i.id === tab.itemId)?.name ?? "New tab";
  };
  // Same kind lookup the TabStrip uses — lets TabContextMenu render a
  // `.base`-specific layout (no Reading view / Find / Replace / etc.).
  const kindFor = (tab: Tab): VaultItem["kind"] | undefined => {
    if (tab.itemId == null) return undefined;
    return items?.find((i) => i.id === tab.itemId)?.kind;
  };
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const activeTabTitle = activeTab ? titleFor(activeTab) : "";

  const bookmarkableCount = tabs.filter((t) => t.itemId != null).length;
  // Layout matches Obsidian: Stack / Bookmark / Close all sit together,
  // single separator, then the full tab list. Bug 162.
  const tabsMenuItems: MenuItem[] = [
    {
      kind: "item",
      label: stacked ? "Unstack tabs" : "Stack tabs",
      icon: Layers,
      onSelect: onToggleStacked,
    },
    {
      kind: "item",
      label: `Bookmark ${bookmarkableCount} tab${bookmarkableCount === 1 ? "" : "s"}...`,
      icon: Bookmark,
      onSelect: onBookmarkTabs,
      disabled: bookmarkableCount === 0,
    },
    { kind: "item", label: "Close all", icon: X, onSelect: onCloseAllTabs },
    { kind: "separator" },
    ...tabs.map<MenuItem>((t) => ({
      kind: "item" as const,
      label: titleFor(t),
      icon: FolderClosed,
      checked: t.id === activeTabId,
      onSelect: () => onSelectTab(t.id),
    })),
  ];

  return (
    <div className="h-[40px] flex items-center bg-obs-bgSecondary border-b border-black/40 select-none">
      {/* Left section — panel switcher icons (Folder / Search / Bookmark)
          followed by the left-sidebar expand/collapse toggle. Matches the
          original Obsidian sequence: Folder, Search, Bookmark, ExpandCollapse,
          then a thin vertical separator before the tab strip.
          When the sidebar is expanded the section is pinned to 308px so the
          trailing separator lands exactly on the LeftSidebar boundary
          (ActivityBar 48px + LeftSidebar 260px). When collapsed there's no
          sidebar to align with, so the section shrinks to fit the toggle
          alone — the icon scoots flush to the corner instead of floating in
          the now-empty 308px slot. */}
      {!leftCollapsed ? (
        <div className="flex items-center pl-16 pr-3 w-[308px]">
          <div className="flex items-center gap-1">
            <button
              className={isActive("files") ? headerBtnActive : headerBtn}
              aria-label="Files"
              title="Files"
              onClick={() => onSelectPanel("files")}
            >
              <FolderClosed className="w-[18px] h-[18px]" strokeWidth={1.5} />
            </button>
            <button
              className={isActive("search") ? headerBtnActive : headerBtn}
              aria-label="Search"
              title="Search"
              onClick={() => onSelectPanel("search")}
            >
              <Search className="w-[18px] h-[18px]" strokeWidth={1.5} />
            </button>
            <button
              className={isActive("bookmarks") ? headerBtnActive : headerBtn}
              aria-label="Bookmarks"
              title="Bookmarks"
              onClick={() => onSelectPanel("bookmarks")}
            >
              <Bookmark className="w-[18px] h-[18px]" strokeWidth={1.5} />
            </button>
          </div>
          <button
            className={`${headerBtn} ml-auto`}
            aria-label="Hide left sidebar"
            title="Hide left sidebar"
            onClick={onToggleLeft}
          >
            <SidebarToggleIcon className="w-[18px] h-[18px]" strokeWidth={1.5} />
          </button>
        </div>
      ) : (
        <div className="flex items-center pl-16 pr-2">
          <button
            className={headerBtn}
            aria-label="Show left sidebar"
            title="Show left sidebar"
            onClick={onToggleLeft}
          >
            <SidebarToggleIcon className="w-[18px] h-[18px]" strokeWidth={1.5} />
          </button>
        </div>
      )}

      {/* Full-height vertical divider between the panel-switcher group and
          the tab strip — mirrors the chrome divider in real Obsidian and
          spans the entire 40px header row top-to-bottom. */}
      <div className="self-stretch w-px bg-white/10 shrink-0" />

      {/* Middle slot: either inline tab strips (legacy — kept as a fallback
          when callers still hand a tabsArea node) or just a blank spacer.
          Each pane now carries its own TabStrip + new-tab button, so the
          title bar no longer needs to duplicate them. */}
      {tabsArea !== undefined ? (
        // `self-stretch` overrides the parent's `items-center` so the
        // wrapper fills the full 40px row, letting the inner TabStrip's
        // `items-end` flush the tab to the bottom edge with no padding below.
        <div className="flex-1 self-stretch flex items-end min-w-0 overflow-hidden">
          {tabsArea}
        </div>
      ) : (
        <div className="flex-1" />
      )}

      <div className="flex items-center gap-0.5 px-2">
        {/* Title-bar tab-actions dropdown only makes sense when the title bar
            is actually hosting a tab strip (single-leaf workspace). When the
            user has split the workspace, each pane renders its own chevron-
            down inside its ribbon, so showing one up here too would put the
            second dropdown arrow in the top-right corner that doesn't belong
            to any specific pane. */}
        {tabsArea !== undefined ? (
          <div className="relative">
            <button
              className={tabsMenuOpen ? headerBtnActive : headerBtn}
              aria-label="Tab actions"
              title="Tab actions"
              onClick={toggleTabsMenu}
            >
              <ChevronDown className="w-[18px] h-[18px]" strokeWidth={1.5} />
            </button>
            <Menu
              open={tabsMenuOpen}
              onClose={() => setTabsMenuOpen(false)}
              items={tabsMenuItems}
              width={240}
            />
          </div>
        ) : null}
        {!rightCollapsed
          ? RIGHT_PANELS.map(({ key, Icon, tooltip }) => (
              <button
                key={key}
                className={key === rightPanel ? headerBtnActive : headerBtn}
                aria-label={tooltip(activeTabTitle)}
                title={tooltip(activeTabTitle)}
                onClick={() => onSelectRightPanel(key)}
              >
                <Icon className="w-[18px] h-[18px]" strokeWidth={1.5} />
              </button>
            ))
          : null}
        <button
          className={headerBtn}
          aria-label={rightCollapsed ? "Expand" : "Collapse"}
          title={rightCollapsed ? "Expand" : "Collapse"}
          onClick={onToggleRight}
        >
          <SidebarRightIcon className="w-[18px] h-[18px]" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}

type TabEntryProps = {
  tab: Tab;
  title: string;
  /** Resolved vault item kind — drives the `.base`-specific TabContextMenu
   *  layout. Optional / undefined for new tabs. */
  itemKind?: VaultItem["kind"];
  /** Total tabs in this leaf — passed to TabContextMenu so it can hide
   *  the bulk-close items when this is the only tab. */
  tabCount: number;
  isCurrent: boolean;
  onSelect: (id: number) => void;
  onClose: (id: number) => void;
  onTogglePin: (id: number) => void;
  onReorder: (fromId: number, toId: number) => void;
};

const DRAG_MIME = "application/x-obs-tab-id";

/**
 * One tab pill. Wrapped in TabContextMenu so right-click opens the menu;
 * the ChevronDown button synthesizes a contextmenu event at the tab's
 * bottom edge so a click opens the same Radix menu, anchored below the tab.
 */
function TabEntry({
  tab,
  title,
  itemKind,
  tabCount,
  isCurrent,
  onSelect,
  onClose,
  onTogglePin,
  onReorder,
}: TabEntryProps) {
  const tabRef = useRef<HTMLDivElement>(null);
  const [dragOver, setDragOver] = useState(false);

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

  const handleAction = (commandId: string) => {
    if (commandId === "workspace:close") onClose(tab.id);
    else if (commandId === "workspace:toggle-pin") onTogglePin(tab.id);
  };

  return (
    <TabContextMenu
      tabId={tab.id}
      itemKind={itemKind}
      tabCount={tabCount}
      onAction={handleAction}
    >
      <div
        ref={tabRef}
        role="tab"
        aria-selected={isCurrent}
        tabIndex={isCurrent ? 0 : -1}
        draggable
        onDragStart={(e) => {
          // Use a custom MIME so external drops (text files, images) don't
          // mistakenly trigger a reorder. dataTransfer carries just the tab id.
          e.dataTransfer.setData(DRAG_MIME, String(tab.id));
          e.dataTransfer.effectAllowed = "move";
        }}
        onDragOver={(e) => {
          // The drag must have a tab-id payload to be a candidate. Calling
          // preventDefault is what tells the browser to allow the drop on
          // this element.
          if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          setDragOver(false);
          if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
          e.preventDefault();
          const raw = e.dataTransfer.getData(DRAG_MIME);
          const fromId = Number(raw);
          if (!Number.isFinite(fromId) || fromId === tab.id) return;
          onReorder(fromId, tab.id);
        }}
        onClick={() => onSelect(tab.id)}
        onContextMenuCapture={() => onSelect(tab.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(tab.id);
          } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
            e.preventDefault();
            const next = e.currentTarget.nextElementSibling as HTMLElement | null;
            next?.focus?.();
          } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
            e.preventDefault();
            const prev = e.currentTarget
              .previousElementSibling as HTMLElement | null;
            prev?.focus?.();
          }
        }}
        className={`group flex items-center h-[32px] mr-1 rounded-t-md gap-1 cursor-pointer pl-3 pr-1 w-[240px] shrink-0 text-[12.5px] outline-none focus:ring-1 focus:ring-obs-accent/60 ${
          isCurrent
            ? "bg-obs-bg text-obs-textNormal"
            : "bg-transparent text-obs-textMuted hover:bg-white/[0.04]"
        } ${
          dragOver
            ? "ring-2 ring-obs-accent/70 ring-offset-0"
            : ""
        }`}
        title={title}
      >
        {tab.pinned ? (
          <Pin
            className="w-3.5 h-3.5 -rotate-45 text-obs-accent shrink-0"
            strokeWidth={2}
            fill="currentColor"
            aria-label="Pinned"
          />
        ) : null}
        <span className="truncate flex-1">{title}</span>
        <button
          onClick={openMenu}
          className="w-5 h-5 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/10 shrink-0"
          aria-label="Tab options"
          title="Tab options"
        >
          <ChevronDown className="w-3.5 h-3.5" strokeWidth={2} />
        </button>
        {tab.pinned ? (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin(tab.id);
            }}
            className="w-5 h-5 flex items-center justify-center rounded text-obs-accent hover:text-obs-textNormal hover:bg-white/10 shrink-0"
            aria-label="Unpin tab"
            title="Pinned — click to unpin"
          >
            <Pin
              className="w-3.5 h-3.5 rotate-45"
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
