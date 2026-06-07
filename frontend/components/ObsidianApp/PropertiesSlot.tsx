"use client";

import { useEffect, useState } from "react";

import { PropertiesPane } from "./PropertiesPane";
import type { Property } from "@/lib/types/properties";
import type { PropertiesInDocument } from "@/components/SettingsModal/Types";

interface Props {
  /** Editor setting → "Properties in document". */
  mode: PropertiesInDocument;
  /** Parsed frontmatter for the structured `PropertiesPane` view. */
  properties: Property[];
  /** Item id for the structured view's PATCH endpoint. */
  itemId: number | undefined;
  /** The raw `---\nyaml\n---\n` block exactly as it appears in the saved
   *  draft. Used only when `mode === "Source"` to render the YAML inline.
   *  Empty string = no frontmatter; the Source view is skipped. */
  frontmatterRaw: string;
  /** Hide the inline "+ Add property" affordance. The editor pane sets
   *  this so the only entry points for adding a property are the more-
   *  menu / tab context menu / command palette. */
  hideAdd?: boolean;
}

/**
 * Renders whichever properties-affordance the user asked for in Settings:
 *
 *   - "Visible" → the structured `PropertiesPane` (default)
 *   - "Source"  → a read-only YAML block at the top of the note, dimmed
 *                 and monospace, only when a frontmatter block exists
 *   - "Hidden"  → nothing at all
 *
 * Keeps the Source view OUT of the TipTap editor body. Feeding the raw
 * `---` lines into TipTap would let `tiptap-markdown` round-trip them as
 * horizontal-rules + paragraphs and corrupt the user's YAML on save.
 * Showing the raw block as a static `<pre>` next to the editor preserves
 * "I can see the source" without touching the editable surface.
 */
export function PropertiesSlot({
  mode,
  properties,
  itemId,
  frontmatterRaw,
  hideAdd,
}: Props) {
  // "Add file property" command can target a note whose properties section
  // is hidden (mode === "Hidden") or rendered as raw YAML (mode === "Source").
  // In either case we need to surface the structured PropertiesPane so the
  // AddPropertyRow has somewhere to mount. We track a per-itemId override
  // flag, reset whenever the active item changes so a previous override
  // doesn't bleed into an unrelated note.
  const [forceStructured, setForceStructured] = useState(false);
  useEffect(() => {
    setForceStructured(false);
  }, [itemId]);
  useEffect(() => {
    if (itemId == null) return;
    if (typeof window === "undefined") return;
    // When `mode` is "Hidden" or "Source", PropertiesPane isn't mounted, so
    // ITS obs:add-file-property listener doesn't exist yet. The command
    // palette / hotkey fires the event once → only this slot catches it →
    // we toggle `forceStructured` → PropertiesPane mounts a render later,
    // but by then the event is gone, so AddPropertyRow never opens.
    //
    // Fix: after force-mounting, re-dispatch the same event on the next
    // microtask so the now-mounted PropertiesPane catches it. A closure
    // `relaying` flag suppresses the re-entry on our own redispatch.
    let relaying = false;
    const handler = (e: Event) => {
      if (relaying) return;
      const detail = (e as CustomEvent<{ itemId?: number }>).detail;
      if (detail?.itemId !== itemId) return;
      setForceStructured(true);
      relaying = true;
      const targetId = detail.itemId;
      queueMicrotask(() => {
        window.dispatchEvent(
          new CustomEvent("obs:add-file-property", { detail: { itemId: targetId } }),
        );
        relaying = false;
      });
    };
    window.addEventListener("obs:add-file-property", handler);
    return () => window.removeEventListener("obs:add-file-property", handler);
  }, [itemId]);

  if (!forceStructured) {
    if (mode === "Hidden") return null;
    if (mode === "Source") {
      if (!frontmatterRaw) return null;
      return (
        <pre
          aria-label="Frontmatter (source view)"
          className="font-mono text-[12.5px] leading-snug text-obs-textMuted bg-white/[0.02] border border-white/[0.06] rounded px-3 py-2 mb-4 whitespace-pre-wrap select-text"
        >
          {frontmatterRaw}
        </pre>
      );
    }
  }
  return (
    <PropertiesPane properties={properties} itemId={itemId} hideAdd={hideAdd} />
  );
}
