"use client";

import useSWR from "swr";

import { fetcher } from "@/lib/fetcher";

// Returns the distinct stringified values seen for a given frontmatter
// property `name` across the whole vault. Backs the inline autocomplete
// dropdown in the property editor — typing in a list/text field surfaces
// values that already exist on other notes so the user reuses the same
// string instead of accidentally creating near-duplicates.
//
// `name` is the bare property key (no `note.` prefix). Pass `null` to
// disable the fetch (e.g. when no field is focused).
export function usePropertyValueSuggestions(name: string | null) {
  const key = name ? `/api/properties/${encodeURIComponent(name)}/values` : null;
  const { data, error, isLoading } = useSWR<string[]>(key, fetcher);
  return {
    values: data ?? [],
    error,
    isLoading,
  };
}
