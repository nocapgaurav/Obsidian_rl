"use client";

import { useCallback } from "react";

import { mutationFetcher } from "@/lib/fetcher";
import {
  BACKLINKS_SETTINGS_ENDPOINT,
  useBacklinksSettings,
  type BacklinksSettings,
  type BacklinksSettingsUpdate,
} from "@/hooks/useBacklinksSettings";

import { SettingRow, SettingsCard, ToggleSwitch } from "./Controls";

/**
 * Backlinks core-plugin settings page. Replaces the previous
 * `PlaceholderPage` stub. Currently one toggle — "Show backlinks at the
 * bottom of notes" — gating the inline Linked / Unlinked mentions section
 * EditorPane renders below each note.
 */
export function BacklinksPage() {
  const { data, mutate, isLoading } = useBacklinksSettings();

  const patch = useCallback(
    async (update: BacklinksSettingsUpdate) => {
      if (!data) return;
      const optimistic: BacklinksSettings = { ...data, ...update };
      await mutate(
        async () =>
          mutationFetcher<BacklinksSettings, BacklinksSettingsUpdate>(
            BACKLINKS_SETTINGS_ENDPOINT,
            { arg: update },
            "PATCH",
          ),
        { optimisticData: optimistic, revalidate: false, rollbackOnError: true },
      );
    },
    [data, mutate],
  );

  if (isLoading || !data) {
    return (
      <div className="flex-1 flex items-center justify-center text-obs-textFaint text-[13px]">
        Loading…
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto px-8 pt-12 pb-10">
        <SettingsCard>
          <SettingRow
            title="Show backlinks at the bottom of notes"
            description="Make backlinks visible in new tabs by default."
          >
            <ToggleSwitch
              checked={data.show_at_bottom_of_notes}
              ariaLabel="Show backlinks at the bottom of notes"
              onChange={(v) => void patch({ show_at_bottom_of_notes: v })}
            />
          </SettingRow>
        </SettingsCard>
      </div>
    </div>
  );
}
