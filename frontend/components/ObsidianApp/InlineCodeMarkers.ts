"use client";

// TipTap extension that renders visible backtick characters on either side
// of inline `code` marks WHEN the cursor is inside the marked range. This
// mirrors real Obsidian's Live Preview behaviour: the markdown syntax
// (`` ` ``) stays visible when the user is editing inside the formatted
// region so they can see what the rendering will produce, and disappears
// when the cursor moves away so the rendered look is preserved.
//
// Implementation:
//   - ProseMirror widget Decorations at the start/end of each code-marked
//     text node. Widget decorations don't mutate the document, so source
//     mode + markdown serialization round-trip unchanged.
//   - Decorations are recomputed on every doc OR selection change so the
//     reveal/hide cadence tracks the cursor in real time.

import { Extension } from "@tiptap/react";
import {
  Plugin,
  PluginKey,
  type EditorState,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

function makeBacktick(): HTMLElement {
  const span = document.createElement("span");
  span.className = "obs-inline-code-tick";
  // The character itself — styled via CSS to match the surrounding code
  // text colour but slightly faded so it reads as a marker, not content.
  span.textContent = "`";
  // Hide from screen readers — the code mark already conveys the
  // semantics; the backtick is purely a visual hint for sighted editors.
  span.setAttribute("aria-hidden", "true");
  return span;
}

function buildDecorations(state: EditorState): DecorationSet {
  const decorations: Decoration[] = [];
  const codeMarkType = state.schema.marks.code;
  if (!codeMarkType) return DecorationSet.empty;
  const { selection, storedMarks, doc } = state;
  const cursor = selection.from;

  // ── Case 1: existing code-marked text ────────────────────────────────
  // Render backticks around EVERY code-marked text span regardless of
  // cursor position — the markers stay visible as a permanent visual
  // hint that the wrapped text is code. `cursorInCodeSpan` is still
  // tracked so case 2 (pending code mark with empty selection) doesn't
  // double-render ticks at the caret.
  let cursorInCodeSpan = false;
  doc.descendants((node, pos) => {
    if (!node.isText) return;
    if (!node.marks.some((m) => m.type === codeMarkType)) return;
    const from = pos;
    const to = pos + node.nodeSize;
    if (cursor >= from && cursor <= to) cursorInCodeSpan = true;
    decorations.push(
      // side: -1 places the widget visually BEFORE the code text, so the
      // cursor lands inside the code mark when navigating with arrow
      // keys past the opening backtick.
      Decoration.widget(from, makeBacktick, { side: -1 }),
      // side: 1 places the closing backtick AFTER the code text.
      Decoration.widget(to, makeBacktick, { side: 1 }),
    );
  });

  // ── Case 2: pending code mark (empty cursor, no marked text yet) ─────
  // After the user clicks the "Code" toolbar button with no selection,
  // TipTap toggles `code` into `storedMarks` — the mark that will be
  // applied to the NEXT typed character. There's no marked text yet, so
  // case 1 wouldn't show any backticks until the user starts typing.
  // Render both ticks at the cursor position so the user sees `|` with
  // backticks around the caret immediately. When they type, case 1 takes
  // over and the ticks move to the edges of the growing code span.
  const pendingCode = !!storedMarks?.some((m) => m.type === codeMarkType);
  if (selection.empty && pendingCode && !cursorInCodeSpan) {
    decorations.push(
      Decoration.widget(cursor, makeBacktick, {
        side: -1,
        key: "pending-open",
      }),
      Decoration.widget(cursor, makeBacktick, {
        side: 1,
        key: "pending-close",
      }),
    );
  }

  return DecorationSet.create(doc, decorations);
}

const pluginKey = new PluginKey<DecorationSet>("obsidianInlineCodeMarkers");

// Cheap shallow equality for `storedMarks` arrays — they're either null,
// empty, or hold 1–3 marks in practice. Used in `apply` to decide whether
// to rebuild decorations; doc/selection changes are already covered by
// the dedicated transaction flags.
function storedMarksDiffer(
  a: ReadonlyArray<unknown> | null,
  b: ReadonlyArray<unknown> | null,
): boolean {
  if (a === b) return false;
  if (!a || !b) return true;
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return true;
  }
  return false;
}

export const InlineCodeMarkers = Extension.create({
  name: "obsidianInlineCodeMarkers",

  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: pluginKey,
        state: {
          init: (_config, state) => buildDecorations(state),
          apply: (tr, oldSet, oldState, newState) => {
            // Rebuild on doc OR selection change OR storedMarks change —
            // the third case is what makes the "click Code with empty
            // cursor → ticks appear immediately" flow work.
            if (
              tr.docChanged ||
              tr.selectionSet ||
              storedMarksDiffer(oldState.storedMarks, newState.storedMarks)
            ) {
              return buildDecorations(newState);
            }
            return oldSet;
          },
        },
        props: {
          decorations(state) {
            return pluginKey.getState(state) ?? null;
          },
        },
      }),
    ];
  },
});
