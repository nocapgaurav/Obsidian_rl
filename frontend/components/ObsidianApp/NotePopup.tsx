"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";

import { fetcher } from "@/lib/fetcher";
import { BacklinksInDocumentProvider } from "./BacklinksInDocument";
import { EditorTabModeProvider } from "./EditorTabMode";
import { EditorPane } from "./EditorPane";
import { HoverPreviewProvider } from "./HoverPreview";
import type { VaultItem } from "./types";

/**
 * Standalone single-note window used by "Open / Move to new window" — strips
 * all app chrome (sidebars, tab strip, settings) and renders just the editor
 * for one vault item. Same backend, same auto-save, same SWR cache as the
 * main window.
 *
 * The active item is read from `?item=<name>` on the URL (e.g.
 * `?item=Meeting%20Notes`). We resolve the name back to an item id by
 * looking it up in the vault items SWR cache. Numeric values are still
 * accepted as a fallback so legacy popup URLs from older builds still work.
 * We defer the read to `useEffect` so the SSR + first-client renders produce
 * identical markup (avoiding the hydration mismatch we'd get reading
 * `window.location` during initial state).
 */
export function NotePopup() {
  // `undefined` = haven't read URL yet (SSR-safe blank).
  // `null` = read URL but no `item` param.
  // `string` = item name (or numeric fallback) to resolve.
  const [paramRaw, setParamRaw] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const raw = new URLSearchParams(window.location.search).get("item");
    setParamRaw(raw ?? null);
  }, []);

  const { data: items } = useSWR<VaultItem[]>(
    paramRaw ? "/api/vault/items" : null,
    fetcher,
  );

  // Resolve the URL param to a real item id. Name match is case-insensitive
  // and prefers markdown notes when several items share a name. Numeric IDs
  // (legacy URLs) bypass the lookup.
  const itemId = useMemo<number | null | undefined>(() => {
    if (paramRaw === undefined) return undefined;
    if (paramRaw === null || paramRaw === "") return null;
    const asNumber = Number(paramRaw);
    if (Number.isFinite(asNumber) && asNumber > 0 && String(asNumber) === paramRaw) {
      return asNumber;
    }
    if (!items) return undefined; // still loading the lookup table
    const needle = paramRaw.toLowerCase();
    const markdownHit = items.find(
      (it) => it.kind === "markdown" && it.name.toLowerCase() === needle,
    );
    if (markdownHit) return markdownHit.id;
    const anyHit = items.find((it) => it.name.toLowerCase() === needle);
    return anyHit?.id ?? null;
  }, [items, paramRaw]);

  // Reflect the item name in the OS window title so the popup is easy to find
  // in the taskbar / window switcher.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const title = paramRaw && paramRaw !== "" ? `Obsidian — ${paramRaw}` : "Obsidian — Untitled";
    document.title = title;
  }, [paramRaw]);

  if (itemId === undefined) {
    return (
      <div className="h-screen w-screen flex flex-col bg-obs-bg text-obs-textNormal font-sans" />
    );
  }

  return (
    // HoverPreviewProvider wraps the others so the embedded PropertyRow /
    // EditableValue (which call `usePreviewTrigger`) find their context.
    // BacklinksInDocumentProvider + EditorTabModeProvider keep the popup's
    // EditorPane in sync with the global backlinks setting and the popup's
    // single synthetic tab (id = 1).
    <HoverPreviewProvider>
    <BacklinksInDocumentProvider>
    <EditorTabModeProvider>
    <div className="h-screen w-screen flex flex-col bg-obs-bg text-obs-textNormal font-sans">
      <EditorPane
        activeTabId={1}
        activeItemId={itemId}
        onNewTab={() => {
          // Popups have no tab bar — spawn another popup so the user can
          // take a side note. Matches the main app's "+ → new tab" feel
          // without needing a full app shell.
          if (typeof window === "undefined") return;
          window.open(
            `${window.location.origin}/popup`,
            "_blank",
            "popup=yes,width=1100,height=800",
          );
        }}
        onCloseActiveTab={() => {
          if (typeof window !== "undefined") window.close();
        }}
      />
    </div>
    </EditorTabModeProvider>
    </BacklinksInDocumentProvider>
    </HoverPreviewProvider>
  );
}
