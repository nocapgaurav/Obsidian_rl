"use client";

import { useCallback } from "react";

import { mutationFetcher } from "@/lib/fetcher";
import {
  PAGE_PREVIEW_ENDPOINT,
  usePagePreviewSettings,
  type PagePreviewSettings,
  type PagePreviewSettingsUpdate,
} from "@/hooks/usePagePreviewSettings";
import { SettingRow, SettingsCard, ToggleSwitch } from "./Controls";

/**
 * Each row's `field` is the API field; the page is fully data-driven so
 * adding/removing a surface is a one-line change.
 */
const ROWS: ReadonlyArray<{
  field: keyof PagePreviewSettings;
  label: string;
}> = [
  { field: "search_backlinks_outgoing", label: "Search, Backlinks, and Outgoing links" },
  { field: "reading_view", label: "Reading view" },
  { field: "editing_view", label: "Editing view" },
  { field: "tab_header", label: "Tab header" },
  { field: "files", label: "Files" },
  { field: "properties_view", label: "Properties view" },
  { field: "bookmarks", label: "Bookmarks" },
  { field: "outline", label: "Outline" },
  { field: "bases", label: "Bases" },
  { field: "graph_view", label: "Graph view" },
];

export function PagePreviewPage() {
  const { data, mutate, isLoading } = usePagePreviewSettings();

  const patch = useCallback(
    async (update: PagePreviewSettingsUpdate) => {
      if (!data) return;
      const optimistic: PagePreviewSettings = { ...data, ...update };
      await mutate(
        async () =>
          mutationFetcher<PagePreviewSettings, PagePreviewSettingsUpdate>(
            PAGE_PREVIEW_ENDPOINT,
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
        <h3 className="text-[15px] font-semibold text-obs-textNormal mb-2">
          Require Ctrl to trigger page preview on hover
        </h3>
        <SettingsCard>
          {ROWS.map(({ field, label }) => (
            <SettingRow key={field} title={label}>
              <ToggleSwitch
                checked={data[field]}
                ariaLabel={label}
                onChange={(v) => void patch({ [field]: v } as PagePreviewSettingsUpdate)}
              />
            </SettingRow>
          ))}
        </SettingsCard>
      </div>
    </div>
  );
}
