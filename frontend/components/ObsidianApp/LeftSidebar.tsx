import { HelpCircle, Settings } from "lucide-react";
import type { LeftPanelKey } from "./ObsidianApp";
import { FileList } from "./FileList";
import { SearchPanel } from "./SearchPanel";
import { BookmarksPanel } from "./BookmarksPanel";
import { VaultSwitcher } from "./VaultSwitcher";
import type { VaultItem } from "./types";
import { DISABLED_STYLE } from "@/lib/disabled";

type Props = {
  activePanel: LeftPanelKey;
  activeItemId: number | null;
  onSelectItem: (id: number) => void;
  onOpenInNewTab: (id: number) => void;
  onOpenToRight: (id: number) => void;
  onOpenInNewWindow: (id: number) => void;
  onDuplicate: (id: number) => void;
  onRequestMove: (id: number) => void;
  onRequestBookmark: (item: VaultItem) => void;
  onRequestDelete: (id: number) => void;
  onMoveItem: (id: number, parentPath: string) => Promise<void> | void;
  /** Shell-owned create — passes through to FileList so its `+` / context
   *  menus open the new note in a new tab (Obsidian behavior). */
  onCreateItem: (
    kind: VaultItem["kind"],
    parentPath?: string,
  ) => Promise<VaultItem>;
  searchRequest: { value: string; nonce: number } | null;
  /** Re-runs a saved search query (used by bookmarked searches). */
  onRequestSearch: (q: string) => void;
  /** Opens a graph-view tab — used by graph-kind bookmarks. */
  onOpenGraph: () => void;
  onOpenSettings: () => void;
  width?: number;
};

const footerBtn =
  "w-7 h-7 flex items-center justify-center rounded text-obs-textMuted hover:text-obs-textNormal hover:bg-white/[0.067]";

export function LeftSidebar({
  activePanel,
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
  onCreateItem,
  searchRequest,
  onRequestSearch,
  onOpenGraph,
  onOpenSettings,
  width = 260,
}: Props) {
  return (
    <div style={{ width: `${width}px` }} className="flex flex-col bg-obs-bgSecondary border-r border-black/30">
      {activePanel === "files" && (
        <FileList
          activeItemId={activeItemId}
          onSelectItem={onSelectItem}
          onOpenInNewTab={onOpenInNewTab}
          onOpenToRight={onOpenToRight}
          onOpenInNewWindow={onOpenInNewWindow}
          onDuplicate={onDuplicate}
          onRequestMove={onRequestMove}
          onRequestBookmark={onRequestBookmark}
          onRequestDelete={onRequestDelete}
          onMoveItem={onMoveItem}
          onRequestSearch={onRequestSearch}
          onCreateItem={onCreateItem}
        />
      )}
      {activePanel === "search" && (
        <SearchPanel
          activeItemId={activeItemId}
          onSelectItem={onSelectItem}
          externalRequest={searchRequest}
        />
      )}
      {activePanel === "bookmarks" && (
        <BookmarksPanel
          activeItemId={activeItemId}
          onSelectItem={onSelectItem}
          onRunSearch={onRequestSearch}
          onOpenGraph={onOpenGraph}
        />
      )}

      {/* Shared vault footer — vault switcher + cosmetic help/settings */}
      <div className="h-[40px] flex items-center px-1.5 text-[12.5px] text-obs-textMuted">
        <div className="flex-1 min-w-0">
          <VaultSwitcher />
        </div>
        <button
          className={`${footerBtn} ${DISABLED_STYLE}`}
          aria-label="Help"
          aria-disabled="true"
          disabled
        >
          <HelpCircle className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          className={footerBtn}
          aria-label="Settings"
          title="Settings"
          onClick={onOpenSettings}
        >
          <Settings className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}
