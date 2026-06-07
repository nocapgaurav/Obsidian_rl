"use client";

import useSWR, { type KeyedMutator } from "swr";

import { fetcher } from "@/lib/fetcher";
import type { EditorSettings } from "@/components/SettingsModal/Types";

const ENDPOINT = "/api/settings/editor";

/**
 * Shared SWR cache for the Editor settings tab. The Settings modal mutates,
 * the EditorPane reads — both call this hook and SWR de-dupes by key so
 * toggling in Settings re-renders the editor in the same tick.
 */
export function useEditorSettings(): {
  data: EditorSettings | undefined;
  mutate: KeyedMutator<EditorSettings>;
  isLoading: boolean;
} {
  const { data, mutate, isLoading } = useSWR<EditorSettings>(ENDPOINT, fetcher, {
    revalidateOnFocus: false,
  });
  return { data, mutate, isLoading };
}

export const EDITOR_SETTINGS_ENDPOINT = ENDPOINT;
