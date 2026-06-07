"use client";

import { useEffect } from "react";

type Args = {
  editingId: string | null;
  hasSelection: boolean;
  onDelete: () => void;
  onEscape: () => void;
  onSpaceChange: (held: boolean) => void;
};

// Window-level keyboard for the canvas surface:
//   - Space toggles "pan affordance" (cursor changes; mouse-drag pans)
//   - Delete/Backspace removes the current selection
//   - Escape clears selection + selectedEdge
//
// We bail out of handling whenever an input/textarea is focused so keys
// inside an editing card don't propagate to canvas-level shortcuts.
export function useCanvasKeyboard({
  editingId,
  hasSelection,
  onDelete,
  onEscape,
  onSpaceChange,
}: Args): void {
  useEffect(() => {
    const isFormTarget = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      return el?.tagName === "INPUT" || el?.tagName === "TEXTAREA";
    };
    const onDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !isFormTarget(e.target)) {
        onSpaceChange(true);
        // Suppress the default page scroll when Space is pressed on the
        // canvas surface itself (body or a generic div), but leave native
        // behavior alone inside form controls.
        if (
          document.activeElement === document.body ||
          (e.target as HTMLElement)?.tagName === "DIV"
        ) {
          e.preventDefault();
        }
        return;
      }
      if (editingId) return;
      if (isFormTarget(e.target)) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        if (!hasSelection) return;
        e.preventDefault();
        onDelete();
      } else if (e.key === "Escape") {
        onEscape();
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === "Space") onSpaceChange(false);
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, [editingId, hasSelection, onDelete, onEscape, onSpaceChange]);
}
