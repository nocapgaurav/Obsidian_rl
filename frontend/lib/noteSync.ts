/**
 * Cross-window note sync via BroadcastChannel.
 *
 * When the main app and a "Open in new window" popup both have the same
 * vault item open, edits in one need to land in the other. We can't share
 * React state across windows, but BroadcastChannel pushes small JSON
 * messages to every same-origin window of the same browser — perfect for
 * this.
 *
 * Each save / rename / delete event posts a message; every window has a
 * listener that updates its SWR cache (and, for the editor pane, its
 * draft when it has no unsaved edits).
 */

const CHANNEL_NAME = "obs:note-sync";

export type NoteSyncMessage =
  | { type: "save"; itemId: number; content: string; sourceId: string }
  | { type: "rename"; itemId: number; sourceId: string }
  | { type: "delete"; itemId: number; sourceId: string };

let channel: BroadcastChannel | null = null;
let sourceId = "";

function ensureChannel(): BroadcastChannel | null {
  if (typeof window === "undefined") return null;
  if (typeof BroadcastChannel === "undefined") return null;
  if (!channel) {
    channel = new BroadcastChannel(CHANNEL_NAME);
    // Per-window random id so a window doesn't react to its OWN broadcasts
    // (saves locally update the SWR cache directly; a "save" echo would
    // just be redundant work or, worse, clobber an in-flight typed change).
    sourceId =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `w_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }
  return channel;
}

export function getSourceId(): string {
  ensureChannel();
  return sourceId;
}

// `Omit<UnionType, K>` collapses the union's per-variant fields, so we need
// distribution to preserve the variants individually.
type DistributiveOmit<T, K extends keyof T | string> = T extends unknown
  ? Omit<T, K extends keyof T ? K : never>
  : never;

export function postNoteSync(
  msg: DistributiveOmit<NoteSyncMessage, "sourceId">,
): void {
  const ch = ensureChannel();
  if (!ch) return;
  ch.postMessage({ ...msg, sourceId } as NoteSyncMessage);
}

export function subscribeNoteSync(
  handler: (msg: NoteSyncMessage) => void,
): () => void {
  const ch = ensureChannel();
  if (!ch) return () => undefined;
  const wrapped = (e: MessageEvent<NoteSyncMessage>) => {
    if (!e.data || e.data.sourceId === sourceId) return;
    handler(e.data);
  };
  ch.addEventListener("message", wrapped);
  return () => ch.removeEventListener("message", wrapped);
}
