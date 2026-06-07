"use client";

import useSWR, { type KeyedMutator } from "swr";

import { fetcher } from "@/lib/fetcher";

export interface BacklinksSettings {
  /** When on, EditorPane renders a "Linked mentions" / "Unlinked mentions"
   *  section at the bottom of every markdown note. Mirrors Obsidian's
   *  Backlinks core-plugin toggle of the same name. */
  show_at_bottom_of_notes: boolean;
}

export type BacklinksSettingsUpdate = Partial<BacklinksSettings>;

const ENDPOINT = "/api/settings/backlinks";

/**
 * Shared SWR cache for the Backlinks plugin settings. The settings page
 * PATCHes; EditorPane reads to decide whether to render the in-document
 * backlinks section. Same SWR key means a toggle in Settings updates the
 * editor immediately without a refetch.
 */
export function useBacklinksSettings(): {
  data: BacklinksSettings | undefined;
  mutate: KeyedMutator<BacklinksSettings>;
  isLoading: boolean;
} {
  const { data, mutate, isLoading } = useSWR<BacklinksSettings>(ENDPOINT, fetcher, {
    revalidateOnFocus: false,
  });
  return { data, mutate, isLoading };
}

export const BACKLINKS_SETTINGS_ENDPOINT = ENDPOINT;
