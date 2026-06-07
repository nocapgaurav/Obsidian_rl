"use client";

import { useEffect } from "react";

import { INPUT_RESPECTING_COMMANDS, bindingMatches } from "@/lib/hotkeys";

import { useHotkeyBindings } from "./useHotkeyBindings";

export const HOTKEY_EVENT = "obs:command";

/** Marker attribute used to identify the main note-editor textarea — see EditorPane. */
export const EDITOR_TEXTAREA_ATTR = "data-obs-editor";

export interface HotkeyEventDetail {
  commandId: string;
}

function isFormControl(el: EventTarget | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") return true;
  if (el.isContentEditable) return true;
  return false;
}

function isMainEditor(el: EventTarget | null): boolean {
  return el instanceof HTMLElement && el.hasAttribute(EDITOR_TEXTAREA_ATTR);
}

/** Commands whose native behavior is always preferred — even inside the main
 *  editor. Undo/redo lives here because (a) the Source-mode textarea has its
 *  own native undo stack which is the canonical source of truth and (b)
 *  TipTap's ProseMirror keymap intercepts Live-Preview Ctrl+Z before it
 *  reaches our window-level listener, so it doesn't need our help either. */
const NATIVE_ALWAYS_WINS_COMMANDS: ReadonlySet<string> = new Set([
  "editor:undo",
  "editor:redo",
]);

/**
 * Mount once at app root (inside <HotkeyBindingsProvider>). Reads the live
 * `bindings` map and fires the matching command's id whenever a tracked
 * combo is pressed.
 *
 * Skips when `capturing !== null` so the Settings page's "press a key"
 * flow can capture without the global handler also firing the (about-to-be-
 * overwritten) shortcut.
 *
 * Skips when `disabled` is true — the caller passes this to suppress every
 * global shortcut while a modal palette is open (matches Obsidian's behavior
 * where shortcuts only re-arm once the palette closes).
 *
 * Each fire:
 *   1. `e.preventDefault()` so browser defaults (Ctrl+T, Ctrl+W, …) don't run
 *   2. `onCommand(id)` if provided — for app-shell concerns like the modal
 *   3. dispatches `obs:command` window event — for any teammate code listening
 */
export function useGlobalHotkeys(
  onCommand?: (commandId: string) => void,
  disabled = false,
): void {
  const { bindings, capturing } = useHotkeyBindings();

  useEffect(() => {
    if (capturing !== null) return; // rebinding in progress — let it have the keystroke
    if (disabled) return;
    const handler = (e: KeyboardEvent) => {
      for (const [id, list] of bindings.entries()) {
        for (const b of list) {
          if (!bindingMatches(b, e)) continue;
          // Undo/redo: always defer to native, even in the main editor. The
          // Source-mode textarea has its own undo stack and TipTap's keymap
          // beats us to it in Live Preview, so our `preventDefault` would
          // just block what's already working.
          if (NATIVE_ALWAYS_WINS_COMMANDS.has(id) && isFormControl(e.target)) {
            return;
          }
          // Other shortcuts that overlap native form-control behavior (e.g.
          // Ctrl+B = bold). When focus is inside the MAIN editor we still
          // want to fire our command — that's how Markdown bold/italic etc.
          // work. Outside the main editor (Find bar, Settings inputs, …)
          // let the browser's native behavior win.
          if (
            INPUT_RESPECTING_COMMANDS.has(id) &&
            isFormControl(e.target) &&
            !isMainEditor(e.target)
          ) {
            return;
          }
          e.preventDefault();
          onCommand?.(id);
          window.dispatchEvent(
            new CustomEvent<HotkeyEventDetail>(HOTKEY_EVENT, {
              detail: { commandId: id },
            }),
          );
          return;
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [bindings, capturing, disabled, onCommand]);
}
