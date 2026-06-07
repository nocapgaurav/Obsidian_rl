"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowUpDown, ArrowUpNarrowWide, List, Search } from "lucide-react";
import useSWR from "swr";

import { fetcher } from "@/lib/fetcher";
import { MentionGroup } from "./RightSidebar/MentionGroup";
import {
  BACKLINK_SORT_OPTIONS,
  filterBacklinkGroups,
  sortBacklinkGroups,
  type BacklinkSortKey,
} from "./RightSidebar/backlinksSort";
import { scrollEditorToMention } from "./RightSidebar/scrollEditor";
import {
  SortDropdown,
  railBtn,
  railBtnActive,
} from "./RightSidebar/shared";
import { dispatchWikilinkClick } from "./Wikilink/wikilinkClick";
import type { BacklinkGroup } from "./types";

type Props = {
  /** Vault item id of the note this section sits under. */
  itemId: number;
};

/**
 * Inline "Linked mentions" / "Unlinked mentions" sections rendered below the
 * editor body when Settings → Backlinks → "Show backlinks at the bottom of
 * notes" is on. Mirrors Obsidian's in-document Backlinks plugin.
 *
 * Shares the same toolbar affordances as the right-sidebar BacklinksPanel:
 *   - Collapse / expand all groups
 *   - Show more context (swap snippet ↔ full context line)
 *   - Sort (file name / modified time / created time)
 *   - Filter (search across mention snippets + file names)
 *
 * Same SWR keys + sort/filter helpers as the sidebar — toggling Settings
 * Backlinks or editing a file refreshes both surfaces from one cache.
 */
export function InDocumentBacklinks({ itemId }: Props) {
  const { data: linked } = useSWR<BacklinkGroup[]>(
    `/api/backlinks/${itemId}/grouped`,
    fetcher,
  );
  const { data: unlinked } = useSWR<BacklinkGroup[]>(
    `/api/backlinks/${itemId}/unlinked`,
    fetcher,
  );

  // Toolbar state — mirrors BacklinksPanel so the inline section feels
  // identical to the sidebar's affordances.
  const [collapsedAll, setCollapsedAll] = useState(false);
  // Bumped on collapse-all so MentionGroup remounts with the new initialOpen.
  const [openRev, setOpenRev] = useState(0);
  const [showMore, setShowMore] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [sort, setSort] = useState<BacklinkSortKey>("name-asc");
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  // Per-section collapse: clicking the "Linked mentions" / "Unlinked
  // mentions" heading folds the entire results block below it, including
  // the empty-state caption. Matches Obsidian's in-document backlinks UX.
  const [linkedSectionCollapsed, setLinkedSectionCollapsed] = useState(false);
  const [unlinkedSectionCollapsed, setUnlinkedSectionCollapsed] = useState(false);
  // Trigger button ref — passed to SortDropdown so its useClickOutside
  // skips mousedowns on the trigger and the toggle button can actually
  // close the dropdown (Bug 20).
  const sortBtnRef = useRef<HTMLButtonElement>(null);

  const sortedLinked = useMemo(
    () => sortBacklinkGroups(filterBacklinkGroups(linked ?? [], search), sort),
    [linked, sort, search],
  );
  const sortedUnlinked = useMemo(
    () => sortBacklinkGroups(filterBacklinkGroups(unlinked ?? [], search), sort),
    [unlinked, sort, search],
  );
  const linkedCount = sortedLinked.reduce((n, g) => n + g.mentions.length, 0);
  const unlinkedCount = sortedUnlinked.reduce((n, g) => n + g.mentions.length, 0);

  const flipCollapseAll = () => {
    setCollapsedAll((v) => !v);
    setOpenRev((r) => r + 1);
  };

  // Stay invisible while SWR is still loading so the section doesn't flash
  // in. Once data resolves we render unconditionally — empty states show
  // "No backlinks found." + the bare "Unlinked mentions" header.
  if (!linked && !unlinked) return null;

  // MentionGroup's row callbacks receive the group's item id. We dispatch
  // `obs:wikilink-click` with the item's NAME because the shell's handler
  // resolves by name — same path inline wikilinks take.
  const openByName = (name: string) => {
    dispatchWikilinkClick(name, false, "open-or-create");
  };

  // Toolbar: 4 icon buttons (collapse, show-more-context, sort, search).
  // Extracted so the same node can be rendered in the header row (default)
  // or alongside the search bar (when search is open).
  const toolbar = (
    <div className="flex items-center gap-1 shrink-0">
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
          ref={sortBtnRef}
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
          triggerRef={sortBtnRef}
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
    </div>
  );

  return (
    <section
      className="mt-10 pt-6 border-t border-white/[0.06]"
      aria-label="Backlinks for this note"
    >
      {/* Search-open layout: search bar takes the wide row, toolbar sits on
          the right. Header drops to the next row. */}
      {searchOpen ? (
        <div className="flex items-center gap-2 mb-3">
          <div className="flex-1 flex items-center h-[32px] bg-obs-bg border border-white/[0.06] focus-within:border-obs-accent rounded-md px-2 gap-1.5">
            <Search
              className="w-3.5 h-3.5 text-obs-textFaint shrink-0"
              strokeWidth={1.5}
            />
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search..."
              className="flex-1 bg-transparent outline-none text-[13px] text-obs-textNormal placeholder:text-obs-textFaint"
            />
          </div>
          {toolbar}
        </div>
      ) : null}

      {/* Linked mentions ----------------------------------------------- */}
      {/* Heading is a button so clicking it folds the entire results block
          (matches Obsidian's in-document backlinks). The toolbar lives as a
          sibling so its icon clicks don't fall through to the toggle. */}
      <div className="flex items-center gap-2 mb-3">
        <button
          type="button"
          onClick={() => setLinkedSectionCollapsed((v) => !v)}
          aria-expanded={!linkedSectionCollapsed}
          className="flex items-baseline gap-2 flex-1 min-w-0 text-left hover:text-obs-accent"
        >
          <h3 className="text-[15px] font-semibold text-obs-textNormal">
            Linked mentions
          </h3>
          <span className="text-[13px] text-obs-textFaint">{linkedCount}</span>
        </button>
        {/* Toolbar lives here only when search is closed; otherwise it's in
            the search-bar row above. */}
        {!searchOpen ? toolbar : null}
      </div>
      {linkedSectionCollapsed ? null : sortedLinked.length === 0 ? (
        <div className="text-[13px] text-obs-textFaint italic mb-6">
          No backlinks found.
        </div>
      ) : (
        <div className="mb-6">
          {sortedLinked.map((g) => (
            <MentionGroup
              // Remount on collapse-all toggle so initialOpen takes effect.
              key={`linked-${openRev}-${g.item.id}`}
              group={g}
              initialOpen={!collapsedAll}
              showFullContext={showMore}
              boxedSnippets
              onSelectItem={() => openByName(g.item.name)}
              onSelectMention={(_, mention) => {
                openByName(g.item.name);
                // Open is async (item must load), so give the editor a tick
                // before searching its DOM for the snippet.
                scrollEditorToMention(mention.snippet, 350);
              }}
            />
          ))}
        </div>
      )}

      {/* Unlinked mentions --------------------------------------------- */}
      {/* Always renders: heading + count (even "0") + empty-state caption
          when there are no matches — matches Obsidian's in-document
          backlinks. Clicking the heading folds the body. */}
      <button
        type="button"
        onClick={() => setUnlinkedSectionCollapsed((v) => !v)}
        aria-expanded={!unlinkedSectionCollapsed}
        className="flex items-baseline gap-2 mb-3 w-full text-left hover:text-obs-accent"
      >
        <h3 className="text-[15px] font-semibold text-obs-textNormal">
          Unlinked mentions
        </h3>
        <span className="text-[13px] text-obs-textFaint">{unlinkedCount}</span>
      </button>
      {unlinkedSectionCollapsed ? null : sortedUnlinked.length === 0 ? (
        <div className="text-[13px] text-obs-textFaint italic">
          No unlinked mentions found.
        </div>
      ) : (
        <div>
          {sortedUnlinked.map((g) => (
            <MentionGroup
              key={`unlinked-${openRev}-${g.item.id}`}
              group={g}
              initialOpen={!collapsedAll}
              showFullContext={showMore}
              boxedSnippets
              onSelectItem={() => openByName(g.item.name)}
              onSelectMention={(_, mention) => {
                openByName(g.item.name);
                scrollEditorToMention(mention.snippet, 350);
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
}
