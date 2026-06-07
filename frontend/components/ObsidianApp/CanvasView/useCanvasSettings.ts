"use client";

import { useMemo } from "react";
import useSWR from "swr";

import { fetcher, mutationFetcher } from "@/lib/fetcher";

import type { CanvasSettings } from "./CanvasSettingsMenu";

const ENDPOINT = "/api/settings/canvas";

const DEFAULT_SETTINGS: CanvasSettings = {
  snapToGrid: true,
  snapToObjects: true,
  readOnly: false,
};

interface CanvasSettingsApi {
  snap_to_grid: boolean;
  snap_to_objects: boolean;
  read_only: boolean;
}

function fromApi(row: CanvasSettingsApi | undefined): CanvasSettings {
  if (!row) return DEFAULT_SETTINGS;
  return {
    snapToGrid: row.snap_to_grid,
    snapToObjects: row.snap_to_objects,
    readOnly: row.read_only,
  };
}

// SWR-backed Canvas settings. Replaces the previous localStorage store
// (`obs:canvas-settings`). Single endpoint covers all three toggles;
// updates are optimistic so the popover responds instantly. Errors silently
// roll back the cache — matches the previous "best effort" semantics.
export function useCanvasSettings(): [
  CanvasSettings,
  (next: CanvasSettings) => void,
] {
  const { data, mutate } = useSWR<CanvasSettingsApi>(ENDPOINT, fetcher, {
    revalidateOnFocus: false,
  });

  const settings = useMemo(() => fromApi(data), [data]);

  const update = (next: CanvasSettings) => {
    void mutate(
      async () =>
        mutationFetcher<CanvasSettingsApi, Partial<CanvasSettingsApi>>(
          ENDPOINT,
          {
            arg: {
              snap_to_grid: next.snapToGrid,
              snap_to_objects: next.snapToObjects,
              read_only: next.readOnly,
            },
          },
          "PATCH",
        ),
      {
        optimisticData: {
          snap_to_grid: next.snapToGrid,
          snap_to_objects: next.snapToObjects,
          read_only: next.readOnly,
        },
        rollbackOnError: true,
        revalidate: false,
      },
    ).catch(() => {
      // SWR rolls back on failure; silent.
    });
  };

  return [settings, update];
}
