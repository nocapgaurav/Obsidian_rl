import { useSyncExternalStore } from "react";
import { noteDraftStore } from "@/lib/noteDraftStore";

// Subscribes to in-memory draft updates for the given vault item id.
// Returns the latest draft string, or `undefined` when no draft is being tracked
// (e.g. no editor mounted, or the item is not the active one).
export function useNoteDraft(itemId: number | null): string | undefined {
  return useSyncExternalStore(
    (listener) => noteDraftStore.subscribe(listener),
    () => (itemId == null ? undefined : noteDraftStore.get(itemId)),
    () => undefined,
  );
}
