"use client";

import { useCallback, useEffect, useRef } from "react";
import { serializeCanvas, type CanvasDoc } from "./types";

const MAX_HISTORY = 200;
// Coalesce rapid edits into a single history step. A continuous drag emits
// dozens of state updates per second; without coalescing, undoing once would
// only step back one frame instead of one operation.
const COALESCE_MS = 350;

type Snapshot = string; // serialized canvas JSON

export type CanvasHistoryAPI = {
  push: (doc: CanvasDoc) => void;
  /** Commit any in-flight coalescing window immediately. Call before
   *  beginning a brand-new operation (e.g. mouseup after drag) so the next
   *  edit starts a fresh history step. */
  flush: () => void;
  undo: () => CanvasDoc | null;
  redo: () => CanvasDoc | null;
  /** Refs-backed flags — the parent reads these at render time. They mutate
   *  in place; the parent's existing re-render (driven by setDoc) is what
   *  brings the new values to the DOM. We intentionally do NOT trigger a
   *  state update from inside the hook, because nested state updates during
   *  React reconciliation surface as the "flushSync called from inside a
   *  lifecycle method" error in React 19. */
  canUndo: boolean;
  canRedo: boolean;
  /** Forget every step, anchored to `doc`. Use when loading a different
   *  file so its first edit doesn't appear as a delta against the prior
   *  file's state. */
  reset: (doc: CanvasDoc) => void;
};

export function useCanvasHistory(
  initialDoc: CanvasDoc,
  // Called when undo/redo fires from the window-level keyboard handler. The
  // toolbar buttons handle their own apply step (they consume the return
  // value of `history.undo()`/`history.redo()`), but keyboard shortcuts have
  // no caller to plumb that through, so the hook needs the callback.
  onApply?: (doc: CanvasDoc) => void,
  // True while any text node is in edit mode. When set, Cmd+Z is reserved
  // for the textarea's native undo so canvas-level undo doesn't race the
  // browser's text-revert (which was leaking serialized canvas snapshots
  // into the focused card while the user held the shortcut).
  isEditing?: boolean,
): CanvasHistoryAPI {
  const past = useRef<Snapshot[]>([]);
  const future = useRef<Snapshot[]>([]);
  const currentRef = useRef<Snapshot>(serializeCanvas(initialDoc));
  const lastPushAtRef = useRef<number>(0);

  const push = useCallback((doc: CanvasDoc) => {
    const next = serializeCanvas(doc);
    if (next === currentRef.current) return;
    const now = Date.now();
    // Coalesce: if the previous push happened recently, replace the most
    // recent past snapshot rather than appending a new one. Net effect:
    // one Undo unwinds the whole burst of edits.
    const recent = now - lastPushAtRef.current < COALESCE_MS;
    lastPushAtRef.current = now;
    if (!recent) {
      past.current.push(currentRef.current);
      if (past.current.length > MAX_HISTORY) past.current.shift();
    }
    currentRef.current = next;
    // Any new edit invalidates the redo stack.
    if (future.current.length > 0) future.current = [];
  }, []);

  const flush = useCallback(() => {
    lastPushAtRef.current = 0;
  }, []);

  const undo = useCallback((): CanvasDoc | null => {
    const prev = past.current.pop();
    if (prev === undefined) return null;
    future.current.push(currentRef.current);
    currentRef.current = prev;
    lastPushAtRef.current = 0;
    try {
      return JSON.parse(prev) as CanvasDoc;
    } catch {
      return null;
    }
  }, []);

  const redo = useCallback((): CanvasDoc | null => {
    const next = future.current.pop();
    if (next === undefined) return null;
    past.current.push(currentRef.current);
    currentRef.current = next;
    lastPushAtRef.current = 0;
    try {
      return JSON.parse(next) as CanvasDoc;
    } catch {
      return null;
    }
  }, []);

  const reset = useCallback((doc: CanvasDoc) => {
    past.current = [];
    future.current = [];
    currentRef.current = serializeCanvas(doc);
    lastPushAtRef.current = 0;
  }, []);

  // Window-level Cmd/Ctrl+Z / Shift+Cmd+Z. We attach a single handler;
  // calling undo/redo here drives a setDoc in the parent, which is what
  // brings the new state to the DOM.
  const undoRef = useRef(undo);
  const redoRef = useRef(redo);
  const onApplyRef = useRef(onApply);
  undoRef.current = undo;
  redoRef.current = redo;
  onApplyRef.current = onApply;
  // Tear the listener DOWN entirely while editing, not just guard inside.
  // A re-attached effect on the `isEditing` dep means the canvas-level
  // Cmd+Z handler literally does not exist while a text card is open —
  // no possible race with the browser's textarea undo, no JSON-snapshot
  // leak path.
  useEffect(() => {
    if (isEditing) return;
    const isTextEntryFocused = (e: KeyboardEvent): boolean => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return true;
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.isContentEditable)
      ) {
        return true;
      }
      return false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (isTextEntryFocused(e)) return;
      const meta = e.metaKey || e.ctrlKey;
      if (!meta) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        const next = undoRef.current();
        if (next) onApplyRef.current?.(next);
      } else if ((key === "z" && e.shiftKey) || key === "y") {
        e.preventDefault();
        const next = redoRef.current();
        if (next) onApplyRef.current?.(next);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isEditing]);

  return {
    push,
    flush,
    undo,
    redo,
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
    reset,
  };
}
