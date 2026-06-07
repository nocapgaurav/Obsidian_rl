"use client";

import { useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { fetcher, mutationFetcher } from "@/lib/fetcher";
import type { BacklinkGroup, Mention } from "../types";
import { MentionGroup } from "./MentionGroup";
import { EmptyState } from "./shared";

// Real Obsidian's Outgoing Links pane has no toolbar — it's strictly the
// "Links" and "Unlinked mentions" sections with grouped mentions per file.
// Sort/search/show-more-context toggles live only in the Backlinks pane.

export function OutgoingLinksPanel({
  activeItemId,
  onSelectItem,
  onSelectMention,
}: {
  activeItemId: number | null;
  onSelectItem: (id: number) => void;
  onSelectMention?: (
    item: BacklinkGroup["item"],
    mention: BacklinkGroup["mentions"][number],
  ) => void;
}) {
  const linkedKey = activeItemId ? `/api/outgoing/${activeItemId}/grouped` : null;
  const unlinkedKey = activeItemId ? `/api/outgoing/${activeItemId}/unlinked` : null;
  const { data: linked, isLoading: linkedLoading } = useSWR<BacklinkGroup[]>(
    linkedKey,
    fetcher,
  );
  const { data: unlinked, isLoading: unlinkedLoading } = useSWR<BacklinkGroup[]>(
    unlinkedKey,
    fetcher,
  );
  const { mutate } = useSWRConfig();

  // For Outgoing the unlinked mention lives in the ACTIVE note's body, so
  // the active note IS the source we rewrite, and the group's item is the
  // link target.
  const promote = async (item: BacklinkGroup["item"], mention: Mention) => {
    if (!activeItemId) return;
    try {
      await mutationFetcher<unknown, { source_item_id: number; target_item_id: number; line: number }>(
        "/api/links/promote-mention",
        {
          arg: {
            source_item_id: activeItemId,
            target_item_id: item.id,
            line: mention.line,
          },
          method: "POST",
        },
      );
      mutate(linkedKey);
      mutate(unlinkedKey);
      // Active editor reads from this key — refresh so the new wikilink is
      // visible in the live editor pane.
      mutate(`/api/vault/items/${activeItemId}`);
    } catch (err) {
      console.error("Failed to promote mention:", err);
    }
  };

  const linkedGroups = linked ?? [];
  const unlinkedGroups = unlinked ?? [];
  const linkedTotal = linkedGroups.reduce((n, g) => n + g.mentions.length, 0);
  const unlinkedTotal = unlinkedGroups.reduce((n, g) => n + g.mentions.length, 0);

  return (
    <div className="flex-1 overflow-y-auto p-3 text-[13px]">
      <Section
        title="Links"
        loading={linkedLoading}
        emptyLabel="No outgoing links found."
        groups={linkedGroups}
        total={linkedTotal}
        showCountWhenZero
        // The "Links" section lists each linked target as a NAME ONLY by
        // default — expanding a row reveals the line from the active note
        // where the link appears (Obsidian shows that body context too,
        // but on this surface we keep the linked-note list clean so a
        // brand-new vault doesn't dump the Welcome note's whole paragraph
        // under "create a link"). Per-row chevron still expands on click
        // for users who want the context.
        defaultGroupOpen={false}
        onSelectItem={onSelectItem}
        onSelectMention={onSelectMention}
      />
      <div className="h-4" />
      <Section
        title="Unlinked mentions"
        loading={unlinkedLoading}
        // Always render the section heading with a "0" count and an
        // explicit empty-state line when there are no unlinked mentions —
        // matches the original (bug 19 in QA), where a freshly opened note
        // with no plain-text matches still shows the header + count + the
        // "No unlinked mentions found." caption.
        emptyLabel="No unlinked mentions found."
        groups={unlinkedGroups}
        total={unlinkedTotal}
        showCountWhenZero
        // Unlinked mentions stay expanded — the user needs to see the
        // surrounding context to decide whether to promote each mention
        // to a real wikilink.
        defaultGroupOpen
        onSelectItem={onSelectItem}
        onSelectMention={onSelectMention}
        onPromoteMention={promote}
      />
    </div>
  );
}

function Section({
  title,
  loading,
  emptyLabel,
  groups,
  total,
  showCountWhenZero = false,
  defaultGroupOpen = true,
  onSelectItem,
  onSelectMention,
  onPromoteMention,
}: {
  title: string;
  loading: boolean;
  emptyLabel: string;
  groups: BacklinkGroup[];
  total: number;
  showCountWhenZero?: boolean;
  // Whether each MentionGroup inside this section starts expanded. Links
  // section passes `false` so the linked-note rows render as a clean list
  // of names; Unlinked mentions keeps the default `true` so the body
  // context is visible.
  defaultGroupOpen?: boolean;
  onSelectItem: (id: number) => void;
  onSelectMention?: (
    item: BacklinkGroup["item"],
    mention: BacklinkGroup["mentions"][number],
  ) => void;
  onPromoteMention?: (
    item: BacklinkGroup["item"],
    mention: BacklinkGroup["mentions"][number],
  ) => void | Promise<void>;
}) {
  const showCount = total > 0 || showCountWhenZero;
  // Section-level collapse — matches Obsidian, where clicking the section
  // header folds the entire results block (separate from each MentionGroup's
  // own internal toggle).
  const [collapsed, setCollapsed] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        aria-expanded={!collapsed}
        className="w-full flex items-center justify-between text-obs-textNormal pb-1 cursor-pointer hover:text-obs-accent"
      >
        <span className="font-semibold">{title}</span>
        {showCount ? (
          <span className="text-obs-textFaint text-[12px]">{total}</span>
        ) : null}
      </button>
      {collapsed ? null : loading ? (
        <EmptyState variant="indented">Loading…</EmptyState>
      ) : groups.length === 0 ? (
        emptyLabel ? (
          <EmptyState variant="indented">{emptyLabel}</EmptyState>
        ) : null
      ) : (
        groups.map((g) => (
          <MentionGroup
            key={g.item.id}
            group={g}
            initialOpen={defaultGroupOpen}
            onSelectItem={onSelectItem}
            onSelectMention={onSelectMention}
            onPromoteMention={onPromoteMention}
          />
        ))
      )}
    </>
  );
}
