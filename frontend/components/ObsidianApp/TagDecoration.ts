"use client";

// TipTap extension that paints `#tag` patterns inside the document with the
// `.obs-inline-tag` CSS class — purely visual, no document mutation. Clicks
// dispatch `obs:tag-click` on `window` so the listener in ObsidianApp can
// route to the search panel.
//
// Why decorations instead of a custom Node?
//   - Tags have no delimiters (just a `#` prefix), so a node + input rule
//     would have to trigger on the next whitespace and steal that whitespace
//     from the user's input. Decorations leave the underlying text intact
//     and let normal markdown serialization handle round-trips.
//   - Source mode stays untouched: it reads the raw markdown which still has
//     `#tag` written verbatim.

import { Extension } from "@tiptap/react";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

// Same shape as the reading-mode regex (renderWithTags.tsx) and the backend
// extractor — kept here as a literal so this file has zero cross-imports.
const TAG_RE = /(?<![\w/])#([A-Za-z][\w\-/]*)/g;

function buildDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    const text = node.text;
    TAG_RE.lastIndex = 0;
    for (let m = TAG_RE.exec(text); m !== null; m = TAG_RE.exec(text)) {
      const from = pos + m.index;
      const to = from + m[0].length;
      decorations.push(
        Decoration.inline(from, to, {
          class: "obs-inline-tag",
          "data-obs-tag": m[1],
        }),
      );
    }
  });
  return DecorationSet.create(doc, decorations);
}

const pluginKey = new PluginKey<DecorationSet>("obsidianTagDecoration");

export const TagDecoration = Extension.create({
  name: "obsidianTagDecoration",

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
          // Tag click dispatcher — picked up by ObsidianApp's window listener.
          handleClick(_view, _pos, event) {
            const target = event.target as HTMLElement | null;
            const el = target?.closest("[data-obs-tag]") as HTMLElement | null;
            if (!el) return false;
            const tag = el.getAttribute("data-obs-tag");
            if (!tag) return false;
            window.dispatchEvent(
              new CustomEvent("obs:tag-click", { detail: { tag } }),
            );
            return true;
          },
        },
      }),
    ];
  },
});
