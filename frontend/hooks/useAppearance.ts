"use client";

import { useEffect } from "react";
import useSWR, { type KeyedMutator } from "swr";

import { fetcher } from "@/lib/fetcher";
import type {
  AppearanceSettings,
  BaseColorScheme,
} from "@/components/SettingsModal/Types";

const ENDPOINT = "/api/settings/appearance";
const DARK_MQ = "(prefers-color-scheme: dark)";

/**
 * Resolves the abstract scheme to a concrete one (`"dark" | "light"`) the
 * stylesheet can act on. `"Adapt to system"` reads the OS preference.
 */
function resolveTheme(scheme: BaseColorScheme): "dark" | "light" {
  if (scheme === "Dark") return "dark";
  if (scheme === "Light") return "light";
  if (typeof window === "undefined") return "dark";
  return window.matchMedia(DARK_MQ).matches ? "dark" : "light";
}

export interface UseAppearanceResult {
  data: AppearanceSettings | undefined;
  mutate: KeyedMutator<AppearanceSettings>;
  isLoading: boolean;
}

/**
 * Single source of truth for the Appearance settings.
 *
 * - Fetches once via SWR (key = ENDPOINT) so multiple call sites share the
 *   same cache entry (the modal page + the app-wide applier).
 * - Applies `data-theme` and `--obs-accent` to <html> whenever data changes.
 * - In "Adapt to system" mode, also subscribes to the OS color-scheme media
 *   query and re-applies on flip.
 */
export function useAppearance(): UseAppearanceResult {
  const { data, mutate, isLoading } = useSWR<AppearanceSettings>(ENDPOINT, fetcher, {
    revalidateOnFocus: false,
  });

  useEffect(() => {
    if (!data || typeof document === "undefined") return;
    document.documentElement.dataset.theme = resolveTheme(data.base_color_scheme);
    document.documentElement.style.setProperty("--obs-accent", data.accent_color);
  }, [data]);

  useEffect(() => {
    if (!data || data.base_color_scheme !== "Adapt to system") return;
    if (typeof window === "undefined") return;
    const mq = window.matchMedia(DARK_MQ);
    const handler = () => {
      document.documentElement.dataset.theme = mq.matches ? "dark" : "light";
    };
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [data]);

  return { data, mutate, isLoading };
}
