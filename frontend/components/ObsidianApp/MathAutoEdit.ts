"use client";

// Obsidian-style "magic" math editing for the Live Preview editor.
//
// Two complementary behaviours run from a single `appendTransaction`
// plugin so each tick is one atomic, undoable change:
//
//   1. DECOMPOSE: when the user lands on a rendered inline-math atom
//      (`obsidianMathInline`) via a NodeSelection (click, arrow-into,
//      etc.), the atom is replaced with editable `$src$` text and the
//      caret is dropped right before the closing `$` so typing
//      continues inside the formula.
//
//   2. RE-RENDER: any `$src$` text in the document that the caret is
//      NOT currently inside (or adjacent to) is parsed back into a
//      math atom. This is the magic that makes `$x^2 ` (typed `$`,
//      `x^2`, `$`, space) automatically render — no explicit commit
//      step needed.
//
// Skipped when:
//   • the selection is inside a fenced code block (`codeBlock`), or
//   • the candidate text carries the inline `code` mark.
// In both cases math syntax is meant to stay literal text.
//
// Block math (`$$…$$`) is handled by `MathBlockNode` (manual decompose
// via Backspace-on-NodeSelection) — not in scope here.

import { Extension } from "@tiptap/react";
import {
  Plugin,
  PluginKey,
  TextSelection,
  NodeSelection,
  type EditorState,
} from "@tiptap/pm/state";

// Inline-math pattern: `$content$` where content has no `$` and no
// newline. The block-delimiter (`$$`) and the escape (`\$`) cases are
// filtered post-match by inspecting adjacent characters.
const INLINE_MATH_RE = /\$([^$\n]+)\$/g;

function isInsideCodeBlock(state: EditorState, pos: number): boolean {
  const clamped = Math.min(Math.max(pos, 0), state.doc.content.size);
  const $pos = state.doc.resolve(clamped);
  for (let d = $pos.depth; d >= 0; d--) {
    if ($pos.node(d).type.name === "codeBlock") return true;
  }
  return false;
}

const pluginKey = new PluginKey("obsidianMathAutoEdit");

export const MathAutoEdit = Extension.create({
  name: "obsidianMathAutoEdit",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: pluginKey,
        appendTransaction(transactions, oldState, newState) {
          const selectionChanged = !oldState.selection.eq(newState.selection);
          const docChanged = !oldState.doc.eq(newState.doc);
          if (!selectionChanged && !docChanged) return null;

          const { doc, selection, schema } = newState;
          const inlineMath = schema.nodes.obsidianMathInline;
          if (!inlineMath) return null;

          if (isInsideCodeBlock(newState, selection.from)) return null;

          // ── Step 1: decompose when the atom is the active NodeSelection ──
          if (
            selection instanceof NodeSelection &&
            selection.node.type === inlineMath
          ) {
            const source = (selection.node.attrs.source as string) ?? "";
            const text = `$${source}$`;
            const tr = newState.tr;
            tr.replaceWith(selection.from, selection.to, schema.text(text));
            // Caret right BEFORE the closing `$` — the user can type
            // immediately to extend the formula source.
            const caret = selection.from + 1 + source.length;
            tr.setSelection(TextSelection.create(tr.doc, caret));
            return tr;
          }

          // ── Step 2: re-render `$src$` patterns the caret has left ──
          const cursor = selection.from;
          type Match = { start: number; end: number; source: string };
          const matches: Match[] = [];

          doc.descendants((node, pos, parent) => {
            if (!node.isText || !node.text) return;
            if (parent && parent.type.name === "codeBlock") return;
            if (node.marks.some((mk) => mk.type.name === "code")) return;
            const text = node.text;
            INLINE_MATH_RE.lastIndex = 0;
            let m: RegExpExecArray | null;
            while ((m = INLINE_MATH_RE.exec(text)) !== null) {
              // Reject `$$` block-delimiter neighbourhoods.
              if (m.index > 0 && text.charAt(m.index - 1) === "$") continue;
              const after = m.index + m[0].length;
              if (after < text.length && text.charAt(after) === "$") continue;
              // Reject escaped `\$` openers.
              if (m.index > 0 && text.charAt(m.index - 1) === "\\") continue;
              matches.push({
                start: pos + m.index,
                end: pos + after,
                source: m[1],
              });
            }
          });

          if (matches.length === 0) return null;

          const tr = newState.tr;
          let modified = false;
          // Process in reverse so earlier positions remain valid as
          // later splices land.
          for (let i = matches.length - 1; i >= 0; i--) {
            const ma = matches[i];
            // Caret still inside / at the boundary → the user is
            // actively editing this formula, leave it as text.
            if (cursor >= ma.start && cursor <= ma.end) continue;
            const atomNode = inlineMath.create({ source: ma.source });
            tr.replaceWith(ma.start, ma.end, atomNode);
            modified = true;
          }

          return modified ? tr : null;
        },
      }),
    ];
  },
});
