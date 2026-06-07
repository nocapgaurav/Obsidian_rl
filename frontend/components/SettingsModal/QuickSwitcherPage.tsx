"use client";

import { useCallback } from "react";
import useSWR, { type KeyedMutator } from "swr";

import { fetcher, mutationFetcher } from "@/lib/fetcher";
import { SettingRow, SettingsCard, ToggleSwitch } from "./Controls";
import type { QuickSwitcherSettings, QuickSwitcherUpdate } from "./Types";

const ENDPOINT = "/api/settings/quick-switcher";

function usePatch(
  data: QuickSwitcherSettings | undefined,
  mutate: KeyedMutator<QuickSwitcherSettings>,
) {
  return useCallback(
    async (update: QuickSwitcherUpdate) => {
      if (!data) return;
      const optimistic: QuickSwitcherSettings = { ...data, ...update };
      await mutate(
        async () =>
          mutationFetcher<QuickSwitcherSettings, QuickSwitcherUpdate>(
            ENDPOINT,
            { arg: update },
            "PATCH",
          ),
        { optimisticData: optimistic, revalidate: false, rollbackOnError: true },
      );
    },
    [data, mutate],
  );
}

export function QuickSwitcherPage() {
  const { data, mutate, isLoading } = useSWR<QuickSwitcherSettings>(ENDPOINT, fetcher, {
    revalidateOnFocus: false,
  });
  const update = usePatch(data, mutate);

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
            title="Show existing only"
            description="Only show results from existing files. Links to files that are not yet created will be hidden."
          >
            <ToggleSwitch
              checked={data.show_existing_only}
              ariaLabel="Show existing only"
              onChange={(v) => void update({ show_existing_only: v })}
            />
          </SettingRow>

          <SettingRow
            title="Show attachments"
            description="Show attachment files like images, videos, and PDFs."
          >
            <ToggleSwitch
              checked={data.show_attachments}
              ariaLabel="Show attachments"
              onChange={(v) => void update({ show_attachments: v })}
              disabled
            />
          </SettingRow>
        </SettingsCard>
      </div>
    </div>
  );
}
