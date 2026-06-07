"use client";

// TipTap extension that dims the `$` delimiter characters of inline math
// `$…$` patterns in the document. Lives alongside the rendered math
// `MathNode` — the literal `$src$` text exists briefly while the user is
// typing (before the input rule fires) and persistently after Backspace
// decomposes a rendered atom back into editable source. In both states
// the user benefits from seeing the `$` markers as syntax, not content.
//
// Pure decoration: the document text stays exactly `$x^2$` so markdown
// serialization + source mode round-trip unchanged.
//
// Why two delimiter chars instead of one? Inline math is `$…$` (single
// `$` on each side); `$$…$$` (block math) is handled by the markdown
// block parser elsewhere and never appears as inline text here.

import { Extension } from "@tiptap/react";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

// Match `$x$` where the body is one-or-more non-`$`, non-newline chars.
// Same shape the markdown-it inline rule + input rule use, so the
// decoration covers exactly the spans that will become atoms.
const INLINE_MATH_RE = /\$([^$\n]+)\$/g;

function buildDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    const text = node.text;
    INLINE_MATH_RE.lastIndex = 0;
    for (
      let m = INLINE_MATH_RE.exec(text);
      m !== null;
      m = INLINE_MATH_RE.exec(text)
    ) {
      const start = pos + m.index;
      const innerStart = start + 1;
      const innerEnd = innerStart + m[1].length;
      const end = innerEnd + 1;
      // Opening `$`
      decorations.push(
        Decoration.inline(start, innerStart, { class: "obs-math-marker" }),
      );
      // Closing `$`
      decorations.push(
        Decoration.inline(innerEnd, end, { class: "obs-math-marker" }),
      );
    }
  });
  return DecorationSet.create(doc, decorations);
}

const pluginKey = new PluginKey<DecorationSet>("obsidianMathMarkers");

export const MathMarkers = Extension.create({
  name: "obsidianMathMarkers",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: pluginKey,
        state: {
          init: (_config, { doc }) => buildDecorations(doc),
          apply: (tr, oldSet) =>
            tr.docChanged ? buildDecorations(tr.doc) : oldSet,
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
