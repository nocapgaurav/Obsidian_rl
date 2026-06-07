// Backlinks sort + search helpers — shared by the right-sidebar
// `BacklinksPanel` and the in-document `InDocumentBacklinks` so both
// surfaces agree on the same sort key set and filter rules.

import type { BacklinkGroup } from "../types";

// Same set Obsidian offers in its sort menu: file name, modified time, and
// created time. Number-of-mentions is intentionally not exposed; real
// Obsidian doesn't surface it either.
export type BacklinkSortKey =
  | "name-asc"
  | "name-desc"
  | "updated-desc"
  | "updated-asc"
  | "created-desc"
  | "created-asc";

export const BACKLINK_SORT_OPTIONS: {
  key: BacklinkSortKey;
  label: string;
}[] = [
  { key: "name-asc", label: "File name (A to Z)" },
  { key: "name-desc", label: "File name (Z to A)" },
  { key: "updated-desc", label: "Modified time (new to old)" },
  { key: "updated-asc", label: "Modified time (old to new)" },
  { key: "created-desc", label: "Created time (new to old)" },
  { key: "created-asc", label: "Created time (old to new)" },
];

export function sortBacklinkGroups(
  groups: BacklinkGroup[],
  sort: BacklinkSortKey,
): BacklinkGroup[] {
  const arr = groups.slice();
  arr.sort((a, b) => {
    switch (sort) {
      case "name-asc":
        return a.item.name.toLowerCase().localeCompare(b.item.name.toLowerCase());
      case "name-desc":
        return b.item.name.toLowerCase().localeCompare(a.item.name.toLowerCase());
      case "updated-desc":
        return b.item.updated_at.localeCompare(a.item.updated_at);
      case "updated-asc":
        return a.item.updated_at.localeCompare(b.item.updated_at);
      case "created-desc":
        return b.item.created_at.localeCompare(a.item.created_at);
      case "created-asc":
        return a.item.created_at.localeCompare(b.item.created_at);
    }
  });
  return arr;
}

export function filterBacklinkGroups(
  groups: BacklinkGroup[],
  q: string,
): BacklinkGroup[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return groups;
  return groups
    .map((g) => ({
      item: g.item,
      mentions: g.mentions.filter(
        (m) =>
          m.snippet.toLowerCase().includes(needle) ||
          m.context.toLowerCase().includes(needle),
      ),
    }))
    .filter(
      (g) =>
        g.mentions.length > 0 || g.item.name.toLowerCase().includes(needle),
    );
}
