"use client";

import useSWR from "swr";
import { FileText, Workflow, X } from "lucide-react";
import { fetcher } from "@/lib/fetcher";
import { EditorPane } from "./EditorPane";
import { GraphView } from "./GraphView";
import type { Tab, VaultItem } from "./types";

type Props = {
  tabs: Tab[];
  activeTabId: number;
  onSelectTab: (id: number) => void;
  onCloseTab: (id: number) => void;
  onNewTab: () => void;
  canBack: boolean;
  canForward: boolean;
  onBack: () => void;
  onForward: () => void;
  /** Used when the active tab is a graph view and the user clicks a node. */
  onSelectItem?: (id: number) => void;
};

/**
 * Stacked-tabs layout: each tab becomes a thin vertical column on the left of the
 * editor area; only the active tab renders its full content. Replaces EditorPane
 * while ObsidianApp's `stacked` flag is on.
 */
export function StackedTabsArea({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onNewTab,
  canBack,
  canForward,
  onBack,
  onForward,
  onSelectItem,
}: Props) {
  const { data: items } = useSWR<VaultItem[]>("/api/vault/items", fetcher);

  const titleFor = (tab: Tab): string => {
    if (tab.kind === "graph") return "Graph view";
    if (tab.itemId == null) return "New tab";
    return items?.find((i) => i.id === tab.itemId)?.name ?? "New tab";
  };

  return (
    <div className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        const isGraph = tab.kind === "graph";
        // Each tab slot is its own min-h-0 + overflow-hidden flex container so
        // the active content (canvas with absolute-positioned toolbars, graph
        // with absolute settings panel) stays inside its own slot when tabs
        // are switched — without overflow-hidden the previous tab's floating
        // chrome briefly bleeds across pane boundaries during reflow.
        return (
          <div
            key={tab.id}
            className={`flex min-w-0 min-h-0 overflow-hidden ${isActive ? "flex-1" : ""}`}
          >
            <VerticalTab
              title={titleFor(tab)}
              isActive={isActive}
              isGraph={isGraph}
              onSelect={() => onSelectTab(tab.id)}
              onClose={() => onCloseTab(tab.id)}
            />
            {isActive ? (
              isGraph ? (
                <GraphView
                  onSelectItem={onSelectItem ?? (() => {})}
                  canBack={canBack}
                  canForward={canForward}
                  onBack={onBack}
                  onForward={onForward}
                />
              ) : (
                <EditorPane
                  activeTabId={tab.id}
                  activeItemId={tab.itemId}
                  onNewTab={onNewTab}
                  onCloseActiveTab={() => onCloseTab(tab.id)}
                  canBack={canBack}
                  canForward={canForward}
                  onBack={onBack}
                  onForward={onForward}
                />
              )
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

type VerticalTabProps = {
  title: string;
  isActive: boolean;
  isGraph?: boolean;
  onSelect: () => void;
  onClose: () => void;
};

function VerticalTab({ title, isActive, isGraph, onSelect, onClose }: VerticalTabProps) {
  return (
    <div
      role="tab"
      aria-selected={isActive}
      tabIndex={isActive ? 0 : -1}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        } else if (e.key === "ArrowDown" || e.key === "ArrowRight") {
          e.preventDefault();
          const next = (e.currentTarget.parentElement
            ?.nextElementSibling as HTMLElement | null)
            ?.querySelector<HTMLElement>('[role="tab"]');
          next?.focus();
        } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
          e.preventDefault();
          const prev = (e.currentTarget.parentElement
            ?.previousElementSibling as HTMLElement | null)
            ?.querySelector<HTMLElement>('[role="tab"]');
          prev?.focus();
        }
      }}
      className={`w-[28px] shrink-0 flex flex-col items-center pt-1 cursor-pointer border-r border-black/30 outline-none focus:ring-1 focus:ring-obs-accent/60 ${
        isActive
          ? "bg-obs-bg text-obs-textNormal"
          : "bg-obs-bgSecondary text-obs-textMuted hover:bg-white/[0.04]"
      }`}
      title={title}
    >
      <button
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-label="Close tab"
        className="w-5 h-5 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/10"
      >
        <X className="w-3 h-3" strokeWidth={2} />
      </button>
      {isGraph ? (
        <Workflow
          className="w-3.5 h-3.5 mt-1.5 text-obs-textFaint"
          strokeWidth={1.5}
        />
      ) : (
        <FileText
          className="w-3.5 h-3.5 mt-1.5 text-obs-textFaint"
          strokeWidth={1.5}
        />
      )}
      <span className="text-[12px] [writing-mode:vertical-rl] rotate-180 mt-2 truncate max-h-[200px]">
        {title}
      </span>
    </div>
  );
}
