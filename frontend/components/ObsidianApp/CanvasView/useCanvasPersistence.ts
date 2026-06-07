"use client";

import { useEffect, useRef, useState } from "react";
import { useSWRConfig } from "swr";
import { mutationFetcher } from "@/lib/fetcher";
import { postNoteSync, subscribeNoteSync } from "@/lib/noteSync";
import { serializeCanvas, type CanvasDoc } from "./types";

type ItemDetail = {
  id: number;
  path: string;
  name: string;
  kind: string;
  content: string | null;
};

type Args = {
  itemId: number;
  doc: CanvasDoc;
  loadedItemIdRef: React.MutableRefObject<number | null>;
  lastSavedRef: React.MutableRefObject<string>;
};

// Autosave + cross-window sync side-effects. Lifted out of CanvasView to
// keep the component focused on render. `saving` is exposed for the
// status pill in the bottom-left of the canvas.
export function useCanvasPersistence({
  itemId,
  doc,
  loadedItemIdRef,
  lastSavedRef,
}: Args): { saving: boolean } {
  const { mutate } = useSWRConfig();
  const [saving, setSaving] = useState(false);
  const saveTimerRef = useRef<number | null>(null);

  // Cross-window save broadcasts.
  useEffect(() => {
    return subscribeNoteSync((msg) => {
      if (msg.type !== "save") return;
      if (msg.itemId !== itemId) return;
      void mutate(
        `/api/vault/items/${itemId}`,
        (prev: ItemDetail | undefined) =>
          prev ? { ...prev, content: msg.content } : prev,
        { revalidate: false },
      );
    });
  }, [itemId, mutate]);

  // Single save routine shared by the debounced timer AND the unmount /
  // tab-switch flush. Reads `serializedRef` so the flush always sees the
  // latest doc, even when the React effect cleanup runs synchronously
  // and there's no time for the timer's closure to capture a fresh value.
  const serializedRef = useRef<string>("");
  const itemIdRef = useRef<number>(itemId);
  itemIdRef.current = itemId;
  // `mutateRef` lets `runSave` push the freshly-saved content into the
  // SWR cache for `/api/vault/items/{id}` without going through React's
  // closure — needed because `runSave` itself lives in a ref (stable
  // across renders) but the SWRConfig's `mutate` is captured once at
  // mount. The ref pattern keeps `runSave` agnostic to remounts.
  const mutateRef = useRef(mutate);
  mutateRef.current = mutate;
  const runSave = useRef(async () => {
    const id = itemIdRef.current;
    if (loadedItemIdRef.current !== id) return;
    const serialized = serializedRef.current;
    if (serialized === lastSavedRef.current) return;
    setSaving(true);
    // OPTIMISTIC cache write BEFORE the PATCH leaves the browser. If
    // the canvas unmounts mid-flight (user clicked a wikilink inside
    // an embed → tab switched → CanvasView unmount cleanup fired this
    // flush) and remounts before the network round-trip completes,
    // the next read from `/api/vault/items/{id}` already returns the
    // post-edit content, so the canvas's `loadedItemIdRef`-reset
    // branch adopts the user's latest drag / new card instead of the
    // stale pre-edit blob the server is still holding. Without this
    // pre-write, the card silently disappeared on navigate-back.
    void mutateRef.current(
      `/api/vault/items/${id}`,
      (prev: ItemDetail | undefined) =>
        prev ? { ...prev, content: serialized } : prev,
      { revalidate: false },
    );
    // Also update the local "last saved" snapshot eagerly so a
    // concurrent unmount-time effect doesn't trip on "local !==
    // lastSaved" and stash a duplicate flush.
    lastSavedRef.current = serialized;
    try {
      await mutationFetcher<ItemDetail>(
        `/api/vault/items/${id}`,
        { arg: { content: serialized } },
        "PATCH",
      );
      postNoteSync({ type: "save", itemId: id, content: serialized });
    } catch (err) {
      // Surface the failure so silent saves stop hiding lost edits.
      console.error("Canvas autosave failed:", err);
    } finally {
      setSaving(false);
    }
  });

  // Debounced auto-save (500ms — matches EditorPane). Cleanup now FLUSHES
  // the pending save instead of canceling it, so unmount (tab switch,
  // vault swap, page close) doesn't drop the user's last drag — that was
  // why drag-and-drop layouts didn't show up in `git status` / pushes
  // when the user navigated away within the debounce window.
  useEffect(() => {
    if (loadedItemIdRef.current !== itemId) return;
    const serialized = serializeCanvas(doc);
    serializedRef.current = serialized;
    if (serialized === lastSavedRef.current) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void runSave.current();
    }, 500);
    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        // Fire-and-forget the pending PATCH on the way out. If the
        // component is unmounting because the tab/vault is closing, the
        // request still completes against the backend.
        void runSave.current();
      }
    };
    // loadedItemIdRef + lastSavedRef are stable refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, itemId]);

  // Also flush on `beforeunload` — covers full window/tab close. Uses
  // `fetch({ keepalive: true })` so the browser doesn't abort the
  // request when the page navigates away (the in-app unmount flush
  // above doesn't need keepalive because the document stays open).
  useEffect(() => {
    const handler = () => {
      const id = itemIdRef.current;
      if (loadedItemIdRef.current !== id) return;
      const serialized = serializedRef.current;
      if (serialized === lastSavedRef.current) return;
      try {
        fetch(`/api/vault/items/${id}`, {
          method: "PATCH",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          credentials: "same-origin",
          keepalive: true,
          body: JSON.stringify({ content: serialized }),
        }).catch(() => {
          /* fire-and-forget */
        });
      } catch {
        /* keepalive payload too large or other dispatch error */
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { saving };
}
