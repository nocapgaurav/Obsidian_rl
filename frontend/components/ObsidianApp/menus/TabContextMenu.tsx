"use client";

import { Check } from "lucide-react";
import type { ComponentType, ReactNode, SVGProps } from "react";

import {
  ArrowUpRight,
  BacklinksIcon,
  BookOpen,
  Bookmark,
  CirclePlus,
  Clipboard,
  Code2,
  FileDown,
  FileSearch,
  Folder,
  FolderTree,
  GitMerge,
  History,
  Link,
  MoveToNewWindowIcon,
  PenLine,
  Pin,
  SplitDownIcon,
  SplitRightIcon,
  Trash2,
  X,
} from "@/components/icons/AppIcons";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/ContextMenu";

import { useBacklinksInDocument } from "../BacklinksInDocument";
import { useEditorTabMode } from "../EditorTabMode";

interface Props {
  children: ReactNode;
  /** Tab id this menu belongs to — required so the "Backlinks in document"
   *  toggle can read/write the right entry in the per-tab override store. */
  tabId: number;
  /** Kind of the vault item this tab points at. Lets the menu render the
   *  appropriate variant — `.base` files don't get Backlinks-in-document /
   *  Reading view / Source mode / Merge / Add property / Export PDF /
   *  Find / Replace, since none of those apply to the Bases table view.
   *  Omit / pass undefined to render the full markdown menu (default). */
  itemKind?: "markdown" | "canvas" | "base" | "folder";
  /** Current pinned state — drives the "Pin" / "Unpin" label swap so the
   *  same menu entry toggles in both directions, matching Obsidian. */
  pinned?: boolean;
  /** Number of tabs in the same leaf. Drives whether "Close others" /
   *  "Close tabs after" / "Close all" appear — all three are no-ops when
   *  this is the only tab open in the pane, so Obsidian collapses the
   *  close section to just "Close" in that case. Default 1 (single-tab
   *  leaf). */
  tabCount?: number;
  /** True when this is the rightmost tab in the strip. "Close tabs after"
   *  is a no-op on the last tab (nothing follows it), so we hide it —
   *  matches Obsidian's tab right-click on the last tab. */
  isLastTab?: boolean;
  /** True when the underlying vault item is already in the bookmarks list.
   *  Flips the "Bookmark…" entry to "Edit bookmark" — matches Obsidian's
   *  context menu, which never lets the user add the same file twice. */
  bookmarked?: boolean;
  onAction?: (id: string) => void;
}

type IconType = ComponentType<SVGProps<SVGSVGElement> & { strokeWidth?: number }>;

function ItemIcon({ Icon }: { Icon: IconType }) {
  return <Icon className="mr-2 h-[15px] w-[15px] shrink-0" strokeWidth={1.5} />;
}

// Item ids mirror Obsidian's real command IDs. Selecting an item both:
//   1. fires an `obs:command` window event — shared bus used by the global
//      hotkey system and the EditorPane listener, so a menu click and a
//      keyboard shortcut route through one path.
//   2. invokes onAction(id) — for tab-scoped concerns the parent owns
//      (workspace:close needs the clicked tab's id).
//
// Note: this menu renders the markdown-tab layout. Canvas + base tabs use
// the same menu today; per-kind variants will land in a follow-up.
export function TabContextMenu({
  children,
  tabId,
  itemKind,
  pinned = false,
  tabCount = 1,
  isLastTab = false,
  bookmarked = false,
  onAction,
}: Props) {
  const showBulkClose = tabCount > 1;
  const isBase = itemKind === "base";
  const isCanvas = itemKind === "canvas";
  // No `itemKind` → this is the empty / "New tab" pill. File-specific
  // entries (Rename, Move file to…, Bookmark…, Merge, Add property,
  // Export, Find/Replace, Copy path, Open in default app, Delete file,
  // etc.) all reference a file that doesn't exist yet, so we render a
  // minimal tab-only menu that matches Obsidian's New-tab right-click.
  const isEmpty = itemKind == null;

  // Include `tabId` in the detail so split / close / pin route to the leaf
  // that owns *this* tab, not whatever leaf happens to be focused. Without
  // it, right-clicking a tab in the right pane and choosing "Split down"
  // could split the left pane if focus hadn't propagated in time.
  const fire = (id: string) => () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("obs:command", { detail: { commandId: id, tabId } }),
      );
    }
    onAction?.(id);
  };
  // Read the per-tab "Backlinks in document" visibility so we can render
  // the checkmark next to the menu item. The actual toggle still flows
  // through the obs:command bus via EditorPane → toggleBacklinksInDocument,
  // so the same scroll-to-section behavior runs for both menus.
  const { effective: backlinksInDocVisible } = useBacklinksInDocument(tabId);
  // Read the tab's view + editing modes for the ✓ ticks on Reading view
  // and Source mode. Defaults match EditorPane's first-mount fallback so
  // the menu agrees with what's actually rendered before any toggle fires.
  const { viewMode, editingMode } = useEditorTabMode(tabId, {
    viewMode: "editing",
    editingMode: "live",
  });
  const isReading = viewMode === "reading";
  const isSource = !isReading && editingMode === "source";

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      {/*
        Section grouping mirrors the Obsidian reference (see screenshot):
          1. Tab actions: Close · Pin · Link with tab · Backlinks in document
                          · Reading view · Source mode
          2. Window layout: Move to new window · Split right · Split down
          3. File ops: Rename · Move file to · Bookmark · Merge · Add file
                       property · Export to PDF
          4. Editor search: Find · Replace
          5. Navigation helpers: Copy path · Open version history · Open
                                 linked view
          6. OS-level: Open in default app · Show in system explorer
                       · Reveal file in navigation
          7. Destructive: Delete file
       */}
      <ContextMenuContent className="min-w-[260px]">
        <ContextMenuItem onSelect={fire("workspace:close")}>
          <ItemIcon Icon={X} />
          Close
        </ContextMenuItem>
        {/* Bulk-close pair — matches Obsidian's tab right-click menu. Each
            command dispatches its real id so the shell-level listener in
            ObsidianApp handles the bulk operation against the leaf that
            owns this tab. Hidden when there's only one tab in the leaf:
            all three would either be no-ops (others / tabs-after) or
            equivalent to the plain "Close" (all), and Obsidian collapses
            the section accordingly. `Close tabs after` is additionally
            suppressed on the rightmost tab (`isLastTab`) where there's
            nothing to its right to close. */}
        {showBulkClose ? (
          <>
            <ContextMenuItem onSelect={fire("workspace:close-others")}>
              <ItemIcon Icon={X} />
              Close others
            </ContextMenuItem>
            {!isLastTab ? (
              <ContextMenuItem onSelect={fire("workspace:close-tabs-after")}>
                <ItemIcon Icon={X} />
                Close tabs after
              </ContextMenuItem>
            ) : null}
            <ContextMenuItem onSelect={fire("workspace:close-all")}>
              <ItemIcon Icon={X} />
              Close all
            </ContextMenuItem>
          </>
        ) : null}
        <ContextMenuItem onSelect={fire("workspace:toggle-pin")}>
          <ItemIcon Icon={Pin} />
          {pinned ? "Unpin" : "Pin"}
        </ContextMenuItem>
        <ContextMenuItem disabled>
          <ItemIcon Icon={Link} />
          Link with tab…
        </ContextMenuItem>
        {/* Backlinks-in-document / Reading view / Source mode are markdown-
            editor concepts. `.base` and `.canvas` tabs render their own view
            (Bases table / infinite canvas) and have no equivalent surfaces,
            so omit them — matches what Obsidian shows on those tabs.
            Empty / "New tab" pills also drop them: there's no document
            backing the tab yet, so the toggles have nothing to act on. */}
        {!isBase && !isCanvas && !isEmpty ? (
          <>
            <ContextMenuItem onSelect={fire("backlinks:show-in-document")}>
              <ItemIcon Icon={BacklinksIcon} />
              <span className="flex-1">Backlinks in document</span>
              {backlinksInDocVisible ? (
                <Check className="ml-2 h-3.5 w-3.5" strokeWidth={2} />
              ) : null}
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("markdown:toggle-preview")}>
              <ItemIcon Icon={BookOpen} />
              <span className="flex-1">Reading view</span>
              {isReading ? (
                <Check className="ml-2 h-3.5 w-3.5" strokeWidth={2} />
              ) : null}
            </ContextMenuItem>
            {/* Source mode is an editing-side sub-mode — hide it while in
                Reading view since there's no editor surface to switch. */}
            {!isReading ? (
              <ContextMenuItem onSelect={fire("markdown:toggle-source")}>
                <ItemIcon Icon={Code2} />
                <span className="flex-1">Source mode</span>
                {isSource ? (
                  <Check className="ml-2 h-3.5 w-3.5" strokeWidth={2} />
                ) : null}
              </ContextMenuItem>
            ) : null}
          </>
        ) : null}

        <ContextMenuSeparator />

        <ContextMenuItem onSelect={fire("workspace:move-to-new-window")}>
          <ItemIcon Icon={MoveToNewWindowIcon} />
          Move to new window
        </ContextMenuItem>
        <ContextMenuItem onSelect={fire("workspace:split-vertical")}>
          <ItemIcon Icon={SplitRightIcon} />
          Split right
        </ContextMenuItem>
        <ContextMenuItem onSelect={fire("workspace:split-horizontal")}>
          <ItemIcon Icon={SplitDownIcon} />
          Split down
        </ContextMenuItem>

        {/* File-bound entries below this point reference an item that
            doesn't exist on a New-tab pill, so hide the entire chunk for
            empty tabs. The window-layout actions above remain available. */}
        {isEmpty ? null : (
        <>
        <ContextMenuSeparator />

        <ContextMenuItem onSelect={fire("workspace:edit-file-title")}>
          <ItemIcon Icon={PenLine} />
          Rename…
        </ContextMenuItem>
        <ContextMenuItem onSelect={fire("file:move")}>
          <ItemIcon Icon={FolderTree} />
          Move file to…
        </ContextMenuItem>
        <ContextMenuItem onSelect={fire("bookmarks:bookmark-current-view")}>
          <ItemIcon Icon={Bookmark} />
          {bookmarked ? "Edit bookmark" : "Bookmark…"}
        </ContextMenuItem>
        {/* Merge / Add file property / Export to PDF: markdown-only flows.
            `.base` files have a schema-driven table view — none of these
            map to a sensible action there. Find / Replace also markdown-
            specific (the bases table has its own Search popover).
            `.canvas` files swap the markdown export for "Export as image"
            and drop merge/add-property/find/replace — matches Obsidian. */}
        {isCanvas ? (
          <ContextMenuItem disabled onSelect={fire("workspace:export-image")}>
            <ItemIcon Icon={FileDown} />
            Export as image
          </ContextMenuItem>
        ) : !isBase ? (
          <>
            <ContextMenuItem onSelect={fire("file:merge")}>
              <ItemIcon Icon={GitMerge} />
              Merge entire file with…
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("file:add-property")}>
              <ItemIcon Icon={CirclePlus} />
              Add file property
            </ContextMenuItem>
            <ContextMenuItem disabled onSelect={fire("workspace:export-pdf")}>
              <ItemIcon Icon={FileDown} />
              Export to PDF…
            </ContextMenuItem>

            <ContextMenuSeparator />

            <ContextMenuItem onSelect={fire("editor:open-search")}>
              <ItemIcon Icon={FileSearch} />
              Find…
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:open-search-replace")}>
              <ItemIcon Icon={FileSearch} />
              Replace…
            </ContextMenuItem>
          </>
        ) : null}

        <ContextMenuSeparator />

        {/* Copy path → Open linked view: grouped under one separator in
            the reference. Submenus and version-history stay visual stubs
            until those flows are built. */}
        <ContextMenuSub>
          <ContextMenuSubTrigger disabled>
            <ItemIcon Icon={Clipboard} />
            Copy path
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <ContextMenuItem disabled>
              Copy current file path from vault folder
            </ContextMenuItem>
            <ContextMenuItem disabled>
              Copy current file path from system root
            </ContextMenuItem>
            <ContextMenuItem disabled>
              Copy Obsidian URL for current file
            </ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuItem disabled>
          <ItemIcon Icon={History} />
          Open version history
        </ContextMenuItem>
        {/* Open linked view: blocked — none of the four submenu targets
            (Backlinks pane / Outgoing pane / Outline / Local graph) have a
            dedicated "open as linked view alongside the editor" surface
            yet. Stub matches the reference layout. */}
        <ContextMenuSub>
          <ContextMenuSubTrigger disabled>
            <ItemIcon Icon={Link} />
            Open linked view
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <ContextMenuItem disabled>Backlinks</ContextMenuItem>
            <ContextMenuItem disabled>Outgoing links</ContextMenuItem>
            <ContextMenuItem disabled>Outline</ContextMenuItem>
            <ContextMenuItem disabled>Local graph</ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>

        <ContextMenuSeparator />

        <ContextMenuItem disabled>
          <ItemIcon Icon={ArrowUpRight} />
          Open in default app
        </ContextMenuItem>
        <ContextMenuItem disabled>
          <ItemIcon Icon={ArrowUpRight} />
          Show in system explorer
        </ContextMenuItem>
        <ContextMenuItem disabled>
          <ItemIcon Icon={Folder} />
          Reveal file in navigation
        </ContextMenuItem>

        <ContextMenuSeparator />

        <ContextMenuItem
          onSelect={fire("file:delete")}
          className="text-obs-red focus:!bg-obs-red focus:!text-white data-[highlighted]:!bg-obs-red data-[highlighted]:!text-white"
        >
          <ItemIcon Icon={Trash2} />
          Delete file
        </ContextMenuItem>
        </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
