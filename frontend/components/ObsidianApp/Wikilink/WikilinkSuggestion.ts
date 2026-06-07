"use client";

// TipTap extension that wires `@tiptap/suggestion` for the `[[` trigger.
//
// The extension itself is thin — it just plugs the suggestion utility into
// the editor with the right config. The consumer (LivePreviewEditor) owns:
//   - the items source (filtered VaultItem[] by the live query)
//   - the popup lifecycle (open / update / exit)
//   - the keyboard handler that routes ArrowUp/Down/Enter/Esc to the popup
//   - the `command` that inserts an obsidianWikilink node when a row is picked
//
// We pass these in via `extension.configure({ suggestion: { ... } })` from
// the consumer side, matching the standard @tiptap/suggestion idiom.

import { Extension } from "@tiptap/react";
import Suggestion, {
  type SuggestionOptions,
  type SuggestionProps,
} from "@tiptap/suggestion";

import type { VaultItem } from "../types";

/** Payload the popup receives on each lifecycle event. */
export type WikilinkSuggestionState = SuggestionProps<VaultItem>;

export type WikilinkSuggestionOptions = Omit<
  SuggestionOptions<VaultItem>,
  "editor"
>;

export const WikilinkSuggestion = Extension.create<{
  suggestion: WikilinkSuggestionOptions;
}>({
  name: "wikilinkSuggestion",

  addOptions() {
    return {
      suggestion: {
        char: "[[",
        // Allow spaces in the query — note names like `My note` need this.
        allowSpaces: true,
        // Match anywhere in the line, not just at the start.
        startOfLine: false,
        // Default no-op; consumer overrides.
        items: () => [],
        render: () => ({}),
        command: () => undefined,
      },
    };
  },

  addProseMirrorPlugins() {
    return [
      Suggestion<VaultItem>({
        editor: this.editor,
        ...this.options.suggestion,
      }),
    ];
  },
});
