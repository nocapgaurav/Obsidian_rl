"use client";

// Renders a single `[[target|alias]]` wikilink as a styled inline button.
//
// Resolved (target exists in the vault) → solid accent color + soft underline.
// Unresolved → muted color + dashed underline (matches Obsidian).
//
// Click → dispatches `obs:wikilink-click` on `window`. The listener in
// ObsidianApp resolves the target to an item id and opens it. The optional
// `mode` prop lets callers opt into "search-on-miss" semantics — used by
// property chips where auto-creating a note on a miss is surprising.
// Default is "open-or-create" (classic body-wikilink).
//
// Hover → page-preview popover via `usePreviewTrigger`. Defaults to the
// `reading_view` context (this chip is the reading-mode renderer); the
// editing-mode TipTap node sets its own context. Callers may override via
// the `previewContext` prop when this chip is mounted in a different
// surface (e.g. property pane embeds it for list values).
//
// Implementation note: we deliberately use a <button>, not an <a href="#">.
// Chrome (and several other browsers) will spawn a real browser tab on
// Ctrl/Cmd/Shift+click of an anchor element, even when the click handler
// calls `event.preventDefault()` — the new-tab decision is made before the
// onClick runs. A <button> never triggers that path, so modifier-clicks
// stay inside the app and the dispatcher's `openInNewTab` flag is honored
// for our own in-app tab strip instead.

import { cn } from "@/lib/utils";
import { useResolveWikilink } from "@/hooks/useResolveWikilink";
import { looksLikeExternalTarget } from "@/lib/externalLinks";
import type { PagePreviewSettings } from "@/hooks/usePagePreviewSettings";

import { usePreviewTrigger } from "../HoverPreview";
import { dispatchWikilinkClick, type WikilinkClickMode } from "./wikilinkClick";

export interface WikilinkChipProps {
  target: string;
  alias: string | null;
  mode?: WikilinkClickMode;
  /** Page-preview toggle that governs hover behavior for this chip's host
   *  surface. Defaults to `reading_view`. */
  previewContext?: keyof PagePreviewSettings;
}

export function WikilinkChip({
  target,
  alias,
  mode,
  previewContext = "reading_view",
}: WikilinkChipProps) {
  // `null` means "still loading the vault list" — show the resolved style by
  // default so we don't flash dashed underlines while SWR hydrates.
  const resolved = useResolveWikilink(target);
  const isUnresolved = resolved === false;
  const isExternalLink = isUnresolved && looksLikeExternalTarget(target);
  const label = alias || target;
  const previewProps = usePreviewTrigger({
    context: previewContext,
    targetName: target,
  });
  return (
    <button
      type="button"
      disabled={isExternalLink}
      onClick={(e) => {
        if (isExternalLink) return;
        dispatchWikilinkClick(
          target,
          e.ctrlKey || e.metaKey || e.shiftKey,
          mode,
        );
      }}
      onAuxClick={(e) => {
        if (isExternalLink) return;
        // Middle mouse button → new tab.
        if (e.button === 1) {
          e.preventDefault();
          dispatchWikilinkClick(target, true, mode);
        }
      }}
      {...previewProps}
      data-wikilink-target={target}
      data-wikilink-resolved={resolved === null ? "loading" : String(resolved)}
      className={cn(
        "inline bg-transparent p-0 m-0 font-inherit",
        isExternalLink && "cursor-not-allowed opacity-50",
        !isExternalLink && "cursor-pointer",
        // Solid resolved style.
        !isUnresolved &&
          "text-[color:var(--obs-accent,#8b5cf6)] underline decoration-[color:var(--obs-accent,#8b5cf6)]/40 hover:decoration-[color:var(--obs-accent,#8b5cf6)]",
        // Unresolved: muted accent + dashed underline so the user can tell at
        // a glance that the target note doesn't exist yet.
        isUnresolved && !isExternalLink &&
          "text-[color:var(--obs-text-faint,#999)] underline decoration-dashed decoration-[color:var(--obs-text-faint,#999)]/70 hover:text-[color:var(--obs-text,#dcddde)] hover:decoration-[color:var(--obs-text,#dcddde)]/80",
        // External links: permanently disabled style
        isExternalLink &&
          "text-[color:var(--obs-text-faint,#999)] underline decoration-dashed decoration-[color:var(--obs-text-faint,#999)]/70",
      )}
      title={isExternalLink ? "External links are not clickable" : undefined}
    >
      {label}
    </button>
  );
}
