export type VaultKind = "folder" | "markdown" | "canvas" | "base";

export type VaultItem = {
  id: number;
  path: string;
  name: string;
  parent_path: string;
  kind: VaultKind;
  created_at: string;
  updated_at: string;
};

export type SearchResult = {
  id: number;
  path: string;
  name: string;
  kind: VaultKind;
  snippet: string | null;
  /** Optional multi-line / multi-hit matches per file (future-proofs the
   * grouped result renderer; absent today since the backend returns one
   * result per file). */
  matches?: string[];
  created_at: string;
  updated_at: string;
};

export type BookmarkKind = "file" | "search" | "graph";

export type Bookmark = {
  id: number;
  kind: BookmarkKind;
  order_index: number;
  group_id: number | null;
  title: string | null;
  /** Present for `kind="file"`; null/absent for `kind="search"`. */
  item: VaultItem | null;
  /** Present for `kind="search"`; null/absent for `kind="file"`. */
  query: string | null;
};

export type BookmarkGroup = {
  id: number;
  name: string;
  order_index: number;
};

export type BookmarksResponse = {
  groups: BookmarkGroup[];
  bookmarks: Bookmark[];
};

export type Tag = {
  name: string;
  count: number;
};

export type TagNode = {
  name: string;
  full_path: string;
  count: number;
  children: TagNode[];
};

export type Mention = {
  line: number;
  snippet: string;
  context: string;
};

export type BacklinkGroup = {
  item: VaultItem;
  mentions: Mention[];
};

export type TabKind = "vault" | "graph";

export type TabHistoryEntry = {
  kind: TabKind;
  itemId: number | null;
};

export type Tab = {
  id: number;
  itemId: number | null;
  pinned?: boolean;
  kind?: TabKind;
  /** Per-tab navigation history; the back/forward buttons walk this. */
  history?: TabHistoryEntry[];
  /** Index of the *current* entry within `history`. */
  historyIndex?: number;
};

export type GraphData = {
  nodes: {
    id: number;
    name: string;
    /** `phantom` = wikilink target with no matching vault item (rendered as a
     * dimmer outlined node; phantoms have negative ids and can't be opened). */
    kind: "markdown" | "canvas" | "base" | "phantom";
  }[];
  links: { source: number; target: number }[];
};

export type RightPanelKey =
  | "backlinks"
  | "outgoing"
  | "tags"
  | "properties"
  | "note-properties"
  | "outline";
