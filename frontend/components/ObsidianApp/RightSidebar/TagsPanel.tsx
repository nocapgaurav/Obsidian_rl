"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import {
  ArrowUpNarrowWide,
  ChevronsDownUp,
  ChevronsUpDown,
  ListTree,
  Search,
} from "lucide-react";
import { fetcher } from "@/lib/fetcher";
import type { Tag as TagType, TagNode } from "../types";
import { TagTreeNode } from "./TagTreeNode";
import {
  EmptyState,
  PanelToolbar,
  SearchBar,
  SortDropdown,
  railBtn,
  railBtnActive,
} from "./shared";

type TagSortKey = "name-asc" | "name-desc" | "freq-desc" | "freq-asc";

const TAG_SORT_OPTIONS: { key: TagSortKey; label: string }[] = [
  { key: "name-asc", label: "Tag name (A to Z)" },
  { key: "name-desc", label: "Tag name (Z to A)" },
  { key: "freq-desc", label: "Frequency (high to low)" },
  { key: "freq-asc", label: "Frequency (low to high)" },
];

function sortFlat(tags: TagType[], sort: TagSortKey): TagType[] {
  const arr = tags.slice();
  arr.sort((a, b) => {
    switch (sort) {
      case "name-asc":
        return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      case "name-desc":
        return b.name.toLowerCase().localeCompare(a.name.toLowerCase());
      case "freq-desc":
        return b.count - a.count;
      case "freq-asc":
        return a.count - b.count;
    }
  });
  return arr;
}

function sortTree(roots: TagNode[], sort: TagSortKey): TagNode[] {
  const cmp = (a: TagNode, b: TagNode): number => {
    switch (sort) {
      case "name-asc":
        return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      case "name-desc":
        return b.name.toLowerCase().localeCompare(a.name.toLowerCase());
      case "freq-desc":
        return b.count - a.count;
      case "freq-asc":
        return a.count - b.count;
    }
  };
  const recurse = (nodes: TagNode[]): TagNode[] =>
    nodes
      .map((n) => ({ ...n, children: recurse(n.children) }))
      .sort(cmp);
  return recurse(roots);
}

function filterTree(roots: TagNode[], q: string): TagNode[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return roots;
  // Keep a branch if any descendant's full_path matches; show only those
  // children that survive the same filter.
  const walk = (nodes: TagNode[]): TagNode[] =>
    nodes
      .map((n) => {
        const filteredChildren = walk(n.children);
        const selfMatches = n.full_path.toLowerCase().includes(needle);
        if (selfMatches || filteredChildren.length > 0) {
          return { ...n, children: filteredChildren };
        }
        return null;
      })
      .filter((n): n is TagNode => n !== null);
  return walk(roots);
}

function flattenForCount(roots: TagNode[]): number {
  let n = 0;
  const walk = (nodes: TagNode[]) => {
    for (const node of nodes) {
      n += 1;
      walk(node.children);
    }
  };
  walk(roots);
  return n;
}

export function TagsPanel({
  onRequestSearch,
  currentSearchQuery,
}: {
  onRequestSearch: (q: string) => void;
  // When provided, Ctrl/Cmd+click toggles the tag token in this query instead
  // of replacing it. Plain click always replaces.
  currentSearchQuery?: string;
}) {
  const { data: flat } = useSWR<TagType[]>("/api/tags", fetcher);
  const [nested, setNested] = useState(true);
  // Only fetch the tree when the user is actually viewing it.
  const { data: tree } = useSWR<TagNode[]>(
    nested ? "/api/tags/tree" : null,
    fetcher,
  );

  const [sort, setSort] = useState<TagSortKey>("freq-desc");
  const [sortOpen, setSortOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [allCollapsed, setAllCollapsed] = useState(false);
  const [openRev, setOpenRev] = useState(0);

  const sortedFlat = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? (flat ?? []).filter((t) => t.name.toLowerCase().includes(q))
      : (flat ?? []);
    return sortFlat(filtered, sort);
  }, [flat, sort, search]);

  const sortedTree = useMemo(
    () => sortTree(filterTree(tree ?? [], search), sort),
    [tree, sort, search],
  );

  const count = nested ? flattenForCount(sortedTree) : sortedFlat.length;

  // Reset Expand/Collapse-all token when switching nested ↔ flat so the new
  // view starts fresh.
  useEffect(() => {
    setOpenRev((r) => r + 1);
  }, [nested]);

  const handlePick = (fullPath: string, additive: boolean) => {
    const token = `tag:#${fullPath}`;
    if (!additive) {
      onRequestSearch(token);
      return;
    }
    // Toggle behavior — splits the existing query on whitespace, removes the
    // token if present, otherwise appends it.
    const existing = (currentSearchQuery ?? "").trim();
    if (!existing) {
      onRequestSearch(token);
      return;
    }
    const parts = existing.split(/\s+/).filter(Boolean);
    const idx = parts.findIndex((p) => p.toLowerCase() === token.toLowerCase());
    if (idx >= 0) {
      parts.splice(idx, 1);
    } else {
      parts.push(token);
    }
    onRequestSearch(parts.join(" "));
  };

  const flipCollapseAll = () => {
    setAllCollapsed((v) => !v);
    setOpenRev((r) => r + 1);
  };

  return (
    <>
      <PanelToolbar>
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
            options={TAG_SORT_OPTIONS}
            value={sort}
            onPick={setSort}
          />
        </div>
        <button
          className={nested ? railBtnActive : railBtn}
          aria-label="Show nested tags"
          title="Show nested tags"
          onClick={() => setNested((v) => !v)}
        >
          <ListTree className="w-[18px] h-[18px]" strokeWidth={1.5} />
        </button>
        <button
          className={allCollapsed ? railBtnActive : railBtn}
          aria-label={allCollapsed ? "Expand all" : "Collapse all"}
          title={allCollapsed ? "Expand all" : "Collapse all"}
          aria-pressed={allCollapsed}
          onClick={flipCollapseAll}
          disabled={count === 0}
        >
          {allCollapsed ? (
            <ChevronsUpDown className="w-[18px] h-[18px]" strokeWidth={1.5} />
          ) : (
            <ChevronsDownUp className="w-[18px] h-[18px]" strokeWidth={1.5} />
          )}
        </button>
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
      <div className="flex-1 overflow-y-auto px-3 py-3 text-[13px]">
        {count === 0 ? (
          <EmptyState>No tags found.</EmptyState>
        ) : nested ? (
          sortedTree.map((n) => (
            <TagTreeNode
              key={n.full_path}
              node={n}
              depth={0}
              onPick={handlePick}
              openRev={openRev}
              defaultOpen={!allCollapsed}
            />
          ))
        ) : (
          sortedFlat.map((t) => (
            <button
              key={t.name}
              onClick={(e) =>
                handlePick(t.name, e.metaKey || e.ctrlKey)
              }
              className="w-full flex items-center justify-between py-0.5 text-obs-accent hover:bg-white/[0.04] rounded px-1"
            >
              <span className="truncate">{t.name}</span>
              <span className="text-obs-textFaint text-[12px]">{t.count}</span>
            </button>
          ))
        )}
      </div>
    </>
  );
}
