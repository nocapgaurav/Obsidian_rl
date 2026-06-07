"use client";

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
  FolderInput,
  GitMerge,
  History,
  Link,
  PenLine,
  PictureInPicture2,
  Replace,
  SplitDownIcon,
  SplitRightIcon,
  Trash2,
} from "@/components/icons/AppIcons";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu";

interface Props {
  trigger: ReactNode;
  onAction?: (id: string) => void;
}

type IconType = ComponentType<SVGProps<SVGSVGElement> & { strokeWidth?: number }>;

function ItemIcon({ Icon }: { Icon: IconType }) {
  return <Icon className="mr-2 h-[15px] w-[15px] shrink-0" strokeWidth={1.5} />;
}

// Same shape as TabContextMenu but missing the tab-only items (Close, Pin,
// Link with tab, Move to new window) — matches the "..." menu in Obsidian.
export function MoreMenu({ trigger, onAction }: Props) {
  const fire = (id: string) => () => onAction?.(id);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[240px]">
        <DropdownMenuItem onSelect={fire("backlink:open-backlinks")}>
          <ItemIcon Icon={BacklinksIcon} />
          Backlinks in document
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={fire("markdown:toggle-preview")}>
          <ItemIcon Icon={BookOpen} />
          Reading view
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={fire("markdown:toggle-source")}>
          <ItemIcon Icon={Code2} />
          Source mode
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem onSelect={fire("workspace:split-vertical")}>
          <ItemIcon Icon={SplitRightIcon} />
          Split right
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={fire("workspace:split-horizontal")}>
          <ItemIcon Icon={SplitDownIcon} />
          Split down
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={fire("workspace:open-in-new-window")}>
          <ItemIcon Icon={PictureInPicture2} />
          Open in new window
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem onSelect={fire("workspace:edit-file-title")}>
          <ItemIcon Icon={PenLine} />
          Rename…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={fire("file:move")}>
          <ItemIcon Icon={FolderInput} />
          Move file to…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={fire("bookmarks:bookmark-current-view")}>
          <ItemIcon Icon={Bookmark} />
          Bookmark…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={fire("file:merge")}>
          <ItemIcon Icon={GitMerge} />
          Merge entire file with…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={fire("file:add-property")}>
          <ItemIcon Icon={CirclePlus} />
          Add file property
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={fire("workspace:export-pdf")}>
          <ItemIcon Icon={FileDown} />
          Export to PDF…
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem onSelect={fire("editor:open-search")}>
          <ItemIcon Icon={FileSearch} />
          Find…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={fire("editor:open-search-replace")}>
          <ItemIcon Icon={Replace} />
          Replace…
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <ItemIcon Icon={Clipboard} />
            Copy path
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem onSelect={fire("workspace:copy-path")}>
              Copy current file path from vault folder
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={fire("workspace:copy-full-path")}>
              Copy current file path from system root
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={fire("workspace:copy-url")}>
              Copy Obsidian URL for current file
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <DropdownMenuSeparator />

        <DropdownMenuItem onSelect={fire("file-recovery:open")}>
          <ItemIcon Icon={History} />
          Open version history
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <ItemIcon Icon={Link} />
            Open linked view
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem onSelect={fire("backlink:open-backlinks")}>
              Backlinks
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={fire("outgoing-links:open-for-current")}
            >
              Outgoing links
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={fire("outline:open-for-current")}>
              Outline
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={fire("graph:open-local")}>
              Local graph
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        <DropdownMenuSeparator />

        <DropdownMenuItem onSelect={fire("open-with-default-app:open")}>
          <ItemIcon Icon={ArrowUpRight} />
          Open in default app
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={fire("open-with-default-app:show")}>
          <ItemIcon Icon={ArrowUpRight} />
          Show in system explorer
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={fire("file-explorer:reveal-active-file")}>
          <ItemIcon Icon={Folder} />
          Reveal file in navigation
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem
          onSelect={fire("file:delete")}
          className="text-obs-red focus:!bg-obs-red focus:!text-white data-[highlighted]:!bg-obs-red data-[highlighted]:!text-white"
        >
          <ItemIcon Icon={Trash2} />
          Delete file
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
