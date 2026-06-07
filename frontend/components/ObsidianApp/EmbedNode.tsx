"use client";

import {
  Node,
  mergeAttributes,
  nodeInputRule,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type ReactNodeViewProps,
} from "@tiptap/react";
import { Plugin, TextSelection } from "@tiptap/pm/state";
// markdown-it types are exported via `export =` which TypeScript can't
// dereference as a namespace from a value-side import; keep this file
// untyped against markdown-it and rely on the official runtime API.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MarkdownItLike = any;

import { findEmbeds } from "@/lib/embeds";

import { EmbedCardStandalone } from "./EmbedCard/EmbedCardStandalone";

// TipTap node for Obsidian `![[X|alias]]` embeds.
//
// Wire-up:
//   • markdown-it inline rule (registered via tiptap-markdown's parse.setup)
//     tokenizes `![[X]]` into `<obsidian-embed data-target="X">` during the
//     content-load path.
//   • parseHTML matches that tag and instantiates this node.
//   • renderHTML emits the same tag so TipTap's internal DOM serializer
//     round-trips it.
//   • markdown.serialize writes `![[X]]` back when the editor saves.
//   • NodeView renders <EmbedCardStandalone> — the same EmbedCard the
//     reading view uses, with internal items fetching so the node view
//     doesn't need to receive a vault tree as a prop.

export interface EmbedNodeAttrs {
  target: string;
  alias: string | null;
}

function embedMarkdownItPlugin(md: MarkdownItLike): void {
  md.inline.ruler.before(
    "link",
    "obsidian_embed",
    (state: { src: string; pos: number; push: (n: string, t: string, c: number) => { attrs: [string, string][]; content: string } }, silent: boolean): boolean => {
      const start = state.pos;
      // `![[`
      if (state.src.charCodeAt(start) !== 0x21) return false;
      if (state.src.charCodeAt(start + 1) !== 0x5b) return false;
      if (state.src.charCodeAt(start + 2) !== 0x5b) return false;
      const close = state.src.indexOf("]]", start + 3);
      if (close < 0) return false;
      const inner = state.src.slice(start + 3, close);
      // Bail on newlines (multi-line embeds aren't valid).
      if (/\r?\n/.test(inner)) return false;
      if (!silent) {
        const token = state.push("obsidian_embed", "obsidian-embed", 0);
        token.attrs = [["data-target", inner]];
        token.content = inner;
      }
      state.pos = close + 2;
      return true;
    },
  );

  md.renderer.rules.obsidian_embed = (
    tokens: Array<{ attrGet: (k: string) => string | null }>,
    idx: number,
  ): string => {
    const target = tokens[idx].attrGet("data-target") || "";
    // Escape the attribute value defensively.
    const safe = target.replace(/"/g, "&quot;").replace(/</g, "&lt;");
    return `<obsidian-embed data-target="${safe}"></obsidian-embed>`;
  };
}

export const EmbedNode = Node.create({
  name: "obsidianEmbed",
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      target: {
        default: "",
        parseHTML: (el: HTMLElement) => el.getAttribute("data-target") || "",
        renderHTML: (attrs: EmbedNodeAttrs) => ({ "data-target": attrs.target }),
      },
      alias: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute("data-alias") || null,
        renderHTML: (attrs: EmbedNodeAttrs) =>
          attrs.alias ? { "data-alias": attrs.alias } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: "obsidian-embed" }];
  },

  renderHTML({ HTMLAttributes }: { HTMLAttributes: Record<string, unknown> }) {
    return ["obsidian-embed", mergeAttributes(HTMLAttributes)];
  },

  addNodeView() {
    return ReactNodeViewRenderer(EmbedNodeView);
  },

  // Tiptap-markdown spec: tells the serializer how to write us back to
  // markdown, and registers our markdown-it plugin during parsing.
  addStorage() {
    return {
      markdown: {
        serialize(
          state: { write: (s: string) => void; closeBlock: (n: unknown) => void },
          node: { attrs: EmbedNodeAttrs },
        ) {
          const { target, alias } = node.attrs;
          if (!target) {
            state.closeBlock(node);
            return;
          }
          state.write(`![[${target}${alias ? `|${alias}` : ""}]]`);
          state.closeBlock(node);
        },
        parse: {
          setup(md: MarkdownItLike) {
            embedMarkdownItPlugin(md);
          },
        },
      },
    };
  },

  // Live input rule: typing `![[X]]` inline converts to the node on the
  // closing `]]`. Uses findEmbeds to share parsing with the reading path.
  addInputRules() {
    return [
      nodeInputRule({
        find: /!\[\[([^\]]+)\]\]$/,
        type: this.type,
        getAttributes: (match) => {
          const refs = findEmbeds(match[0]);
          if (refs.length === 0) return false;
          return { target: refs[0].rawTarget, alias: refs[0].alias };
        },
      }),
    ];
  },

  // Two-key flow for editing/deleting an embed:
  //
  // 1. Caret right after the atom → Backspace replaces the atom with a
  //    paragraph containing its literal source text (`![[X|alias]]`).
  //    Caret lands at the end of that text so the next Backspace eats `]`,
  //    the next eats `]`, etc. The table render goes away at this moment
  //    because the atom is gone — but the source is now real, editable
  //    document content. The user can type/delete chars freely.
  //
  // 2. Caret in a paragraph whose entire text is a valid embed (e.g. the
  //    user edited a target name, or just hit Backspace then Enter
  //    immediately) → Enter replaces the paragraph with a fresh embed
  //    atom and the live preview re-renders. This is the "commit" step
  //    — pressing Enter in a fully-formed `![[X]]` paragraph hides the
  //    source and locks in the rendered embed.
  //
  // Together this matches "modify the source first, then commit to see
  // the table again" — the inverse of the typing flow where the input
  // rule converts text → atom automatically on the closing `]]`.
  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { state, view } = this.editor;
        const { selection, doc, schema } = state;
        if (!selection.empty) return false;

        const $from = selection.$from;
        let probe = selection.from;
        if ($from.parentOffset === 0 && $from.depth > 0) {
          probe = $from.before($from.depth);
        }
        const nodeBefore = doc.resolve(probe).nodeBefore;
        if (!nodeBefore || nodeBefore.type.name !== this.name) return false;

        const atomStart = probe - nodeBefore.nodeSize;
        const target = (nodeBefore.attrs as EmbedNodeAttrs).target;
        const alias = (nodeBefore.attrs as EmbedNodeAttrs).alias;
        const sourceText = `![[${target}${alias ? `|${alias}` : ""}]]`;

        const tr = state.tr.replaceWith(
          atomStart,
          probe,
          schema.nodes.paragraph.create(null, schema.text(sourceText)),
        );
        const cursorPos = atomStart + 1 + sourceText.length;
        tr.setSelection(TextSelection.create(tr.doc, cursorPos));
        view.dispatch(tr);
        return true;
      },

      Enter: () => {
        const { state, view } = this.editor;
        const { selection, doc, schema } = state;
        if (!selection.empty) return false;

        // Only act when caret sits inside a paragraph whose entire
        // (trimmed) text is a single valid embed. Anything else — empty
        // paragraphs, paragraphs with mixed content, headings, list
        // items — falls through to the default Enter behavior.
        const $from = selection.$from;
        const para = $from.parent;
        if (para.type.name !== "paragraph") return false;
        const text = para.textContent.trim();
        if (!text) return false;
        const refs = findEmbeds(text);
        // findEmbeds returns matches anywhere in the string; require the
        // match to span the entire paragraph so we don't atomize text
        // like `intro ![[X]] suffix`.
        if (refs.length !== 1) return false;
        if (refs[0].start !== 0 || refs[0].end !== text.length) return false;

        const paraStart = $from.before($from.depth);
        const paraEnd = paraStart + para.nodeSize;
        const atom = this.type.create({
          target: refs[0].rawTarget,
          alias: refs[0].alias,
        });

        const tr = state.tr.replaceWith(paraStart, paraEnd, atom);
        // Drop the caret into a fresh empty paragraph just after the atom
        // so the user has somewhere to type next — atomic blocks have no
        // interior cursor position so we always need a trailing block.
        const afterAtom = paraStart + atom.nodeSize;
        tr.insert(afterAtom, schema.nodes.paragraph.create());
        tr.setSelection(TextSelection.create(tr.doc, afterAtom + 1));
        view.dispatch(tr);
        return true;
      },
    };
  },

  // Self-healing sanitizer. Watches every doc-changing transaction and
  // removes "bracket-fragment" paragraphs (text that's ONLY `!`, `[`, `]`
  // characters — typical residue from partial embed edits like `![[` or
  // `]]` left stranded near the atom). Walks past empty paragraphs so
  // fragments separated from the atom by blank lines (a common state
  // after tiptap-markdown round-trips an embed block) still get cleaned.
  //
  // Idempotent: once fragments are gone, the next pass finds nothing and
  // returns null, so PM doesn't loop. Catches both runtime accidents and
  // existing stuck state when a file is first loaded.
  addProseMirrorPlugins() {
    const nodeName = this.name;
    const BRACKET_FRAG = /^[!\[\]]+$/;
    return [
      new Plugin({
        appendTransaction(transactions, _oldState, newState) {
          if (!transactions.some((t) => t.docChanged)) return null;

          const ranges: { from: number; to: number }[] = [];

          // A paragraph counts as "residue" of a sibling embed atom when its
          // trimmed text is either:
          //   1. Just brackets/`!` (e.g. `![[`, `]]`, `[[`) — leftover from
          //      a partial edit.
          //   2. The FULL embed source text the adjacent atom serializes to
          //      (e.g. `![[Untitled 9.base]]`) — duplicate that survived
          //      because the source line wasn't tokenized into the atom on
          //      load and the atom got created some other way.
          //   3. Any `![[…]]` syntax for the SAME target as the atom — same
          //      reason, slightly varied (alias differences, whitespace).
          const isResidue = (text: string, atomSrc: string, atomTarget: string) => {
            if (BRACKET_FRAG.test(text)) return true;
            if (text === atomSrc) return true;
            // Match `![[<target>` ... `]]` ignoring whitespace and alias.
            const m = text.match(/^!\[\[([^\]|]+)(?:\|[^\]]+)?\]\]$/);
            return m !== null && m[1].trim() === atomTarget;
          };

          newState.doc.descendants((node, pos) => {
            if (node.type.name !== nodeName) return;

            const attrs = node.attrs as EmbedNodeAttrs;
            const target = attrs.target;
            const alias = attrs.alias;
            const atomSrc = `![[${target}${alias ? `|${alias}` : ""}]]`;

            // Walk BACKWARD from the atom past empty paragraphs, collect
            // residue paragraphs to delete.
            let cursor = pos;
            while (cursor > 0) {
              const prev = newState.doc.resolve(cursor).nodeBefore;
              if (!prev || prev.type.name !== "paragraph") break;
              const t = prev.textContent.trim();
              if (t === "") {
                cursor -= prev.nodeSize;
                continue;
              }
              if (isResidue(t, atomSrc, target)) {
                ranges.push({ from: cursor - prev.nodeSize, to: cursor });
                cursor -= prev.nodeSize;
                continue;
              }
              break;
            }

            // Walk FORWARD from after the atom, same logic.
            cursor = pos + node.nodeSize;
            const docSize = newState.doc.content.size;
            while (cursor < docSize) {
              const next = newState.doc.resolve(cursor).nodeAfter;
              if (!next || next.type.name !== "paragraph") break;
              const t = next.textContent.trim();
              if (t === "") {
                cursor += next.nodeSize;
                continue;
              }
              if (isResidue(t, atomSrc, target)) {
                ranges.push({ from: cursor, to: cursor + next.nodeSize });
                cursor += next.nodeSize;
                continue;
              }
              break;
            }
          });

          if (ranges.length === 0) return null;

          // Delete from highest position to lowest so earlier deletions
          // don't shift later positions out from under us.
          ranges.sort((a, b) => b.from - a.from);
          const tr = newState.tr;
          for (const r of ranges) {
            tr.delete(r.from, r.to);
          }
          return tr;
        },
      }),
    ];
  },
});

// React component rendered in place of the node. The wrapping element must
// match the node's atomicity (block, non-editable content).
function EmbedNodeView({ node }: ReactNodeViewProps<HTMLElement>) {
  const target = (node.attrs.target as string) || "";
  const alias = (node.attrs.alias as string | null) ?? null;
  const refs = findEmbeds(`![[${target}${alias ? `|${alias}` : ""}]]`);
  if (refs.length === 0) {
    return (
      <NodeViewWrapper as="div" className="text-[color:var(--obs-text-faint,#888)]">
        ![[{target}]]
      </NodeViewWrapper>
    );
  }
  return (
    <NodeViewWrapper as="div" data-embed-target={target} contentEditable={false}>
      <EmbedCardStandalone embed={refs[0]} />
    </NodeViewWrapper>
  );
}
