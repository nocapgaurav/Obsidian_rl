"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Info,
  MoreHorizontal,
  Search as SearchIcon,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { fetcher, mutationFetcher } from "@/lib/fetcher";
import { useClickOutside } from "@/hooks/useClickOutside";
import { useDebounce } from "@/hooks/useDebounce";
import {
  SEARCH_HISTORY_ENDPOINT,
  useSearchHistory,
  type SearchHistoryEntry,
} from "@/hooks/useSearchHistory";
import {
  SEARCH_PREFERENCES_ENDPOINT,
  useSearchPreferences,
  type SearchSortKey,
} from "@/hooks/useSearchPreferences";
import { BookmarkModal } from "./BookmarkModal";
import { CopySearchResultsModal } from "./CopySearchResultsModal";
import { Menu, type MenuItem } from "./Menu";
import { SearchResultGroup } from "./SearchResultGroup";
import { Switch } from "./Switch";
import type { BookmarksResponse, SearchResult, Tag } from "./types";

const SEARCH_SORT_OPTIONS: { key: SearchSortKey; label: string }[] = [
  { key: "name-asc", label: "File name (A to Z)" },
  { key: "name-desc", label: "File name (Z to A)" },
  { key: "updated-desc", label: "Modified time (new to old)" },
  { key: "updated-asc", label: "Modified time (old to new)" },
  { key: "created-desc", label: "Created time (new to old)" },
  { key: "created-asc", label: "Created time (old to new)" },
];

function compareSearchResults(
  a: SearchResult,
  b: SearchResult,
  sort: SearchSortKey,
): number {
  switch (sort) {
    case "name-asc":
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    case "name-desc":
      return b.name.toLowerCase().localeCompare(a.name.toLowerCase());
    case "updated-desc":
      return b.updated_at.localeCompare(a.updated_at);
    case "updated-asc":
      return a.updated_at.localeCompare(b.updated_at);
    case "created-desc":
      return b.created_at.localeCompare(a.created_at);
    case "created-asc":
      return a.created_at.localeCompare(b.created_at);
  }
}

type Props = {
  activeItemId: number | null;
  onSelectItem: (id: number) => void;
  externalRequest?: { value: string; nonce: number } | null;
};

const TOKEN_OPTIONS: { token: string; label: string }[] = [
  { token: "path:", label: "match path of the file" },
  { token: "file:", label: "match file name" },
  { token: "tag:", label: "search for tags" },
  { token: "line:", label: "search keywords on same line" },
  { token: "section:", label: "search keywords under same heading" },
  { token: "[property]", label: "match property" },
];

const TOKEN_EXPLANATIONS: Record<string, string> = {
  "path:": "Matches files whose full path contains the query.",
  "file:": "Matches files whose name contains the query (ignores content).",
  "tag:": "Matches notes that contain the given #tag.",
  "line:": "Finds keywords appearing on the same line.",
  "section:": "Finds keywords under the same heading.",
  "[property]": "Matches frontmatter properties like [author]Jane.",
};

// Local view of the settings — kept as a stable shape so the JSX below
// continues to reference `settings.collapseResults`, etc. The actual
// source of truth is the `/api/settings/search-preferences` row served
// through `useSearchPreferences`.
type SearchSettings = {
  collapseResults: boolean;
  showMoreContext: boolean;
  explainSearchTerms: boolean;
};

const DEFAULT_SETTINGS: SearchSettings = {
  collapseResults: false,
  showMoreContext: false,
  explainSearchTerms: false,
};

// Slightly brighter resting color so the `≡` sliders / `⋯` overflow
// buttons read at the same weight as Obsidian's reference (bug 5 had
// `≡` rendering near-invisibly faint against the dark surface).
// `shrink-0` keeps the button at its fixed 28px so the pill can't
// squeeze it off the row in a narrow sidebar.
const toolbarBtn =
  "w-7 h-7 shrink-0 flex items-center justify-center rounded text-obs-textMuted hover:text-obs-textNormal hover:bg-white/[0.067]";
const toolbarBtnActive =
  "w-7 h-7 shrink-0 flex items-center justify-center rounded text-obs-textNormal bg-white/[0.067]";

function detectActiveToken(query: string): string | null {
  const lower = query.trimStart().toLowerCase();
  for (const { token } of TOKEN_OPTIONS) {
    if (token.startsWith("[")) continue;
    if (lower.startsWith(token)) return token;
  }
  if (query.trimStart().startsWith("[")) return "[property]";
  return null;
}

/** Pull the property name out of `["foo"]`, `[foo]`, `['foo']`, or `[foo] value`.
 * Returns null when the query isn't a property-style search. */
function extractPropertyName(query: string): string | null {
  const trimmed = query.trim();
  if (!trimmed.startsWith("[") || !trimmed.includes("]")) return null;
  const inner = trimmed.slice(1, trimmed.indexOf("]")).trim();
  const unquoted =
    (inner.startsWith('"') && inner.endsWith('"')) ||
    (inner.startsWith("'") && inner.endsWith("'"))
      ? inner.slice(1, -1)
      : inner;
  return unquoted || null;
}

/** Render a property-search snippet so the leading `key:` reads slightly
 * brighter than the value, matching Obsidian's subtle two-tone styling
 * (Image #3). Falls back to plain text when the snippet doesn't start with
 * the expected property name. */
function renderPropertySnippet(snippet: string, propertyName: string): React.ReactNode {
  const lower = snippet.toLowerCase();
  const keyLower = propertyName.toLowerCase();
  if (!lower.startsWith(keyLower)) return snippet;
  const after = snippet.slice(propertyName.length);
  // Expect a `:` (with optional surrounding spaces) right after the key.
  const colonIdx = after.indexOf(":");
  if (colonIdx < 0) return snippet;
  const keyPortion = snippet.slice(0, propertyName.length + colonIdx + 1);
  const valuePortion = snippet.slice(propertyName.length + colonIdx + 1);
  return (
    <>
      <span className="text-obs-textNormal">{keyPortion}</span>
      <span className="text-obs-textMuted">{valuePortion}</span>
    </>
  );
}

export function SearchPanel({ activeItemId, onSelectItem, externalRequest }: Props) {
  const [query, setQuery] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);

  // Server-backed search prefs + history. Replaces the previous
  // localStorage triple (`obs-search-sort`, `obs-search-history`,
  // `obs-search-settings`). Reads stay synchronous via the SWR cache.
  const { data: prefsData, mutate: mutatePrefs } = useSearchPreferences();
  const { data: historyData, mutate: mutateHistory } = useSearchHistory();
  const settings: SearchSettings = useMemo(
    () => ({
      collapseResults: prefsData?.collapse_results ?? DEFAULT_SETTINGS.collapseResults,
      showMoreContext:
        prefsData?.show_more_context ?? DEFAULT_SETTINGS.showMoreContext,
      explainSearchTerms:
        prefsData?.explain_search_terms ?? DEFAULT_SETTINGS.explainSearchTerms,
    }),
    [prefsData],
  );
  const sort: SearchSortKey = prefsData?.sort_order ?? "name-asc";
  const history: string[] = useMemo(
    () => (historyData ?? []).map((entry) => entry.query),
    [historyData],
  );
  // Per-file-id collapse override. Starts empty; on each new query we re-seed
  // it from the `collapseResults` setting (all-collapsed vs all-expanded).
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  // "..." menu + Copy modal + Bookmark modal state.
  const [moreOpen, setMoreOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [bookmarkOpen, setBookmarkOpen] = useState(false);
  // Bookmark groups feed the "Bookmark group" dropdown inside the modal.
  // Fetched lazily — only when the modal is open so we don't fire requests
  // on every search panel mount.
  const { mutate: globalMutate } = useSWRConfig();
  const { data: bookmarksData } = useSWR<BookmarksResponse>(
    bookmarkOpen ? "/api/bookmarks" : null,
    fetcher,
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const lastRequestNonceRef = useRef<number | null>(null);
  const sortMenuRef = useClickOutside<HTMLDivElement>(sortMenuOpen, () =>
    setSortMenuOpen(false),
  );

  const pickSort = (key: SearchSortKey) => {
    setSortMenuOpen(false);
    if (key === sort) return;
    // Optimistic update: the SWR cache reflects the new sort order
    // immediately so the table re-renders without waiting for the PATCH.
    void mutatePrefs(
      async () =>
        mutationFetcher(
          SEARCH_PREFERENCES_ENDPOINT,
          { arg: { sort_order: key } },
          "PATCH",
        ),
      {
        optimisticData: (current) => ({
          sort_order: key,
          collapse_results: current?.collapse_results ?? false,
          show_more_context: current?.show_more_context ?? false,
          explain_search_terms: current?.explain_search_terms ?? false,
        }),
        rollbackOnError: true,
        revalidate: false,
      },
    ).catch(() => {
      // SWR rolls back on failure; silent — matches the previous
      // best-effort localStorage write.
    });
  };
  const activeSortLabel =
    SEARCH_SORT_OPTIONS.find((o) => o.key === sort)?.label ?? "File name (A to Z)";

  // Sync external search requests (e.g. clicking a tag in the right sidebar).
  useEffect(() => {
    if (!externalRequest) return;
    if (externalRequest.nonce === lastRequestNonceRef.current) return;
    lastRequestNonceRef.current = externalRequest.nonce;
    setQuery(externalRequest.value);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(
        externalRequest.value.length,
        externalRequest.value.length,
      );
    });
  }, [externalRequest]);

  const debouncedQuery = useDebounce(query.trim(), 220);
  const trimmedQuery = query.trim();
  const isEmpty = query.length === 0;
  const activeToken = useMemo(() => detectActiveToken(query), [query]);
  const tagSuggestActive =
    activeToken === "tag:" && query.toLowerCase().startsWith("tag:");

  // Live search.
  const searchUrl = debouncedQuery
    ? `/api/search?q=${encodeURIComponent(debouncedQuery)}&match_case=${matchCase}`
    : null;
  const { data: results, isLoading } = useSWR<SearchResult[]>(searchUrl, fetcher);

  // Tags for autocomplete — only fetched while the tag dropdown is showing.
  const { data: tags } = useSWR<Tag[]>(tagSuggestActive ? "/api/tags" : null, fetcher);
  const tagFilter = useMemo(() => {
    if (!tagSuggestActive) return "";
    return query.slice("tag:".length).replace(/^#/, "").trim().toLowerCase();
  }, [query, tagSuggestActive]);
  const filteredTags = (tags ?? []).filter((t) =>
    tagFilter ? t.name.toLowerCase().includes(tagFilter) : true,
  );

  const persistSettings = (next: SearchSettings) => {
    void mutatePrefs(
      async () =>
        mutationFetcher(
          SEARCH_PREFERENCES_ENDPOINT,
          {
            arg: {
              collapse_results: next.collapseResults,
              show_more_context: next.showMoreContext,
              explain_search_terms: next.explainSearchTerms,
            },
          },
          "PATCH",
        ),
      {
        optimisticData: (current) => ({
          sort_order: current?.sort_order ?? "name-asc",
          collapse_results: next.collapseResults,
          show_more_context: next.showMoreContext,
          explain_search_terms: next.explainSearchTerms,
        }),
        rollbackOnError: true,
        revalidate: false,
      },
    ).catch(() => {
      // Silent — SWR rolls back.
    });
  };

  const commitToHistory = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    // Optimistic: prepend locally so the input's "history" dropdown updates
    // before the round-trip lands. The server enforces dedupe + 12-entry cap
    // and returns the canonical list, which SWR adopts on the next refetch.
    void mutateHistory(
      async () =>
        mutationFetcher<SearchHistoryEntry[], { query: string }>(
          SEARCH_HISTORY_ENDPOINT,
          { arg: { query: trimmed } },
          "POST",
        ),
      {
        optimisticData: (current) => {
          const filtered = (current ?? []).filter((h) => h.query !== trimmed);
          return [
            // Use a placeholder id; the next refetch replaces it with the
            // real row.
            { id: -1, query: trimmed, created_at: new Date().toISOString() },
            ...filtered,
          ].slice(0, 12);
        },
        rollbackOnError: true,
        revalidate: false,
      },
    ).catch(() => {
      // Silent — SWR rolls back.
    });
  };

  const clearHistory = () => {
    void mutateHistory(
      async () => {
        await mutationFetcher(SEARCH_HISTORY_ENDPOINT, undefined, "DELETE");
        return [];
      },
      {
        optimisticData: [],
        rollbackOnError: true,
        revalidate: false,
      },
    ).catch(() => {
      // Silent — SWR rolls back.
    });
  };

  const insertToken = (token: string) => {
    let next: string;
    let caret: number;
    if (token === "[property]") {
      next = "[]";
      caret = 1;
    } else {
      next = token;
      caret = token.length;
    }
    setQuery(next);
    // Refocus and move caret after the colon/inside brackets.
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(caret, caret);
    });
  };

  const appendTag = (tagName: string) => {
    const next = `tag:#${tagName}`;
    setQuery(next);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(next.length, next.length);
    });
  };

  // One group per file. Today the backend returns one SearchResult per file
  // (snippet is the single match line), so `matches` falls back to [snippet].
  // The shape supports multi-match-per-file when the backend grows that.
  const grouped = useMemo(() => {
    if (!results) return [];
    const sorted = [...results].sort((a, b) => compareSearchResults(a, b, sort));
    return sorted.map((r) => ({
      file: r,
      matches: r.matches && r.matches.length > 0
        ? r.matches
        : r.snippet
        ? [r.snippet]
        : [],
    }));
  }, [results, sort]);

  // Reseed collapsed state when the result set or the `collapseResults`
  // setting changes — "collapsed" means the group is hidden by default; the
  // user can toggle individual groups after that.
  useEffect(() => {
    if (settings.collapseResults) {
      setCollapsed(new Set(grouped.map((g) => g.file.id)));
    } else {
      setCollapsed(new Set());
    }
  }, [settings.collapseResults, grouped]);

  const moreMenuItems: MenuItem[] = useMemo(
    () => [
      {
        kind: "item",
        label: "Copy search results",
        onSelect: () => setCopyOpen(true),
      },
      {
        kind: "item",
        label: "Bookmark...",
        // Search bookmarks require a non-empty query — disable when the
        // input is empty so we don't save junk.
        disabled: trimmedQuery.length === 0,
        onSelect: () => setBookmarkOpen(true),
      },
    ],
    [trimmedQuery],
  );

  const saveSearchBookmark = async (payload: {
    title?: string;
    group_id?: number | null;
  }) => {
    await mutationFetcher("/api/bookmarks", {
      arg: {
        kind: "search",
        query: trimmedQuery,
        title: payload.title,
        group_id: payload.group_id ?? null,
      },
    });
    await globalMutate("/api/bookmarks");
  };

  const toggleCollapsed = (id: number) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const propertyName = useMemo(() => extractPropertyName(query), [query]);

  return (
    <>
      {/* Search input row — input + Aa inside, slider beside.
          `min-w-0` on the pill AND the input lets the row shrink below
          its placeholder / value width — without it, a long query like
          `path:"Untitled 2/htt/"` pushed the pill to its content width
          and shoved the `≡` sliders button off the sidebar's right edge
          (bug 5 follow-up). */}
      <div className="px-2 pt-2 pb-1.5 flex items-center gap-1.5">
        <div className="flex-1 min-w-0 flex items-center h-[32px] bg-obs-bg rounded-md border border-white/[0.06] focus-within:border-obs-accent/60 px-2 gap-1.5">
          <SearchIcon
            className="w-3.5 h-3.5 text-obs-textFaint shrink-0"
            strokeWidth={1.5}
          />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setInputFocused(true)}
            onBlur={() => setInputFocused(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitToHistory(query);
            }}
            placeholder="Search..."
            className="flex-1 min-w-0 bg-transparent outline-none text-[13px] text-obs-textNormal placeholder:text-obs-textFaint"
          />
          {/* Match the Obsidian reference: `Aa` precedes the clear `X`
              inside the input pill. Reversing this order made the toolbar
              feel inverted and was flagged in QA round 2 (bug 5). */}
          <button
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setMatchCase((v) => !v)}
            aria-label="Match case"
            title="Match case"
            className={`w-5 h-5 flex items-center justify-center rounded text-[11px] font-medium ${
              matchCase
                ? "text-obs-accent"
                : "text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.067]"
            }`}
          >
            Aa
          </button>
          {query ? (
            // Filled circular chip — matches the Obsidian reference (bug 5
            // follow-up). The X sits inside a solid muted disc so the
            // clear action reads as a chip, not a bare hover-only icon.
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="w-[18px] h-[18px] flex items-center justify-center rounded-full bg-white/[0.15] text-obs-textMuted hover:text-obs-textNormal hover:bg-white/[0.22]"
            >
              <X className="w-2.5 h-2.5" strokeWidth={2.5} />
            </button>
          ) : null}
        </div>
        <button
          className={settingsOpen ? toolbarBtnActive : toolbarBtn}
          aria-label="Search settings"
          title="Search settings"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setSettingsOpen((v) => !v)}
        >
          <SlidersHorizontal
            className={`w-4 h-4 ${settingsOpen ? "text-obs-accent" : ""}`}
            strokeWidth={1.5}
          />
        </button>
      </div>

      {/* Settings panel */}
      {settingsOpen ? (
        <div className="px-3 pb-2 border-b border-white/[0.06] mx-2 mb-2">
          {(
            [
              ["collapseResults", "Collapse results"],
              ["showMoreContext", "Show more context"],
              ["explainSearchTerms", "Explain search terms"],
            ] as const
          ).map(([key, label]) => (
            <div
              key={key}
              className="flex items-center justify-between py-2 text-[13px] text-obs-textNormal"
            >
              <span>{label}</span>
              <Switch
                checked={settings[key]}
                onChange={(next) => persistSettings({ ...settings, [key]: next })}
                ariaLabel={label}
              />
            </div>
          ))}
        </div>
      ) : null}

      {/* Explain-search-terms panel. Mirrors Obsidian: when the toggle
          is on it ALWAYS surfaces while a query is active, not just
          when the user typed a `path:` / `tag:` / … token. Lives above
          the results-count / sort row (Bug 6 follow-up) so the
          explanation sits between the input pill and the result list
          chrome — matching the reference's vertical order. */}
      {settings.explainSearchTerms && trimmedQuery ? (
        <div className="mx-2 mb-1.5 rounded-md bg-obs-bg border border-white/[0.06] px-3 py-2 text-[12px] text-obs-textMuted">
          {activeToken ? (
            <>
              <span className="text-obs-textNormal font-medium">
                {activeToken}
              </span>{" "}
              — {TOKEN_EXPLANATIONS[activeToken] ?? ""}
            </>
          ) : (
            <>
              Matches notes whose content contains{" "}
              <span className="text-obs-textNormal font-medium">
                “{trimmedQuery}”
              </span>
              .
            </>
          )}
        </div>
      ) : null}

      {/* Results-count row — visible whenever there's an active query, even
          when 0 matches. Shows "N results" with a meatballs button on the
          left and the current sort selector (with dropdown) on the right.
          Mirrors Obsidian's search panel chrome. */}
      {!isEmpty ? (
        <div className="px-3 py-1.5 border-b border-white/[0.06] flex items-center justify-between text-[12.5px] text-obs-textMuted">
          <div className="flex items-center gap-1.5">
            <span>
              {isLoading
                ? "Searching…"
                : `${(results ?? []).length} result${
                    (results ?? []).length === 1 ? "" : "s"
                  }`}
            </span>
            <div className="relative">
              <button
                aria-label="Search result options"
                title="More options"
                aria-expanded={moreOpen}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setMoreOpen((v) => !v)}
                className={`w-5 h-5 flex items-center justify-center rounded ${
                  moreOpen
                    ? "text-obs-textNormal bg-white/[0.067]"
                    : "text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.067]"
                }`}
              >
                <MoreHorizontal className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
              <Menu
                open={moreOpen}
                onClose={() => setMoreOpen(false)}
                items={moreMenuItems}
                width={210}
                position="left-0 top-full mt-1"
              />
            </div>
          </div>
          <div className="relative" ref={sortMenuRef}>
            <button
              aria-label="Change sort order"
              title="Change sort order"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setSortMenuOpen((v) => !v)}
              className={`flex items-center gap-1 rounded px-1.5 py-0.5 ${
                sortMenuOpen
                  ? "text-obs-textNormal bg-white/[0.04]"
                  : "hover:text-obs-textNormal hover:bg-white/[0.04]"
              }`}
            >
              <span>{activeSortLabel}</span>
              <ChevronsUpDown className="w-3 h-3" strokeWidth={2} />
            </button>
            {sortMenuOpen ? (
              <div className="absolute z-20 right-0 top-full mt-1 w-[240px] rounded-md bg-obs-bgAlt border border-black/40 shadow-lg py-1 text-[12.5px]">
                {SEARCH_SORT_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pickSort(opt.key)}
                    className={`w-full flex items-center pl-2 pr-3 py-1.5 text-left hover:bg-white/[0.04] ${
                      sort === opt.key
                        ? "text-obs-textNormal"
                        : "text-obs-textMuted"
                    }`}
                  >
                    <span className="w-4 h-4 mr-1 flex items-center justify-center">
                      {sort === opt.key ? (
                        <Check className="w-3.5 h-3.5" strokeWidth={2} />
                      ) : null}
                    </span>
                    {opt.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-2 pb-2 text-[13px]">
        {tagSuggestActive && inputFocused ? (
          <div className="rounded-md bg-obs-bg border border-white/[0.06] mt-1">
            <div className="flex items-center justify-between px-3 py-2 border-b border-white/[0.06]">
              <span className="text-[12.5px] font-medium text-obs-textNormal">Tags</span>
              <Info className="w-3.5 h-3.5 text-obs-textFaint" strokeWidth={1.5} />
            </div>
            {filteredTags.length === 0 ? (
              <div className="px-3 py-2 text-[12.5px] text-obs-textFaint italic">
                No tags found.
              </div>
            ) : (
              <ul className="py-1">
                {filteredTags.map((t) => (
                  <li key={t.name}>
                    <button
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => appendTag(t.name)}
                      className="w-full text-left px-3 py-1.5 text-[12.5px] text-obs-accent hover:bg-white/[0.04] flex items-center justify-between gap-2"
                    >
                      <span>#{t.name}</span>
                      <span className="text-[11px] text-obs-textFaint">{t.count}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : isEmpty && inputFocused ? (
          <>
            <div className="rounded-md bg-obs-bg border border-white/[0.06] px-3 py-2 mt-1">
              <div className="flex items-center justify-between text-obs-textNormal pb-1.5">
                <span className="text-[12.5px] font-medium">Search options</span>
                <Info className="w-3.5 h-3.5 text-obs-textFaint" strokeWidth={1.5} />
              </div>
              <ul className="space-y-0.5">
                {TOKEN_OPTIONS.map((o, idx) => (
                  <li key={o.token}>
                    <button
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => insertToken(o.token)}
                      className={`w-full text-left px-2 py-1 rounded text-[12.5px] flex gap-1.5 ${
                        idx === 0
                          ? "bg-white/[0.04] text-obs-textNormal"
                          : "hover:bg-white/[0.04]"
                      }`}
                    >
                      <span className="text-obs-textNormal">{o.token}</span>
                      <span className="text-obs-textMuted">{o.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            {history.length > 0 ? (
              <div className="rounded-md bg-obs-bg border border-white/[0.06] px-3 py-2 mt-2">
                <div className="flex items-center justify-between text-obs-textNormal pb-1.5">
                  <span className="text-[12.5px] font-medium">History</span>
                  <button
                    aria-label="Clear search history"
                    title="Clear search history"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={clearHistory}
                    className="w-5 h-5 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.067]"
                  >
                    <X className="w-3 h-3" strokeWidth={2} />
                  </button>
                </div>
                <ul className="space-y-0.5">
                  {history.map((h) => (
                    <li key={h}>
                      <button
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setQuery(h);
                          requestAnimationFrame(() => inputRef.current?.focus());
                        }}
                        className="w-full text-left px-2 py-1 rounded text-[12.5px] text-obs-textMuted hover:bg-white/[0.04]"
                      >
                        {h}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : isEmpty && !inputFocused ? (
          <div className="pt-3 px-2 text-[12.5px] text-obs-textFaint">
            No matches found.
          </div>
        ) : isLoading ? (
          <div className="pt-3 text-[12.5px] text-obs-textFaint">Searching…</div>
        ) : (grouped ?? []).length === 0 ? (
          <div className="pt-3 px-2 text-[12.5px] text-obs-textFaint">
            No matches found.
          </div>
        ) : (
          <>
            <ul className="pt-1 space-y-1.5">
              {grouped.map(({ file, matches }) => (
                <SearchResultGroup
                  key={file.id}
                  file={file}
                  // Pre-render snippets here so the extracted component
                  // doesn't need to import `renderPropertySnippet`.
                  matches={matches.map((m) =>
                    propertyName ? renderPropertySnippet(m, propertyName) : m,
                  )}
                  isCollapsed={collapsed.has(file.id)}
                  isActive={activeItemId === file.id}
                  showMoreContext={settings.showMoreContext}
                  onToggleCollapsed={toggleCollapsed}
                  onSelect={(id) => {
                    commitToHistory(trimmedQuery);
                    onSelectItem(id);
                  }}
                />
              ))}
            </ul>
          </>
        )}
      </div>
      <CopySearchResultsModal
        open={copyOpen}
        results={grouped.map((g) => g.file)}
        onClose={() => setCopyOpen(false)}
      />
      <BookmarkModal
        open={bookmarkOpen}
        item={null}
        groups={bookmarksData?.groups ?? []}
        pathRowLabel="Query"
        pathLabel={trimmedQuery}
        placeholderTitle={trimmedQuery}
        onClose={() => setBookmarkOpen(false)}
        onSave={saveSearchBookmark}
      />
    </>
  );
}

