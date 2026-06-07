// Shared dispatcher for wikilink clicks. Both the reading-mode `WikilinkChip`
// and the live-preview `WikilinkNodeView` call this on click so the two
// surfaces stay behavior-identical. The listener lives in ObsidianApp and
// owns the open / create + open / search logic.

export type WikilinkClickMode =
  // Body wikilinks: resolve → open; unresolved → create + open. The
  // classic Obsidian behavior for inline `[[X]]` references inside notes.
  | "open-or-create"
  // Property chip clicks (categories, tags, table cells, etc): if a file
  // with that name exists, open it; otherwise open the left-side search
  // bar with the target as the query. Property clicks never silently
  // create a new note.
  | "search-on-miss";

export interface WikilinkClickDetail {
  target: string;
  openInNewTab: boolean;
  mode: WikilinkClickMode;
}

export function dispatchWikilinkClick(
  target: string,
  openInNewTab: boolean,
  mode: WikilinkClickMode = "open-or-create",
): void {
  if (typeof window === "undefined") return;
  const detail: WikilinkClickDetail = { target, openInNewTab, mode };
  window.dispatchEvent(new CustomEvent("obs:wikilink-click", { detail }));
}
