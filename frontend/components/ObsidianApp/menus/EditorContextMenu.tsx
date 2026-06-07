"use client";

import type { ReactNode } from "react";
import { useState } from "react";

import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/ContextMenu";

interface Props {
  children: ReactNode;
  onAction?: (id: string, payload?: unknown) => void;
}

// Read the current selection inside the editor pane at open time. The Obsidian
// context menu shows different items depending on whether text is selected.
const readSelection = (): string => {
  if (typeof window === "undefined") return "";
  const sel = window.getSelection();
  return sel ? sel.toString() : "";
};

// Truncate long selections for the "Look up "X"" / "Search for "X"" labels —
// Obsidian does the same to avoid breaking the menu layout.
const truncateForLabel = (text: string, max = 24): string => {
  const single = text.replace(/\s+/g, " ").trim();
  return single.length > max ? `${single.slice(0, max)}…` : single;
};

export function EditorContextMenu({ children, onAction }: Props) {
  const [selection, setSelection] = useState<string>("");
  const fire = (id: string, payload?: unknown) => () => onAction?.(id, payload);
  const hasSelection = selection.length > 0;
  const label = truncateForLabel(selection);

  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (open) setSelection(readSelection());
      }}
    >
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-[240px]">
        {hasSelection ? (
          <>
            <ContextMenuItem onSelect={fire("editor:lookup", selection)}>
              Look up “{label}”
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        ) : null}

        <ContextMenuItem disabled onSelect={fire("editor:add-link")}>
          Add link
        </ContextMenuItem>
        <ContextMenuItem disabled onSelect={fire("editor:add-external-link")}>
          Add external link
        </ContextMenuItem>

        {hasSelection ? (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={fire("editor:search-selection", selection)}>
              Search for “{label}”
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:extract-selection")}>
              Extract current selection…
            </ContextMenuItem>
          </>
        ) : null}

        <ContextMenuSeparator />

        <ContextMenuSub>
          <ContextMenuSubTrigger>Format</ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <ContextMenuItem onSelect={fire("editor:toggle-bold")}>
              Bold
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:toggle-italics")}>
              Italic
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:toggle-strikethrough")}>
              Strikethrough
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:toggle-highlight")}>
              Highlight
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={fire("editor:toggle-code")}>
              Code
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:toggle-inline-math")}>
              Maths
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:toggle-comments")}>
              Comment
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={fire("editor:clear-formatting")}>
              Clear formatting
            </ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>

        <ContextMenuSub>
          <ContextMenuSubTrigger>Paragraph</ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <ContextMenuItem onSelect={fire("editor:toggle-bullet-list")}>
              Bullet list
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:toggle-numbered-list")}>
              Numbered list
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:toggle-checklist-status")}>
              Task list
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={fire("editor:set-heading-1")}>
              Heading 1
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:set-heading-2")}>
              Heading 2
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:set-heading-3")}>
              Heading 3
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:set-heading-4")}>
              Heading 4
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:set-heading-5")}>
              Heading 5
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:set-heading-6")}>
              Heading 6
            </ContextMenuItem>
            <ContextMenuCheckboxItem
              checked
              onSelect={fire("editor:set-paragraph")}
            >
              Body
            </ContextMenuCheckboxItem>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={fire("editor:toggle-blockquote")}>
              Quote
            </ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>

        <ContextMenuSub>
          <ContextMenuSubTrigger>Insert</ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <ContextMenuItem onSelect={fire("editor:insert-footnote")}>
              Footnote
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:insert-table")}>
              Table
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:insert-callout")}>
              Callout
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:insert-horizontal-rule")}>
              Horizontal rule
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={fire("editor:insert-codeblock")}>
              Code block
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("editor:insert-mathblock")}>
              Maths block
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={fire("bases:insert")}>
              New base
            </ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>

        <ContextMenuSeparator />

        <ContextMenuItem disabled={!hasSelection} onSelect={fire("editor:cut")}>
          Cut
        </ContextMenuItem>
        <ContextMenuItem disabled={!hasSelection} onSelect={fire("editor:copy")}>
          Copy
        </ContextMenuItem>
        <ContextMenuItem onSelect={fire("editor:paste")}>Paste</ContextMenuItem>
        <ContextMenuItem onSelect={fire("editor:paste-plain")}>
          Paste as plain text
        </ContextMenuItem>
        <ContextMenuItem onSelect={fire("editor:select-all")}>
          Select all
        </ContextMenuItem>

        {hasSelection ? (
          <>
            <ContextMenuSeparator />
            <ContextMenuSub>
              <ContextMenuSubTrigger>Writing Tools</ContextMenuSubTrigger>
              <ContextMenuSubContent>
                <ContextMenuItem onSelect={fire("writing:proofread")}>
                  Proofread
                </ContextMenuItem>
                <ContextMenuItem onSelect={fire("writing:rewrite")}>
                  Rewrite
                </ContextMenuItem>
                <ContextMenuItem onSelect={fire("writing:summarize")}>
                  Summarize
                </ContextMenuItem>
              </ContextMenuSubContent>
            </ContextMenuSub>
          </>
        ) : null}

        <ContextMenuSeparator />

        <ContextMenuSub>
          <ContextMenuSubTrigger>AutoFill</ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <ContextMenuItem onSelect={fire("autofill:passwords")}>
              Passwords
            </ContextMenuItem>
            <ContextMenuItem onSelect={fire("autofill:contacts")}>
              Contacts
            </ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>

        {hasSelection ? (
          <ContextMenuSub>
            <ContextMenuSubTrigger>Services</ContextMenuSubTrigger>
            <ContextMenuSubContent>
              <ContextMenuItem onSelect={fire("services:new-note-with-selection")}>
                New note with selection
              </ContextMenuItem>
              <ContextMenuItem onSelect={fire("services:open-url")}>
                Open URL
              </ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuSub>
        ) : null}
      </ContextMenuContent>
    </ContextMenu>
  );
}
