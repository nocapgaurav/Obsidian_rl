"use client";

// Resolves a wikilink target name against the vault item list.
//
// Used by both rendering paths (reading-mode `renderWithWikilinks` and the
// live-preview `WikilinkNode`) to decide whether a `[[Name]]` chip should
// render in the resolved or unresolved style.
//
// Matching rules — mirror Obsidian's behavior on case-insensitive filesystems
// (Windows / macOS, which is the majority of users):
//   - Exact basename match (case-insensitive)
//   - `kind === "markdown"` only — folders / canvas / base files don't count
//     as wikilink targets here
//   - Ignores the file extension (Obsidian wikilinks reference notes by name)
//
// Returns `true` when at least one vault item matches. While the SWR cache
// is still loading we return `null` (unknown) so callers can render with the
// resolved style by default and avoid a "flash of unresolved" on initial
// paint.

import useSWR from "swr";

import { fetcher } from "@/lib/fetcher";
import type { VaultItem } from "@/components/ObsidianApp/types";

export function useResolveWikilink(target: string): boolean | null {
  const { data } = useSWR<VaultItem[]>("/api/vault/items", fetcher);
  if (!data) return null;
  const needle = target.trim().toLowerCase();
  if (!needle) return false;
  for (const item of data) {
    if (item.kind !== "markdown") continue;
    if (item.name.toLowerCase() === needle) return true;
  }
  return false;
}
