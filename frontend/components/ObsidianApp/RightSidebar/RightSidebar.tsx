"use client";

import type { BacklinkGroup, Mention, RightPanelKey } from "../types";
import { BacklinksPanel } from "./BacklinksPanel";
import { NotePropertiesPanel } from "./NotePropertiesPanel";
import { OutgoingLinksPanel } from "./OutgoingLinksPanel";
import { OutlinePanel } from "./OutlinePanel";
import { PropertiesPanel } from "./PropertiesPanel";
import { scrollEditorToMention } from "./scrollEditor";
import { TagsPanel } from "./TagsPanel";

type Props = {
  activePanel: RightPanelKey;
  activeItemId: number | null;
  onSelectItem: (id: number) => void;
  onRequestSearch: (query: string) => void;
  // Used by TagsPanel for Ctrl/Cmd+click toggling — the panel needs the
  // current search query to know what to add/remove.
  currentSearchQuery?: string;
  // Bridges Outline clicks into the editor for the active tab.
  onSelectHeading?: (heading: { index: number; line: number }) => void;
};

export function RightSidebar({
  activePanel,
  activeItemId,
  onSelectItem,
  onRequestSearch,
  currentSearchQuery,
  onSelectHeading,
}: Props) {
  // Snippet click in Backlinks/Outgoing: open the target file, then after the
  // editor mounts with the new content, text-search the snippet inside the
  // editor DOM and scroll it into view. The delay inside `scrollEditorToMention`
  // gives the editor a tick to render.
  const handleMention = (item: BacklinkGroup["item"], mention: Mention) => {
    const sameFile = item.id === activeItemId;
    if (!sameFile) onSelectItem(item.id);
    // Slightly longer delay when a tab switch happens so the editor has time
    // to swap content; same-file clicks can scroll immediately.
    scrollEditorToMention(mention.snippet, sameFile ? 50 : 350);
  };

  return (
    <div className="w-[280px] flex flex-col bg-[#262727] border-l border-black/30">
      {activePanel === "backlinks" ? (
        <BacklinksPanel
          activeItemId={activeItemId}
          onSelectItem={onSelectItem}
          onSelectMention={handleMention}
        />
      ) : null}
      {activePanel === "outgoing" ? (
        <OutgoingLinksPanel
          activeItemId={activeItemId}
          onSelectItem={onSelectItem}
          onSelectMention={handleMention}
        />
      ) : null}
      {activePanel === "tags" ? (
        <TagsPanel
          onRequestSearch={onRequestSearch}
          currentSearchQuery={currentSearchQuery}
        />
      ) : null}
      {activePanel === "properties" ? (
        <PropertiesPanel onRequestSearch={onRequestSearch} />
      ) : null}
      {activePanel === "note-properties" ? (
        <NotePropertiesPanel activeItemId={activeItemId} />
      ) : null}
      {activePanel === "outline" ? (
        <OutlinePanel
          activeItemId={activeItemId}
          onSelectHeading={onSelectHeading}
        />
      ) : null}
    </div>
  );
}
