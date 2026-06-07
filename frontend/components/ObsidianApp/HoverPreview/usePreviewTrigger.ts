"use client";

// `usePreviewTrigger` — the hook every hoverable surface uses to opt into
// the page-preview popover. Returns spreadable props that drive show/hide
// based on the user's Page Preview settings:
//
//   require_ctrl = true  → preview shows only while the user holds
//                          Ctrl/Cmd during hover (Obsidian default)
//   require_ctrl = false → preview shows on plain hover, after `HOVER_DELAY_MS`
//
// Either way, the preview is anchored to the trigger element's
// bounding rect at the moment of activation, so a long-form trigger
// (like a tab header) gets a sensibly placed card.
//
// The hook resolves the preview target via either:
//   - `itemId`    — caller already knows the vault item id (file rows, tabs)
//   - `targetName` — caller has a wikilink name; we resolve it case-
//                    insensitively against the items SWR cache. If no match,
//                    the card renders an "unresolved link" placeholder.

import { useCallback, useEffect, useRef } from "react";
import useSWR from "swr";

import { fetcher } from "@/lib/fetcher";
import { usePagePreviewSettings, type PagePreviewSettings } from "@/hooks/usePagePreviewSettings";
import type { VaultItem } from "@/components/ObsidianApp/types";

import { useHoverPreview } from "./HoverPreviewProvider";

const HOVER_DELAY_MS = 320;

export interface UsePreviewTriggerArgs {
  /** Which Page-Preview toggle governs this surface. */
  context: keyof PagePreviewSettings;
  /** Resolved vault item id, when the caller already has one. */
  itemId?: number | null;
  /** Wikilink target name (mutually exclusive with itemId; one must be set). */
  targetName?: string | null;
  /** When false, the trigger short-circuits — no preview ever shows.
   *  Useful for "is this even a markdown note?" gating. */
  enabled?: boolean;
}

export interface PreviewTriggerProps {
  onMouseEnter: (e: React.MouseEvent<HTMLElement>) => void;
  onMouseLeave: () => void;
  onMouseMove: (e: React.MouseEvent<HTMLElement>) => void;
}

export function usePreviewTrigger({
  context,
  itemId = null,
  targetName = null,
  enabled = true,
}: UsePreviewTriggerArgs): PreviewTriggerProps {
  const { show, hide } = useHoverPreview();
  const { data: prefs } = usePagePreviewSettings();
  const requireCtrl = prefs?.[context] ?? false;

  // Items list — used when the caller only has a target name. Re-uses the
  // single shared cache key so we don't fan out fetches per trigger.
  const { data: items } = useSWR<VaultItem[]>(
    targetName ? "/api/vault/items" : null,
    fetcher,
  );

  const resolvedItemId = useResolveItemId({
    itemId,
    targetName,
    items: items ?? null,
  });

  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoveredElRef = useRef<HTMLElement | null>(null);
  const ctrlHeldRef = useRef(false);
  const ctrlListenerAttachedRef = useRef(false);

  const clearShowTimer = useCallback(() => {
    if (showTimerRef.current != null) {
      clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
  }, []);

  // Trigger the preview now. Reads the trigger element's bounding rect
  // fresh so a tab/file row that scrolled mid-hover still anchors correctly.
  const trigger = useCallback(() => {
    const el = hoveredElRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    show({
      itemId: resolvedItemId,
      targetName: targetName ?? null,
      anchorRect: {
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
      },
      key: `${context}:${resolvedItemId ?? targetName ?? ""}`,
    });
  }, [context, resolvedItemId, show, targetName]);

  // Watch the Ctrl/Cmd key state while the user is hovering AND the
  // require-Ctrl mode is on. When the key goes down, fire immediately.
  // When it goes up, hide.
  useEffect(() => {
    if (!enabled || !requireCtrl) return;
    const onDown = (e: KeyboardEvent) => {
      if (e.key === "Control" || e.key === "Meta") {
        ctrlHeldRef.current = true;
        if (hoveredElRef.current) trigger();
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === "Control" || e.key === "Meta") {
        ctrlHeldRef.current = false;
        if (hoveredElRef.current) hide();
      }
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    ctrlListenerAttachedRef.current = true;
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      ctrlListenerAttachedRef.current = false;
    };
  }, [enabled, requireCtrl, trigger, hide]);

  const onMouseEnter = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (!enabled) return;
      hoveredElRef.current = e.currentTarget;
      clearShowTimer();

      // Capture the current modifier state from the entering event — the
      // user may have pressed Ctrl before crossing the trigger boundary,
      // in which case keydown won't fire while they're already hovered.
      ctrlHeldRef.current = e.ctrlKey || e.metaKey;

      if (requireCtrl) {
        // Only show if Ctrl is already held; otherwise wait for the keydown
        // listener to catch it.
        if (ctrlHeldRef.current) trigger();
        return;
      }

      // Plain-hover mode — debounce to avoid triggers during quick mouse
      // sweeps across linked text.
      showTimerRef.current = setTimeout(() => {
        showTimerRef.current = null;
        if (hoveredElRef.current) trigger();
      }, HOVER_DELAY_MS);
    },
    [clearShowTimer, enabled, requireCtrl, trigger],
  );

  const onMouseMove = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      // Keep the captured anchor element fresh as the user shifts pointer
      // within the trigger. Also lets us pick up modifier-press transitions
      // mid-hover when keydown didn't already (e.g. user moved mouse first,
      // then pressed Ctrl).
      if (!enabled || !requireCtrl) return;
      const held = e.ctrlKey || e.metaKey;
      if (held && !ctrlHeldRef.current) {
        ctrlHeldRef.current = true;
        trigger();
      } else if (!held && ctrlHeldRef.current) {
        ctrlHeldRef.current = false;
        hide();
      }
    },
    [enabled, requireCtrl, trigger, hide],
  );

  const onMouseLeave = useCallback(() => {
    hoveredElRef.current = null;
    clearShowTimer();
    hide();
  }, [clearShowTimer, hide]);

  return { onMouseEnter, onMouseLeave, onMouseMove };
}

/** Case-insensitive resolution of a target name → item id from the cached
 *  items list. Returns null when no match (the card renders "unresolved"). */
function useResolveItemId({
  itemId,
  targetName,
  items,
}: {
  itemId: number | null;
  targetName: string | null;
  items: VaultItem[] | null;
}): number | null {
  if (itemId != null) return itemId;
  if (!targetName || !items) return null;
  const needle = targetName.trim().toLowerCase();
  if (!needle) return null;
  for (const item of items) {
    if (item.kind !== "markdown") continue;
    if (item.name.toLowerCase() === needle) return item.id;
  }
  return null;
}
