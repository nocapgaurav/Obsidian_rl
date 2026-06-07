"use client";

import useSWR from "swr";

import { fetcher } from "@/lib/fetcher";
import { parseFrontmatter } from "@/lib/frontmatter";

import { PropertiesPane } from "../PropertiesPane";
import type { VaultItem } from "../types";

type Props = {
  /** The currently-active note. `null` when nothing's open. */
  activeItemId: number | null;
};

interface ItemDetail extends VaultItem {
  content: string | null;
}

/**
 * Sidebar variant of `PropertiesPane` — shows the active note's frontmatter
 * properties in the right sidebar. Sister panel to the body-level
 * PropertiesPane that's rendered above the editor content. Uses the same
 * SWR key (`/api/vault/items/{id}`) as EditorPane so the cache is shared:
 * editing a property in either surface immediately reflects in the other.
 *
 * Opened via the footer "N properties" affordance (obs:command
 * `note-properties:open`).
 */
export function NotePropertiesPanel({ activeItemId }: Props) {
  const { data: detail } = useSWR<ItemDetail>(
    activeItemId ? `/api/vault/items/${activeItemId}` : null,
    fetcher,
  );

  if (!activeItemId) {
    return (
      <div className="flex-1 flex items-center justify-center text-[12.5px] text-obs-textFaint italic">
        No active note.
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex-1 flex items-center justify-center text-[12.5px] text-obs-textFaint italic">
        Loading…
      </div>
    );
  }

  // Only markdown notes carry frontmatter properties; canvases / bases use
  // their own schemas. Show a hint instead of an empty pane so the user
  // knows why nothing's there.
  if (detail.kind !== "markdown") {
    return (
      <div className="flex-1 flex items-center justify-center text-[12.5px] text-obs-textFaint italic px-4 text-center">
        Properties are only available for markdown notes.
      </div>
    );
  }

  const parsed = parseFrontmatter(detail.content);

  return (
    // `pb-32` adds bottom scroll-slack so the "+ Add property" button +
    // its expanding input + suggestion popover always have room — without
    // it, adding a property at the bottom of a near-full panel pushes the
    // input off-screen. The wrapper's `overflow-y-auto` lets the user
    // scroll into that slack.
    <div className="flex-1 overflow-y-auto px-3 py-3 pb-32">
      <PropertiesPane
        properties={parsed.properties}
        itemId={activeItemId}
        compact
      />
    </div>
  );
}
