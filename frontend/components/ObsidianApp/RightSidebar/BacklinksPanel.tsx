"use client";

import { useMemo, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import {
  ArrowUpDown,
  ArrowUpNarrowWide,
  List,
  Search,
} from "lucide-react";
import { fetcher, mutationFetcher } from "@/lib/fetcher";
import type { BacklinkGroup, Mention } from "../types";
import { MentionGroup } from "./MentionGroup";
import {
  BACKLINK_SORT_OPTIONS,
  filterBacklinkGroups,
  sortBacklinkGroups,
  type BacklinkSortKey,
} from "./backlinksSort";
import {
  EmptyState,
  PanelToolbar,
  SearchBar,
  SortDropdown,
  railBtn,
  railBtnActive,
} from "./shared";

export function BacklinksPanel({
  activeItemId,
  onSelectItem,
  onSelectMention,
}: {
  activeItemId: number | null;
  onSelectItem: (id: number) => void;
  // Called with the target item + the specific mention so the consumer can
  // open the file AND scroll to the right line. Optional — without it, the
  // snippet click degrades to a regular file open.
  onSelectMention?: (
    item: BacklinkGroup["item"],
    mention: BacklinkGroup["mentions"][number],
  ) => void;
}) {
  const linkedKey = activeItemId ? `/api/backlinks/${activeItemId}/grouped` : null;
  const unlinkedKey = activeItemId ? `/api/backlinks/${activeItemId}/unlinked` : null;
  const { data: linked, isLoading: linkedLoading } = useSWR<BacklinkGroup[]>(
    linkedKey,
    fetcher,
  );
  const { data: unlinked, isLoading: unlinkedLoading } = useSWR<BacklinkGroup[]>(
    unlinkedKey,
    fetcher,
  );
  const { mutate } = useSWRConfig();

  // Promote-mention runs server-side and rewrites the source file's content.
  // After it succeeds we revalidate both Backlinks views AND the source file's
  // SWR entry so its open editor (if any) picks up the rewritten markdown.
  const promote = async (item: BacklinkGroup["item"], mention: Mention) => {
    if (!activeItemId) return;
    try {
      await mutationFetcher<unknown, { source_item_id: number; target_item_id: number; line: number }>(
        "/api/links/promote-mention",
        {
          arg: {
            source_item_id: item.id,
            target_item_id: activeItemId,
            line: mention.line,
          },
          method: "POST",
        },
      );
      mutate(linkedKey);
      mutate(unlinkedKey);
      mutate(`/api/vault/items/${item.id}`);
    } catch (err) {
      console.error("Failed to promote mention:", err);
    }
  };

  const [collapsedAll, setCollapsedAll] = useState(false);
  // Bumped each time the parent flips collapse-all so MentionGroup re-mounts
  // and respects the new initial state.
  const [openRev, setOpenRev] = useState(0);
  const [showMore, setShowMore] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [sort, setSort] = useState<BacklinkSortKey>("name-asc");
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");

  const sortedLinked = useMemo(
    () => sortBacklinkGroups(filterBacklinkGroups(linked ?? [], search), sort),
    [linked, sort, search],
  );
  const sortedUnlinked = useMemo(
    () => sortBacklinkGroups(filterBacklinkGroups(unlinked ?? [], search), sort),
    [unlinked, sort, search],
  );
  const linkedTotal = sortedLinked.reduce((n, g) => n + g.mentions.length, 0);
  const unlinkedTotal = sortedUnlinked.reduce((n, g) => n + g.mentions.length, 0);

  const flipCollapseAll = () => {
    setCollapsedAll((v) => !v);
    setOpenRev((r) => r + 1);
  };

  return (
    <>
      <PanelToolbar>
        <button
          className={collapsedAll ? railBtnActive : railBtn}
          aria-label="Collapse results"
          title="Collapse results"
          onClick={flipCollapseAll}
        >
          <List className="w-[18px] h-[18px]" strokeWidth={1.5} />
        </button>
        <button
          className={showMore ? railBtnActive : railBtn}
          aria-label="Show more context"
          title="Show more context"
          onClick={() => setShowMore((v) => !v)}
        >
          <ArrowUpDown className="w-[18px] h-[18px]" strokeWidth={1.5} />
        </button>
        <div className="relative">
          <button
            className={sortOpen ? railBtnActive : railBtn}
            aria-label="Change sort order"
            title="Change sort order"
            onClick={() => setSortOpen((v) => !v)}
          >
            <ArrowUpNarrowWide className="w-[18px] h-[18px]" strokeWidth={1.5} />
          </button>
          <SortDropdown
            open={sortOpen}
            onClose={() => setSortOpen(false)}
            options={BACKLINK_SORT_OPTIONS}
            value={sort}
            onPick={setSort}
          />
        </div>
        <button
          className={searchOpen ? railBtnActive : railBtn}
          aria-label="Show search filter"
          title="Show search filter"
          onClick={() => setSearchOpen((v) => !v)}
        >
          <Search className="w-[18px] h-[18px]" strokeWidth={1.5} />
        </button>
      </PanelToolbar>
      {searchOpen ? <SearchBar value={search} onChange={setSearch} /> : null}
      <div className="flex-1 overflow-y-auto p-3 text-[13px]">
        <Section
          title="Linked mentions"
          loading={linkedLoading}
          emptyLabel="No backlinks found."
          groups={sortedLinked}
          total={linkedTotal}
          showCountWhenZero
          openRev={openRev}
          defaultOpen={!collapsedAll}
          showFullContext={showMore}
          onSelectItem={onSelectItem}
          onSelectMention={onSelectMention}
        />
        <div className="h-4" />
        <Section
          title="Unlinked mentions"
          loading={unlinkedLoading}
          // Render the section heading + "0" count + empty-state caption
          // even with zero matches — matches original (bug 19 in QA).
          emptyLabel="No unlinked mentions found."
          groups={sortedUnlinked}
          total={unlinkedTotal}
          showCountWhenZero
          openRev={openRev}
          defaultOpen={!collapsedAll}
          showFullContext={showMore}
          onSelectItem={onSelectItem}
          onSelectMention={onSelectMention}
          onPromoteMention={promote}
        />
      </div>
    </>
  );
}

function Section({
  title,
  loading,
  emptyLabel,
  groups,
  total,
  showCountWhenZero = false,
  openRev,
  defaultOpen,
  showFullContext,
  onSelectItem,
  onSelectMention,
  onPromoteMention,
}: {
  title: string;
  loading: boolean;
  emptyLabel: string;
  groups: BacklinkGroup[];
  total: number;
  // Real Obsidian shows the "0" badge on BOTH "Linked mentions" and
  // "Unlinked mentions" even when there are no matches — pass true for
  // any section that should keep the count visible in the empty state.
  showCountWhenZero?: boolean;
  openRev: number;
  defaultOpen: boolean;
  showFullContext: boolean;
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
  // Section-level collapse — matches Obsidian, where clicking the "Linked
  // mentions" / "Unlinked mentions" header folds the entire block of
  // results. Header click drives this, completely separate from each
  // mention group's own internal toggle.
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
            // Remount on collapse-all toggle so initialOpen takes effect.
            key={`${openRev}-${g.item.id}`}
            group={g}
            initialOpen={defaultOpen}
            showFullContext={showFullContext}
            onSelectItem={onSelectItem}
            onSelectMention={onSelectMention}
            onPromoteMention={onPromoteMention}
          />
        ))
      )}
    </>
  );
}
