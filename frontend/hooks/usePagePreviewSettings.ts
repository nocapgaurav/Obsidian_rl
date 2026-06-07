"use client";

import useSWR, { type KeyedMutator } from "swr";

import { fetcher } from "@/lib/fetcher";

export interface PagePreviewSettings {
  search_backlinks_outgoing: boolean;
  reading_view: boolean;
  editing_view: boolean;
  tab_header: boolean;
  files: boolean;
  properties_view: boolean;
  bookmarks: boolean;
  outline: boolean;
  bases: boolean;
  graph_view: boolean;
}

export type PagePreviewSettingsUpdate = Partial<PagePreviewSettings>;

const ENDPOINT = "/api/settings/page-preview";

/**
 * Shared SWR cache for Page Preview settings. The settings tab mutates,
 * downstream consumers (the actual hover-preview implementation built by a
 * teammate elsewhere in the app) just call this hook to read.
 */
export function usePagePreviewSettings(): {
  data: PagePreviewSettings | undefined;
  mutate: KeyedMutator<PagePreviewSettings>;
  isLoading: boolean;
} {
  const { data, mutate, isLoading } = useSWR<PagePreviewSettings>(ENDPOINT, fetcher, {
    revalidateOnFocus: false,
  });
  return { data, mutate, isLoading };
}

export const PAGE_PREVIEW_ENDPOINT = ENDPOINT;
