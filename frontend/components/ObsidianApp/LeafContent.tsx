"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import {
  ChevronDown,
  FolderClosed,
  Layers,
  Plus,
  Workflow,
  X,
} from "lucide-react";
import { fetcher } from "@/lib/fetcher";
import { EditorPane } from "./EditorPane";
import { GraphView } from "./GraphView";
import { StackedTabsArea } from "./StackedTabsArea";
import { TabStrip } from "./TabStrip";
import { Menu, type MenuItem } from "./Menu";
import type { Leaf } from "./paneTree";
import type { Tab, VaultItem } from "./types";

type Props = {
  leaf: Leaf;
  isFocused: boolean;
  /** True when this is the only leaf in the workspace. In that case the
   * window TitleBar already hosts the tab strip, so the per-pane ribbon is
   * skipped to avoid duplicating it. */
  isOnlyLeaf: boolean;
  onFocusLeaf: (leafId: string) => void;
  onNewLeafTab: (leafId: string) => void;
  onSelectLeafTab: (leafId: string, tabId: number) => void;
  onCloseLeafTab: (leafId: string, tabId: number) => void;
  onTogglePinLeafTab: (leafId: string, tabId: number) => void;
  onReorderLeafTab: (leafId: string, fromId: number, toId: number) => void;
  /** Toggles the stacked flag on this specific leaf only — sibling panes
   * keep whatever stacking state they already had. */
  onToggleLeafStacked: (leafId: string) => void;
  navBack: (tabId: number) => void;
  navForward: (tabId: number) => void;
  onSelectItem: (itemId: number) => void;
};

// Renders the contents of a single Leaf in the workspace tree — either the
// stacked-tabs column or a plain GraphView / EditorPane based on the active
// tab's kind. Extracted from ObsidianApp's `renderLeaf` to keep that file
// below the 800-line limit; the parent component just hands the leaf in.
export function LeafContent({
  leaf,
  isFocused,
  isOnlyLeaf,
  onFocusLeaf,
  onNewLeafTab,
  onSelectLeafTab,
  onCloseLeafTab,
  onTogglePinLeafTab,
  onReorderLeafTab,
  onToggleLeafStacked,
  navBack,
  navForward,
  onSelectItem,
}: Props) {
  const stacked = leaf.stacked ?? false;
  const { data: items } = useSWR<VaultItem[]>("/api/vault/items", fetcher);
  const [tabsMenuOpen, setTabsMenuOpen] = useState(false);

  // Only one tab-actions dropdown may be open at a time across the whole
  // workspace — splits each carry their own chevron, so without this any
  // number could be open in parallel. When a menu opens it broadcasts its
  // owner id; every other menu listens and closes itself if the id doesn't
  // match. Bug 162.
  useEffect(() => {
    if (!tabsMenuOpen) return;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail !== leaf.id) setTabsMenuOpen(false);
    };
    window.addEventListener("obs:tab-menu-open", handler);
    return () => window.removeEventListener("obs:tab-menu-open", handler);
  }, [tabsMenuOpen, leaf.id]);

  const toggleTabsMenu = () => {
    setTabsMenuOpen((v) => {
      const next = !v;
      if (next) {
        window.dispatchEvent(
          new CustomEvent("obs:tab-menu-open", { detail: leaf.id }),
        );
      }
      return next;
    });
  };

  const titleForTab = (tab: Tab): string => {
    if (tab.kind === "graph") return "Graph view";
    if (tab.itemId == null) return "New tab";
    return items?.find((i) => i.id === tab.itemId)?.name ?? "New tab";
  };

  // Per-pane tab actions menu — mirrors the dropdown in the window TitleBar
  // but scoped to this leaf. Stack toggle stays a global action; Close all
  // closes every tab in this pane only; the tab list switches the active tab.
  // Layout matches Obsidian: Stack tabs / Close all sit together, one
  // separator, then the full tab list. Bug 162.
  const tabsMenuItems: MenuItem[] = [
    {
      kind: "item",
      label: stacked ? "Unstack tabs" : "Stack tabs",
      icon: Layers,
      onSelect: () => onToggleLeafStacked(leaf.id),
    },
    {
      kind: "item",
      label: "Close all",
      icon: X,
      onSelect: () => {
        for (const t of [...leaf.tabs]) {
          onCloseLeafTab(leaf.id, t.id);
        }
      },
    },
    { kind: "separator" },
    ...leaf.tabs.map<MenuItem>((t) => ({
      kind: "item" as const,
      label: titleForTab(t),
      icon: t.kind === "graph" ? Workflow : FolderClosed,
      checked: t.id === leaf.activeTabId,
      onSelect: () => onSelectLeafTab(leaf.id, t.id),
    })),
  ];
  const leafActive = leaf.tabs.find((t) => t.id === leaf.activeTabId);
  const tabHistory = leafActive?.history ?? [];
  const tabIdx = leafActive?.historyIndex ?? -1;
  const tabCanBack = tabIdx > 0;
  const tabCanForward = tabIdx >= 0 && tabIdx < tabHistory.length - 1;
  const tabId = leaf.activeTabId;

  // Per-pane ribbon — built once and rendered above whichever content layout
  // (stacked or normal) the leaf is using. Hidden only when this is the only
  // leaf in the workspace (in which case the window TitleBar hosts the same
  // controls instead). Always carries the new-tab "+" and the tab-actions
  // chevron so each split has its own affordances regardless of stacked
  // state — matches Obsidian.
  const ribbon = !isOnlyLeaf ? (
    <div className="h-[40px] shrink-0 flex items-end bg-obs-bgSecondary border-b border-black/40">
      {/* In stacked mode the vertical tab column below already shows every
          tab, so the horizontal tab pills here would duplicate them. Drop
          the TabStrip in that case and surface just the new-tab button
          (the only affordance the vertical column doesn't carry). */}
      {!stacked ? (
        <div className="flex-1 min-w-0">
          <TabStrip
            tabs={leaf.tabs}
            activeTabId={leaf.activeTabId}
            onSelectTab={(id) => onSelectLeafTab(leaf.id, id)}
            onCloseTab={(id) => onCloseLeafTab(leaf.id, id)}
            onTogglePinTab={(id) => onTogglePinLeafTab(leaf.id, id)}
            onReorderTab={(fromId, toId) =>
              onReorderLeafTab(leaf.id, fromId, toId)
            }
            onNewTab={() => onNewLeafTab(leaf.id)}
          />
        </div>
      ) : (
        <div className="flex-1 flex items-center px-2">
          <button
            onClick={() => onNewLeafTab(leaf.id)}
            className="flex items-center justify-center w-7 h-7 rounded text-obs-textMuted hover:text-obs-textNormal hover:bg-white/[0.067]"
            aria-label="New tab"
            title="New tab"
          >
            <Plus className="w-[18px] h-[18px]" strokeWidth={1.5} />
          </button>
        </div>
      )}
      {/* Per-pane tab actions dropdown — mirrors the title-bar's chevron
          menu but scoped to this leaf (Stack tabs / Close all / list of
          tabs). Visible in every split, stacked or not. Bottom-aligned
          alongside the tab pills (the parent ribbon uses `items-end`)
          so the chevron reads as part of the same row, not a stranded
          icon floating in the middle of the chrome. Bug 163. */}
      <div className="relative shrink-0 px-1">
        <button
          className={`flex items-center justify-center w-7 h-[32px] rounded text-obs-textMuted hover:text-obs-textNormal hover:bg-white/[0.067] ${
            tabsMenuOpen ? "bg-white/[0.067] text-obs-textNormal" : ""
          }`}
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
    </div>
  ) : null;

  if (stacked) {
    return (
      <div
        className="flex-1 flex flex-col min-w-0 min-h-0 relative overflow-hidden"
        onMouseDownCapture={() => {
          if (!isFocused) onFocusLeaf(leaf.id);
        }}
      >
        {ribbon}
        <div className="flex-1 flex min-w-0 min-h-0">
          <StackedTabsArea
            tabs={leaf.tabs}
            activeTabId={leaf.activeTabId}
            onSelectTab={(id) => onSelectLeafTab(leaf.id, id)}
            onCloseTab={(id) => onCloseLeafTab(leaf.id, id)}
            onNewTab={() => onNewLeafTab(leaf.id)}
            canBack={tabCanBack}
            canForward={tabCanForward}
            onBack={() => navBack(tabId)}
            onForward={() => navForward(tabId)}
            onSelectItem={onSelectItem}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      // Leaves shrink freely so vertical splits (side-by-side) stay equal
      // width and horizontal splits (stacked) stay equal height. No min
      // dimension is enforced — Obsidian squeezes panes proportionally
      // and never exposes a horizontal workspace scrollbar even when many
      // splits share the row.
      className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden"
      onMouseDownCapture={() => {
        if (!isFocused) onFocusLeaf(leaf.id);
      }}
    >
      {ribbon}
      {leafActive?.kind === "graph" ? (
        <GraphView
          onSelectItem={onSelectItem}
          canBack={tabCanBack}
          canForward={tabCanForward}
          onBack={() => navBack(tabId)}
          onForward={() => navForward(tabId)}
        />
      ) : (
        <EditorPane
          activeTabId={leaf.activeTabId}
          activeItemId={leafActive?.itemId ?? null}
          onNewTab={() => onNewLeafTab(leaf.id)}
          onCloseActiveTab={() => onCloseLeafTab(leaf.id, leaf.activeTabId)}
          canBack={tabCanBack}
          canForward={tabCanForward}
          onBack={() => navBack(tabId)}
          onForward={() => navForward(tabId)}
          isFocused={isFocused}
        />
      )}
    </div>
  );
}
