"use client";

import useSWR, { type KeyedMutator } from "swr";

import { fetcher } from "@/lib/fetcher";

const ENDPOINT = "/api/search/history";

export interface SearchHistoryEntry {
  id: number;
  query: string;
  created_at: string;
}

export interface UseSearchHistoryResult {
  data: SearchHistoryEntry[] | undefined;
  mutate: KeyedMutator<SearchHistoryEntry[]>;
  isLoading: boolean;
}

/**
 * SWR-backed hook for the Search panel's history list. Replaces the
 * `localStorage["obs-search-history"]` store.
 *
 * The backend enforces newest-first ordering, dedupes by query string, and
 * caps the list at 12 entries (matches the previous client-side cap).
 */
export function useSearchHistory(): UseSearchHistoryResult {
  const { data, mutate, isLoading } = useSWR<SearchHistoryEntry[]>(ENDPOINT, fetcher, {
    revalidateOnFocus: false,
  });
  return { data, mutate, isLoading };
}

export const SEARCH_HISTORY_ENDPOINT = ENDPOINT;
