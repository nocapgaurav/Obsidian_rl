"use client";

// Inline TipTap node + markdown-it rule for Obsidian-style math.
//
// Syntax handled:
//   $...$           inline math
//   $$\n...\n$$    display (block) math — NOT this file's concern; block
//                  math is treated as a `mathBlock` via a separate path
//                  that lives in MathBlockNode (kept here as inline-only
//                  so the round-trip stays surgical).
//
// Render strategy mirrors WikilinkNode / EmbedNode: an atomic inline node
// with a React NodeView. The NodeView calls `katex.renderToString` on the
// LaTeX source and dangerously-sets the resulting HTML. Editing happens
// via the inline editor button (Format → Math) which inserts the node
// pre-populated; the source can also be edited by deleting + retyping.
//
// Round-trip:
//   - Markdown load:   markdown-it inline rule parses `$x^2$` → token
//   - Live preview:    NodeView renders KaTeX
//   - Markdown save:   `addStorage().markdown.serialize` writes `$x^2$`
//   - Source mode:     untouched (raw `$x^2$` text)

import katex from "katex";
import {
  Node,
  mergeAttributes,
  nodeInputRule,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type ReactNodeViewProps,
} from "@tiptap/react";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";

import { cn } from "@/lib/utils";

// markdown-it types are exported via `export =`; same approach as
// WikilinkNode — keep this file untyped against markdown-it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MarkdownItLike = any;

export interface MathAttrs {
  /** The raw LaTeX source between the `$…$` delimiters. */
  source: string;
}

function mathMarkdownItPlugin(md: MarkdownItLike): void {
  md.inline.ruler.after(
    "escape",
    "obsidian_math_inline",
    (
      state: {
        src: string;
        pos: number;
        push: (n: string, t: string, c: number) => {
          attrs: [string, string][];
          content: string;
        };
      },
      silent: boolean,
    ): boolean => {
      const start = state.pos;
      // `$` opener — single dollar only (block `$$` is handled separately
      // by markdown-it's block parser when this file is extended later).
      if (state.src.charCodeAt(start) !== 0x24 /* $ */) return false;
      // Reject `$$` here — that's block math; let it fall through.
      if (state.src.charCodeAt(start + 1) === 0x24) return false;
      // Look for the matching closing `$`. Skip escaped `\$`. Inline math
      // can't contain unescaped newlines (matches Obsidian + CommonMark
      // math extension behavior).
      let pos = start + 1;
      let close = -1;
      while (pos < state.src.length) {
        const ch = state.src.charCodeAt(pos);
        if (ch === 0x0a /* \n */) break;
        if (ch === 0x5c /* \ */) {
          pos += 2;
          continue;
        }
        if (ch === 0x24) {
          close = pos;
          break;
        }
        pos++;
      }
      if (close < 0) return false;
      const inner = state.src.slice(start + 1, close);
      // Empty `$$` — not math, let other rules handle.
      if (inner.length === 0) return false;
      if (!silent) {
        const token = state.push("obsidian_math_inline", "obsidian-math", 0);
        token.attrs = [["data-source", inner]];
        token.content = inner;
      }
      state.pos = close + 1;
      return true;
    },
  );

  md.renderer.rules.obsidian_math_inline = (
    tokens: Array<{ attrGet: (k: string) => string | null }>,
    idx: number,
  ): string => {
    const src = tokens[idx].attrGet("data-source") ?? "";
    const safe = src.replace(/"/g, "&quot;").replace(/</g, "&lt;");
    return `<obsidian-math data-source="${safe}"></obsidian-math>`;
  };
}

export const MathNode = Node.create({
  name: "obsidianMathInline",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      source: {
        default: "",
        parseHTML: (el: HTMLElement) => el.getAttribute("data-source") || "",
        renderHTML: (attrs: MathAttrs) => ({ "data-source": attrs.source }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "obsidian-math" }];
  },

  renderHTML({ HTMLAttributes }: { HTMLAttributes: Record<string, unknown> }) {
    return ["obsidian-math", mergeAttributes(HTMLAttributes)];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathNodeView);
  },

  addStorage() {
    return {
      markdown: {
        serialize(
          state: { write: (s: string) => void },
          node: { attrs: MathAttrs },
        ) {
          // Re-emit the original LaTeX delimited by `$…$`. Trim only
          // outer whitespace from the source so an empty math span
          // serializes as `$$` and round-trips cleanly.
          const src = (node.attrs.source ?? "").replace(/\$/g, "\\$");
          state.write(`$${src}$`);
        },
        parse: {
          setup(md: MarkdownItLike) {
            mathMarkdownItPlugin(md);
          },
        },
      },
    };
  },

  addInputRules() {
    // Typing `$...$` followed by a non-`$` char converts the literal
    // delimited text into a math atom. Matches the same wikilink/embed
    // input-rule pattern. Allow any non-`$`, non-newline content inside.
    return [
      nodeInputRule({
        find: /\$([^$\n]+)\$$/,
        type: this.type,
        getAttributes: (match) => ({ source: match[1] }),
      }),
    ];
  },

  // Enter inside a `$…$` typing flow: when the caret sits inside (or
  // immediately after the closing `$` of) a `$src$` span on the same
  // line, replace that text with a rendered math atom. This is the
  // "click Math → type expression → hit Enter to render" flow — the
  // input rule only fires when the user TYPES the closing `$`, but the
  // Math menu pre-inserts both dollars (caret parked between them) and
  // the user can also nav out of the span before pressing Enter, so we
  // need a separate trigger that handles caret positions anywhere from
  // just-after-opening through just-after-closing.
  addKeyboardShortcuts() {
    return {
      // Backspace decomposes a math atom back into editable `$source$`
      // text so the user can keep modifying the expression instead of
      // losing it whole. Two trigger surfaces:
      //
      //   1. NodeSelection on the atom (user arrow-left'd onto it).
      //   2. Caret sitting immediately AFTER the atom inside the same
      //      paragraph — covers the natural "I just typed `$2*2$`,
      //      pressed Enter to render it, then hit Backspace to fix the
      //      formula" flow. Guarded on `parentOffset > 0` so the
      //      Backspace-at-line-start join-paragraph behavior still fires
      //      (the join's nodeBefore lives in the PREVIOUS block and we
      //      don't want to silently absorb it).
      Backspace: () => {
        const editor = this.editor;
        const { state, view } = editor;
        const { selection, schema } = state;
        const nodeName = this.name;

        const decompose = (from: number, to: number, source: string) => {
          const text = `$${source}$`;
          const caretPos = from + 1 + source.length;
          const tr = state.tr.replaceWith(from, to, schema.text(text));
          tr.setSelection(TextSelection.create(tr.doc, caretPos));
          view.dispatch(tr);
        };

        // Case 1: explicit atom selection.
        if (selection instanceof NodeSelection) {
          const node = selection.node;
          if (node.type.name !== nodeName) return false;
          decompose(
            selection.from,
            selection.to,
            (node.attrs.source as string) ?? "",
          );
          return true;
        }

        // Case 2: collapsed caret immediately after the atom.
        if (selection instanceof TextSelection && selection.empty) {
          const $pos = state.doc.resolve(selection.from);
          if ($pos.parentOffset === 0) return false;
          const nodeBefore = $pos.nodeBefore;
          if (!nodeBefore || nodeBefore.type.name !== nodeName) return false;
          const from = selection.from - nodeBefore.nodeSize;
          const to = selection.from;
          decompose(from, to, (nodeBefore.attrs.source as string) ?? "");
          return true;
        }

        return false;
      },

      // Enter on a `$src$` typing flow: when the caret sits inside (or
      // immediately after the closing `$` of) a `$src$` span on the
      // same line, do TWO things in a single transaction:
      //   1. Replace the `$src$` text with a rendered math atom.
      //   2. Split the paragraph at the cursor so the caret drops
      //      into a fresh empty paragraph BELOW the math.
      // Done via direct tr API so cursor placement after the split is
      // explicit (the chain API's `splitBlock` sometimes leaves the
      // caret in the first half instead of the new second half).
      Enter: () => {
        const editor = this.editor;
        const { state, view } = editor;
        const { selection, schema } = state;
        if (!selection.empty) return false;
        const $pos = state.doc.resolve(selection.from);
        const parent = $pos.parent;
        if (!parent.isTextblock) return false;
        const text = parent.textContent;
        const blockStart = selection.from - $pos.parentOffset;
        const caret = $pos.parentOffset;

        // Collect every UNESCAPED `$` position in the block. We treat
        // them as alternating open/close pairs (markdown's convention
        // for inline math), then look for the pair the caret falls
        // inside (or immediately after the closing `$` of).
        const dollars: number[] = [];
        for (let i = 0; i < text.length; i++) {
          if (text.charAt(i) !== "$") continue;
          if (i > 0 && text.charAt(i - 1) === "\\") continue;
          dollars.push(i);
        }
        for (let p = 0; p + 1 < dollars.length; p += 2) {
          const openIdx = dollars[p];
          const closeIdx = dollars[p + 1];
          if (caret < openIdx + 1 || caret > closeIdx + 1) continue;
          const inner = text.slice(openIdx + 1, closeIdx);
          if (inner.length === 0) return false;
          if (inner.includes("\n")) return false;
          const from = blockStart + openIdx;
          const to = blockStart + closeIdx + 1;
          const nodeType = schema.nodes[this.name];
          if (!nodeType) return false;

          // 1. Replace `$src$` text with the atom.
          const atomNode = nodeType.create({ source: inner });
          const tr = state.tr.replaceWith(from, to, atomNode);
          const afterAtom = from + atomNode.nodeSize;
          // 2. Split the parent textblock at the position right after the
          //    atom. ProseMirror's split inserts a closing + opening
          //    boundary at that position, so the new paragraph's first
          //    inside-content position is `afterAtom + 2`.
          tr.split(afterAtom);
          tr.setSelection(TextSelection.create(tr.doc, afterAtom + 2));
          tr.scrollIntoView();
          view.dispatch(tr);
          return true;
        }
        return false;
      },
    };
  },
});

function MathNodeView({ node, selected }: ReactNodeViewProps<HTMLElement>) {
  const source = (node.attrs.source as string) || "";
  let html = "";
  let errored = false;
  try {
    // `throwOnError: false` makes invalid LaTeX render as a red error
    // string in place rather than crashing the editor. The user sees
    // immediately that something's wrong without losing the rest of
    // their document.
    html = katex.renderToString(source, {
      throwOnError: false,
      displayMode: false,
      output: "html",
    });
  } catch {
    errored = true;
  }
  return (
    <NodeViewWrapper
      as="span"
      className={cn(
        "obs-math-inline",
        selected ? "ring-1 ring-obs-accent/60 rounded" : "",
        errored ? "text-obs-red" : "",
      )}
      data-source={source}
      // KaTeX produces well-formed HTML from a controlled string set.
      // dangerouslySetInnerHTML is the correct pattern here because the
      // node value is HTML, not React children.
      dangerouslySetInnerHTML={
        errored
          ? { __html: `<span>$${escapeHtml(source)}$</span>` }
          : { __html: html }
      }
    />
  );
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
