"use client";

import useSWR, { type KeyedMutator } from "swr";

import { fetcher } from "@/lib/fetcher";

export interface CommandPaletteSettings {
  /** Ordered list of pinned command ids. Order is meaningful — the array
   *  index is the row's position in the Settings → Command palette list,
   *  driven by the drag-to-reorder handle. */
  pinned_command_ids: string[];
}

export type CommandPaletteSettingsUpdate = Partial<CommandPaletteSettings>;

const ENDPOINT = "/api/settings/command-palette";

/**
 * SWR-backed Command palette settings. Currently exposes only the pinned
 * list, but the hook + endpoint are shaped so adding more fields later
 * (e.g. a "Show shortcuts" toggle) doesn't require touching call sites.
 */
export function useCommandPaletteSettings(): {
  data: CommandPaletteSettings | undefined;
  mutate: KeyedMutator<CommandPaletteSettings>;
  isLoading: boolean;
} {
  const { data, mutate, isLoading } = useSWR<CommandPaletteSettings>(
    ENDPOINT,
    fetcher,
    { revalidateOnFocus: false },
  );
  return { data, mutate, isLoading };
}

export const COMMAND_PALETTE_SETTINGS_ENDPOINT = ENDPOINT;
