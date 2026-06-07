"use client";

// TipTap extension that paints Obsidian-style `%%comment%%` patterns inside
// the document with faded markers + dimmed italic content. Pure decoration:
// the document text stays exactly `%%foo%%` so source mode + markdown
// serialization round-trip unchanged.
//
// Why decorations instead of a custom Mark?
//   - `%%` isn't a markdown-it / tiptap-markdown rule out of the box, and
//     adding one would risk breaking the round-trip (we'd have to write a
//     serializer that re-emits `%%…%%` exactly).
//   - Reading-mode strips comments via `stripObsidianComments`; live-preview
//     keeps them visible — this decoration is the visual differentiator that
//     makes the markers read as syntax, not content.
//
// Pattern handled: inline `%%…%%` on a single text node. Multi-line
// comments (`%%\nfoo\nbar\n%%`) span paragraph boundaries and would need
// a more elaborate cross-node scanner; out of scope for now (reading-mode
// still hides them entirely so they're not a footgun there).

import { Extension } from "@tiptap/react";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

// Non-greedy match between two `%%` delimiters. `(?:[^%]|%[^%])` allows a
// lone `%` inside the comment but not the closing `%%` itself, so
// `%%a%b%%` is matched as `[%%][a%b][%%]` rather than being broken in two.
const COMMENT_RE = /%%((?:[^%]|%[^%])*?)%%/g;

function buildDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    const text = node.text;
    COMMENT_RE.lastIndex = 0;
    for (let m = COMMENT_RE.exec(text); m !== null; m = COMMENT_RE.exec(text)) {
      const start = pos + m.index;
      const innerStart = start + 2;
      const innerEnd = innerStart + m[1].length;
      const end = innerEnd + 2;
      // Opening `%%`
      decorations.push(
        Decoration.inline(start, innerStart, { class: "obs-comment-marker" }),
      );
      // Inner comment text — italicized + dimmed so it visually reads as
      // "secondary / not part of the main flow", while still readable so
      // the user can edit it.
      if (innerEnd > innerStart) {
        decorations.push(
          Decoration.inline(innerStart, innerEnd, {
            class: "obs-comment-content",
          }),
        );
      }
      // Closing `%%`
      decorations.push(
        Decoration.inline(innerEnd, end, { class: "obs-comment-marker" }),
      );
    }
  });
  return DecorationSet.create(doc, decorations);
}

const pluginKey = new PluginKey<DecorationSet>("obsidianCommentDecoration");

export const CommentDecoration = Extension.create({
  name: "obsidianCommentDecoration",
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
