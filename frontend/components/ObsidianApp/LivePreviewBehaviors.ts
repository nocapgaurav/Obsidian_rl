"use client";

import { Extension } from "@tiptap/react";
import { Plugin } from "@tiptap/pm/state";
import { TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

// `[[X]]` or `[[X|alias]]`, anchored to end of input. Negative lookbehind
// keeps `![[X]]` embeds out — they're handled by EmbedNode separately.
const WIKILINK_TAIL = /(?<!!)\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/;

/**
 * After a `]` skip-through, see if the text immediately before the new
 * caret matches `[[X]]` (with optional alias). If so, replace that text
 * range with an `obsidianWikilink` atom node — the same conversion the
 * TipTap input rule would do if the second `]` had been typed as a fresh
 * character insertion.
 *
 * Reads the parent block's text up to the caret so it tolerates the case
 * where ProseMirror has split adjacent text into multiple nodes (e.g. a
 * mark boundary mid-paragraph) — `$pos.nodeBefore` alone would miss the
 * leading `[[` in that case.
 */
function atomizeSealedWikilink(view: EditorView, caretPos: number): void {
  const wikilinkType = view.state.schema.nodes.obsidianWikilink;
  if (!wikilinkType) return;
  const $pos = view.state.doc.resolve(caretPos);
  if (!$pos.parent.isTextblock) return;
  const blockStart = $pos.start();
  const textBefore = $pos.parent.textBetween(0, $pos.parentOffset, "\n", "\n");
  const m = WIKILINK_TAIL.exec(textBefore);
  if (!m) return;
  const matchStart = blockStart + (textBefore.length - m[0].length);
  const matchEnd = caretPos;
  const node = wikilinkType.create({
    target: m[1].trim(),
    alias: m[2]?.trim() ?? null,
  });
  const tr = view.state.tr.replaceWith(matchStart, matchEnd, node);
  tr.setSelection(TextSelection.create(tr.doc, matchStart + node.nodeSize));
  view.dispatch(tr);
}

/**
 * Snapshot of the user's Editor → Behavior settings that this extension
 * reads on every keystroke. The host (LivePreviewEditor) passes a
 * `getOptions()` function so the values stay reactive — settings toggled
 * in the Settings modal take effect without re-mounting the editor.
 */
export interface LivePreviewBehaviorsSnapshot {
  /** Editor → Behavior → "Auto-pair brackets". `(` `[` `{` insert the
   *  matching close and place the cursor between them. With a non-empty
   *  selection, wraps the selection instead. */
  autoPairBrackets: boolean;
  /** Editor → Behavior → "Auto-pair Markdown syntax". When on AND a
   *  selection is non-empty, typing `*` `_` `~` `=` wraps the selection
   *  with that character (giving italic for `*`/`_`). Matches the
   *  Source-mode handler exactly for parity — see `MD_WRAP_CHARS` in
   *  `editorKeyHandlers.ts`. Caret-only (no selection) intentionally
   *  passes through so e.g. typing `*` at the start of a list item
   *  doesn't get hijacked. */
  autoPairMarkdown: boolean;
  /** Editor → Behavior → "Smart lists". When on, pressing Enter on an
   *  empty list item lifts the item out of the list (exits the list)
   *  instead of inserting another empty bullet. Non-empty Enter keeps
   *  TipTap's default `splitListItem` behavior (continue the list with
   *  the same marker). Matches `handleEnterSmartList` in Source mode. */
  smartLists: boolean;
  /** Editor → Behavior → "Indent using tabs". When on, Tab outside a
   *  list inserts a real `\t`. When off, inserts `indentVisualWidth`
   *  spaces. Inside a list TipTap's default (sink/lift list item) wins
   *  — this hook intentionally defers. */
  indentUsingTabs: boolean;
  /** Number of spaces inserted by Tab when `indentUsingTabs` is off.
   *  Mirrors the same field in Source-mode key handlers so both surfaces
   *  agree on indent width. */
  indentVisualWidth: number;
}

export interface LivePreviewBehaviorsOptions {
  /** Read the live snapshot fresh on every keystroke. Required. Returning
   *  a stable default object is fine (no rerender on the editor side). */
  getOptions: () => LivePreviewBehaviorsSnapshot;
}

const OPEN_TO_CLOSE: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
};
const CLOSE_CHARS = new Set([")", "]", "}"]);
// Single-char markdown emphasis markers — same set the Source-mode key
// handler wraps via `MD_WRAP_CHARS`. `=` wraps as `=text=` even though
// proper highlight syntax is `==text==`; mirrored as-is to stay consistent
// with Source. Improving both surfaces together is a separate task.
const MD_WRAP_CHARS = new Set(["*", "_", "~", "="]);

/**
 * Single TipTap extension that gates the Source-mode-only behavior
 * settings on the Live Preview side too. Today it only implements
 * `autoPairBrackets`; the auto-pair-markdown, smart-lists, and
 * indent-using-tabs flags will plug into the same shape (extend
 * `LivePreviewBehaviorsSnapshot` + add another branch below) so a single
 * keymap entry per flag stays the rule.
 *
 * Why a ProseMirror `handleTextInput` plugin (vs. TipTap
 * `addKeyboardShortcuts`):
 *   - Single-character keys like `(`, `[`, `{` are shifted on most
 *     layouts; ProseMirror's text-input hook fires AFTER the OS resolves
 *     the modifier, so the handler reliably sees the literal character.
 *   - We need both the `from` and `to` of the affected range to
 *     distinguish "wrap a selection" from "pair at the caret". That's
 *     exactly what `handleTextInput(view, from, to, text)` gives us.
 */
export const LivePreviewBehaviors = Extension.create<LivePreviewBehaviorsOptions>({
  name: "livePreviewBehaviors",

  // Higher than StarterKit's ListItem (default 100) so our Enter handler
  // gets a chance to lift empty list items before the default
  // `splitListItem` inserts another empty bullet.
  priority: 1000,

  addOptions() {
    return {
      // Default no-op so the extension stays safe if the host forgets to
      // pass `getOptions` — every flag reads as falsey.
      getOptions: () => ({
        autoPairBrackets: false,
        autoPairMarkdown: false,
        smartLists: false,
        indentUsingTabs: false,
        indentVisualWidth: 4,
      }),
    };
  },

  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { smartLists } = this.options.getOptions();
        if (!smartLists) return false; // pass through to default Enter

        const { editor } = this;
        const { $from, empty } = editor.state.selection;
        // Multi-char selection: defer to default Enter (which deletes the
        // selection and inserts a newline).
        if (!empty) return false;

        // Walk up the doc tree looking for the nearest enclosing list item.
        // We only act on `listItem` (StarterKit's bullet + ordered share
        // this node type). Tasks aren't bundled, so no special-casing.
        for (let depth = $from.depth; depth > 0; depth--) {
          const node = $from.node(depth);
          if (node.type.name !== "listItem") continue;
          if (node.childCount !== 1) return false;
          const text = node.textContent;
          // "Empty" covers two shapes that should both exit the list:
          //   1. The item has no text at all (truly bare).
          //   2. The item contains ONLY a task-marker (`[ ]`, `[x]`, with
          //      optional trailing space). The ListTaskMarkerDecoration
          //      hides those characters, so the user perceives the line
          //      as empty — pressing Enter should exit, not split into
          //      another marker-only line. Pulled-up via a single regex
          //      that captures the marker so we can strip it before lift.
          const taskOnlyMatch = text.match(/^(\[[ xX]\]\s*)$/);
          const isBareEmpty = text.trim() === "";
          if (!isBareEmpty && !taskOnlyMatch) return false;
          if (taskOnlyMatch) {
            // Delete the literal `[ ] ` characters from the paragraph
            // BEFORE lifting, otherwise the lifted plain paragraph
            // would show the now-unhidden marker as raw text.
            const paraStart = $from.start(depth) + 1;
            editor.view.dispatch(
              editor.state.tr.delete(
                paraStart,
                paraStart + taskOnlyMatch[1].length,
              ),
            );
          }
          return editor.commands.liftListItem("listItem");
        }
        return false;
      },
      Tab: () => {
        const opts = this.options.getOptions();
        const { editor } = this;
        const { $from } = editor.state.selection;

        // Inside a list, TipTap's default sinks the item one level —
        // exactly what users expect. We must defer so the existing
        // behavior keeps working. Returning false lets the next-priority
        // Tab handler (StarterKit's ListItem) take over.
        for (let depth = $from.depth; depth > 0; depth--) {
          if ($from.node(depth).type.name === "listItem") return false;
        }

        // Outside any list — honor the setting. Tab inserts a real `\t`
        // when "Indent using tabs" is on, or N spaces (N = indent visual
        // width, same width used by the indentation-guide pattern).
        const indent = opts.indentUsingTabs
          ? "\t"
          : " ".repeat(Math.max(1, opts.indentVisualWidth));
        return editor.commands.insertContent(indent);
      },
    };
  },

  addProseMirrorPlugins() {
    const getOptions = this.options.getOptions;
    return [
      new Plugin({
        props: {
          handleTextInput(view, from, to, text) {
            const snapshot = getOptions();

            // ── Markdown wrap on selection ──────────────────────────────
            // Only fires when a selection is present, exactly like the
            // Source-mode `MD_WRAP_CHARS` branch. Caret-only typing of
            // `*` / `_` / etc. passes through so list-item bullets and
            // emphasis-start typing aren't hijacked.
            if (
              snapshot.autoPairMarkdown &&
              from < to &&
              MD_WRAP_CHARS.has(text)
            ) {
              const inner = view.state.doc.textBetween(from, to, "\n");
              const tr = view.state.tr.insertText(
                text + inner + text,
                from,
                to,
              );
              tr.setSelection(
                TextSelection.create(
                  tr.doc,
                  from + 1,
                  from + 1 + inner.length,
                ),
              );
              view.dispatch(tr);
              return true;
            }

            // ── Skip-through close brackets ─────────────────────────────
            // When the caret already sits in front of a matching close
            // char (because the user just typed `(` and we paired it),
            // typing the same close should "step over" instead of
            // inserting a duplicate — same UX as VS Code / Obsidian.
            if (
              snapshot.autoPairBrackets &&
              from === to &&
              CLOSE_CHARS.has(text)
            ) {
              const next = view.state.doc.textBetween(
                from,
                Math.min(from + 1, view.state.doc.content.size),
              );
              if (next === text) {
                const tr = view.state.tr.setSelection(
                  TextSelection.create(view.state.doc, from + 1),
                );
                view.dispatch(tr);

                // After the caret crosses `]`, check whether a sealed
                // `[[X]]` pattern (with optional `|alias`) now ends at the
                // new caret. If yes, atomize it inline. Otherwise the
                // skip-through silently consumes the keystroke and the
                // input rule — which only fires on actual text insertion
                // — never converts the typed text into a wikilink chip.
                if (text === "]") {
                  atomizeSealedWikilink(view, from + 1);
                }
                return true;
              }
              return false;
            }

            // ── Auto-pair open brackets ─────────────────────────────────
            // Each `(` `[` `{` always pairs, including when the caret
            // already sits between an existing pair. This mirrors
            // Obsidian: `[` → `[]`, second `[` → `[[]]`, third → `[[[]]]`,
            // and so on. The wikilink suggestion popup still triggers on
            // `[[` because the trigger char appears in the doc before
            // the caret either way.
            if (snapshot.autoPairBrackets) {
              const close = OPEN_TO_CLOSE[text];
              if (close) {
                // Selection present → wrap. Preserves the selected text
                // so the user can immediately replace or extend it.
                if (from < to) {
                  const inner = view.state.doc.textBetween(from, to, "\n");
                  const tr = view.state.tr.insertText(
                    text + inner + close,
                    from,
                    to,
                  );
                  tr.setSelection(
                    TextSelection.create(
                      tr.doc,
                      from + 1,
                      from + 1 + inner.length,
                    ),
                  );
                  view.dispatch(tr);
                  return true;
                }

                const tr = view.state.tr.insertText(text + close, from, to);
                tr.setSelection(TextSelection.create(tr.doc, from + 1));
                view.dispatch(tr);
                return true;
              }
            }

            return false;
          },
        },
      }),
    ];
  },
});
