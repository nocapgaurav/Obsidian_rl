"use client";

import useSWR, { type KeyedMutator } from "swr";

import { fetcher } from "@/lib/fetcher";

export interface DailyNotesSettings {
  date_format: string;
  new_file_location: string;
  template_file_location: string;
}

export type DailyNotesSettingsUpdate = Partial<DailyNotesSettings>;

const ENDPOINT = "/api/settings/daily-notes";

/**
 * Shared SWR cache for Daily Notes settings. The Settings modal page mutates,
 * the FileList reads — both call this hook and SWR de-dupes by key so changes
 * propagate without a refetch.
 */
export function useDailyNotesSettings(): {
  data: DailyNotesSettings | undefined;
  mutate: KeyedMutator<DailyNotesSettings>;
  isLoading: boolean;
} {
  const { data, mutate, isLoading } = useSWR<DailyNotesSettings>(ENDPOINT, fetcher, {
    revalidateOnFocus: false,
  });
  return { data, mutate, isLoading };
}

export const DAILY_NOTES_ENDPOINT = ENDPOINT;
