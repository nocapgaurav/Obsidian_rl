"use client";

import useSWR, { type KeyedMutator } from "swr";

import { fetcher } from "@/lib/fetcher";
import type { SettingsGeneral } from "@/components/SettingsModal/Types";

const ENDPOINT = "/api/settings/general";

export interface UseGeneralSettingsResult {
  data: SettingsGeneral | undefined;
  mutate: KeyedMutator<SettingsGeneral>;
  isLoading: boolean;
}

/**
 * Shared SWR hook for `/api/settings/general`. The Settings modal mounts
 * `useSWR<SettingsGeneral>` on the same key; both call sites share the
 * cache entry so the modal's optimistic PATCHes also update the app shell,
 * and vice versa.
 *
 * Currently used by ObsidianApp to read/write `skip_delete_confirm` (the
 * server-backed replacement for the previous `obs:skipDeleteConfirm`
 * localStorage flag).
 */
export function useGeneralSettings(): UseGeneralSettingsResult {
  const { data, mutate, isLoading } = useSWR<SettingsGeneral>(ENDPOINT, fetcher, {
    revalidateOnFocus: false,
  });
  return { data, mutate, isLoading };
}

export const GENERAL_SETTINGS_ENDPOINT = ENDPOINT;
