"use client";

import useSWR, { type KeyedMutator } from "swr";

import { fetcher } from "@/lib/fetcher";
import type { FilesAndLinksSettings } from "@/components/SettingsModal/Types";

const ENDPOINT = "/api/settings/files-and-links";

/**
 * Shared SWR cache for the Files & Links settings tab. The Settings modal
 * patches; the shell reads `default_file_to_open` on first load to pick
 * what tab the user lands on.
 */
export function useFilesAndLinksSettings(): {
  data: FilesAndLinksSettings | undefined;
  mutate: KeyedMutator<FilesAndLinksSettings>;
  isLoading: boolean;
} {
  const { data, mutate, isLoading } = useSWR<FilesAndLinksSettings>(
    ENDPOINT,
    fetcher,
    { revalidateOnFocus: false },
  );
  return { data, mutate, isLoading };
}

export const FILES_AND_LINKS_SETTINGS_ENDPOINT = ENDPOINT;
