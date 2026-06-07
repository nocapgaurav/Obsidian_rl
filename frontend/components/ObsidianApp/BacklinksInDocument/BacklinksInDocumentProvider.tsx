"use client";

// "Backlinks in document" visibility — single source of truth.
//
// One setting drives every surface that toggles or reads it:
//   - Settings → Backlinks → "Show backlinks at the bottom of notes"
//   - The tab right-click menu's "Backlinks in document" item
//   - The editor's three-dot more menu's "Backlinks in document" item
//
// All three flip the same DB-backed setting (`/api/settings/backlinks`,
// field `show_at_bottom_of_notes`) via SWR mutate, so toggling any one of
// them updates the others immediately — no per-tab override layer that
// silently desyncs from Settings.
//
// The provider stays around as a no-op wrapper so call-sites that mount it
// (ObsidianApp, NotePopup) don't need to change.

import type { ReactNode } from "react";
import { useCallback } from "react";

import { mutationFetcher } from "@/lib/fetcher";
import {
  BACKLINKS_SETTINGS_ENDPOINT,
  useBacklinksSettings,
  type BacklinksSettings,
} from "@/hooks/useBacklinksSettings";

export function BacklinksInDocumentProvider({ children }: { children: ReactNode }) {
  // No state of its own — every reader/writer talks to the shared
  // `useBacklinksSettings` SWR cache. Wrapper kept to preserve the existing
  // mount points without churning ObsidianApp / NotePopup.
  return <>{children}</>;
}

/**
 * Read-write hook for the inline-backlinks visibility.
 *
 * `tabId` is accepted for backwards-compat (some menus already pass it)
 * but ignored — visibility is global, not per-tab, so the Settings toggle
 * and either menu's checkmark stay in sync. Returns the same shape as
 * before so callers don't need to change:
 *
 *   - `effective` → current global value
 *   - `override`  → always `undefined` (kept for API parity)
 *   - `toggle()`  → flip the global setting
 *   - `setEffective(next)` → set the global setting
 *
 * SWR is mutated optimistically so the menu's ✓ flips on click without
 * waiting for the PATCH round-trip, then rolls back if the server rejects.
 */
export function useBacklinksInDocument(_tabId: number | null): {
  effective: boolean;
  override: undefined;
  toggle: () => void;
  setEffective: (next: boolean) => void;
} {
  const { data, mutate } = useBacklinksSettings();
  // Default ON until SWR fills in — matches what `BacklinksPage` shows on
  // first paint and `useBacklinksSettings` returns once the fetcher
  // resolves.
  const effective = data?.show_at_bottom_of_notes ?? true;

  const setEffective = useCallback(
    (next: boolean) => {
      if (next === effective) return;
      const optimistic: BacklinksSettings = {
        ...(data ?? { show_at_bottom_of_notes: effective }),
        show_at_bottom_of_notes: next,
      };
      void mutate(
        async () =>
          mutationFetcher<BacklinksSettings, { show_at_bottom_of_notes: boolean }>(
            BACKLINKS_SETTINGS_ENDPOINT,
            { arg: { show_at_bottom_of_notes: next } },
            "PATCH",
          ),
        { optimisticData: optimistic, revalidate: false, rollbackOnError: true },
      );
    },
    [data, effective, mutate],
  );

  const toggle = useCallback(() => {
    setEffective(!effective);
  }, [setEffective, effective]);

  return { effective, override: undefined, toggle, setEffective };
}
