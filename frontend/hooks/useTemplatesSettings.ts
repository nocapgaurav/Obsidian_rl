"use client";

import useSWR, { type KeyedMutator } from "swr";

import { fetcher } from "@/lib/fetcher";

export interface TemplatesSettings {
  /** Vault-relative path to the folder whose files are usable as templates.
   *  Empty string = no folder configured; "Insert template" surfaces an
   *  empty-state message instead of a picker. */
  folder: string;
  /** moment.js-style format string consumed by `{{date}}`. */
  date_format: string;
  /** Same, for `{{time}}`. */
  time_format: string;
}

export type TemplatesSettingsUpdate = Partial<TemplatesSettings>;

const ENDPOINT = "/api/settings/templates";

/**
 * Shared SWR cache for Templates settings. The Settings modal page mutates;
 * the Insert-template modal + EditorPane command handler read. Both use the
 * same key so PATCHes propagate without a refetch.
 */
export function useTemplatesSettings(): {
  data: TemplatesSettings | undefined;
  mutate: KeyedMutator<TemplatesSettings>;
  isLoading: boolean;
} {
  const { data, mutate, isLoading } = useSWR<TemplatesSettings>(ENDPOINT, fetcher, {
    revalidateOnFocus: false,
  });
  return { data, mutate, isLoading };
}

export const TEMPLATES_SETTINGS_ENDPOINT = ENDPOINT;
