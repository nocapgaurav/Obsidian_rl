"use client";

import useSWR, { type KeyedMutator } from "swr";

import { fetcher } from "@/lib/fetcher";

const ENDPOINT = "/api/settings/search-preferences";

export type SearchSortKey =
  | "name-asc"
  | "name-desc"
  | "updated-desc"
  | "updated-asc"
  | "created-desc"
  | "created-asc";

export interface SearchPreferences {
  sort_order: SearchSortKey;
  collapse_results: boolean;
  show_more_context: boolean;
  explain_search_terms: boolean;
}

export interface UseSearchPreferencesResult {
  data: SearchPreferences | undefined;
  mutate: KeyedMutator<SearchPreferences>;
  isLoading: boolean;
}

/**
 * SWR-backed hook for the Search panel's UI toggles. Replaces the previous
 * `localStorage` stores (`obs-search-sort`, `obs-search-settings`).
 *
 * Single endpoint covers both sort order and the three settings checkboxes
 * (collapse, more context, explain terms) so the SearchPanel reads one
 * cached object and mutations only invalidate one key.
 */
export function useSearchPreferences(): UseSearchPreferencesResult {
  const { data, mutate, isLoading } = useSWR<SearchPreferences>(ENDPOINT, fetcher, {
    revalidateOnFocus: false,
  });
  return { data, mutate, isLoading };
}

export const SEARCH_PREFERENCES_ENDPOINT = ENDPOINT;
