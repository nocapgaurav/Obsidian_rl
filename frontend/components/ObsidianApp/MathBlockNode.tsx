"use client";

// Block-level TipTap node + markdown-it rule for Obsidian-style display
// math: `$$\nLATEX\n$$` on its own paragraph. Companion to the inline
// `$…$` MathNode — same round-trip pattern (markdown-it parses, NodeView
// renders KaTeX, serializer re-emits `$$…$$`).
//
// Schema:
//   - group: "block" (sits at paragraph level)
//   - atom: false → users can click the rendered block to edit source
//   - In practice we render it as an ATOM with a click-to-edit affordance,
//     same as the inline MathNode pattern. Decomposing the block back to
//     editable `$$src$$` text is handled by a NodeSelection + Backspace,
//     matching the inline math behaviour.

import katex from "katex";
import {
  Node,
  mergeAttributes,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type ReactNodeViewProps,
} from "@tiptap/react";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";

import { cn } from "@/lib/utils";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MarkdownItLike = any;

export interface MathBlockAttrs {
  source: string;
}

function mathBlockMarkdownItPlugin(md: MarkdownItLike): void {
  // Block rule: match a paragraph that opens with `$$` (alone or with
  // content on the same line) and closes with `$$` (likewise). Body
  // can span any number of lines between the markers.
  md.block.ruler.before(
    "paragraph",
    "obsidian_math_block",
    (
      state: {
        src: string;
        bMarks: number[];
        eMarks: number[];
        tShift: number[];
        line: number;
        push: (n: string, t: string, c: number) => {
          attrs: [string, string][];
          content: string;
          block: boolean;
          map: [number, number];
          markup: string;
        };
      },
      startLine: number,
      endLine: number,
      silent: boolean,
    ): boolean => {
      const firstLineStart = state.bMarks[startLine] + state.tShift[startLine];
      const firstLineEnd = state.eMarks[startLine];
      if (firstLineEnd - firstLineStart < 2) return false;
      if (
        state.src.charCodeAt(firstLineStart) !== 0x24 ||
        state.src.charCodeAt(firstLineStart + 1) !== 0x24
      )
        return false;

      // Look for the closing `$$`. It can be on the SAME line (single-line
      // `$$x^2$$`) or on a LATER line (multi-line block).
      let bodyStart: number;
      let bodyEnd: number;
      let lastLine: number;
      const sameLineRest = state.src
        .slice(firstLineStart + 2, firstLineEnd)
        .trimEnd();
      if (sameLineRest.endsWith("$$")) {
        bodyStart = firstLineStart + 2;
        bodyEnd =
          firstLineStart +
          2 +
          state.src.slice(firstLineStart + 2, firstLineEnd).lastIndexOf("$$");
        lastLine = startLine;
      } else {
        let nextLine = startLine + 1;
        let closeLine = -1;
        while (nextLine < endLine) {
          const ls = state.bMarks[nextLine] + state.tShift[nextLine];
          const le = state.eMarks[nextLine];
          const trimmed = state.src.slice(ls, le).trim();
          if (trimmed === "$$" || trimmed.startsWith("$$")) {
            // Accept either a bare `$$` line or one trailing other chars.
            if (trimmed === "$$") {
              closeLine = nextLine;
              break;
            }
            // `$$x^2$$` on the closing line is unusual; treat the trailing
            // `$$` as the close so we don't gobble extra content.
            if (trimmed.endsWith("$$")) {
              closeLine = nextLine;
              break;
            }
          }
          nextLine++;
        }
        if (closeLine < 0) return false;
        bodyStart = state.bMarks[startLine + 1] + state.tShift[startLine + 1];
        bodyEnd = state.bMarks[closeLine];
        lastLine = closeLine;
      }
      if (silent) return true;

      const rawBody = state.src.slice(bodyStart, bodyEnd);
      const source = rawBody.replace(/^\n+/, "").replace(/\n+$/, "");
      if (source.length === 0) return false;

      const token = state.push(
        "obsidian_math_block",
        "obsidian-math-block",
        0,
      );
      token.attrs = [["data-source", source]];
      token.content = source;
      token.block = true;
      token.markup = "$$";
      token.map = [startLine, lastLine + 1];
      state.line = lastLine + 1;
      return true;
    },
    { alt: [] },
  );

  md.renderer.rules.obsidian_math_block = (
    tokens: Array<{ attrGet: (k: string) => string | null }>,
    idx: number,
  ): string => {
    const src = tokens[idx].attrGet("data-source") ?? "";
    const safe = src.replace(/"/g, "&quot;").replace(/</g, "&lt;");
    return `<obsidian-math-block data-source="${safe}"></obsidian-math-block>`;
  };
}

export const MathBlockNode = Node.create({
  name: "obsidianMathBlock",
  group: "block",
  atom: true,
  selectable: true,
  defining: true,

  addAttributes() {
    return {
      source: {
        default: "",
        parseHTML: (el: HTMLElement) => el.getAttribute("data-source") || "",
        renderHTML: (attrs: MathBlockAttrs) => ({ "data-source": attrs.source }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "obsidian-math-block" }];
  },

  renderHTML({ HTMLAttributes }: { HTMLAttributes: Record<string, unknown> }) {
    return ["obsidian-math-block", mergeAttributes(HTMLAttributes)];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathBlockNodeView);
  },

  addStorage() {
    return {
      markdown: {
        serialize(
          state: {
            write: (s: string) => void;
            closeBlock: (n: { attrs: MathBlockAttrs }) => void;
          },
          node: { attrs: MathBlockAttrs },
        ) {
          const src = (node.attrs.source ?? "").replace(/\$\$/g, "\\$\\$");
          state.write(`$$\n${src}\n$$`);
          state.closeBlock(node);
        },
        parse: {
          setup(md: MarkdownItLike) {
            mathBlockMarkdownItPlugin(md);
          },
        },
      },
    };
  },

  // Backspace on the block atom (NodeSelection) decomposes it back into
  // an editable `$$\nsrc\n$$` paragraph so the user can fix the LaTeX
  // without losing the whole block.
  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const editor = this.editor;
        const { state, view } = editor;
        const { selection, schema } = state;
        if (!(selection instanceof NodeSelection)) return false;
        const node = selection.node;
        if (node.type.name !== this.name) return false;
        const source = (node.attrs.source as string) ?? "";
        const para = schema.nodes.paragraph;
        if (!para) return false;
        const text = `$$\n${source}\n$$`;
        const tr = state.tr.replaceWith(
          selection.from,
          selection.to,
          para.create(null, schema.text(text)),
        );
        const inside = selection.from + 1 + 3 + source.length;
        tr.setSelection(TextSelection.create(tr.doc, inside));
        view.dispatch(tr);
        return true;
      },
    };
  },
});

function MathBlockNodeView({ node, selected }: ReactNodeViewProps<HTMLElement>) {
  const source = (node.attrs.source as string) || "";
  let html = "";
  let errored = false;
  try {
    html = katex.renderToString(source, {
      throwOnError: false,
      displayMode: true,
      output: "html",
    });
  } catch {
    errored = true;
  }
  return (
    <NodeViewWrapper
      as="div"
      className={cn(
        "obs-math-block",
        selected ? "ring-1 ring-obs-accent/60 rounded" : "",
        errored ? "text-obs-red" : "",
      )}
      data-source={source}
      contentEditable={false}
      dangerouslySetInnerHTML={
        errored
          ? { __html: `<pre>$$\n${escapeHtml(source)}\n$$</pre>` }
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
