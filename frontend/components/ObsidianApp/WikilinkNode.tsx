"use client";

import type { DragEvent as ReactDragEvent } from "react";
import {
  Node,
  mergeAttributes,
  nodeInputRule,
  nodePasteRule,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type ReactNodeViewProps,
} from "@tiptap/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { Node as PMNode } from "@tiptap/pm/model";

import { useResolveWikilink } from "@/hooks/useResolveWikilink";
import { cn } from "@/lib/utils";
import { looksLikeExternalTarget } from "@/lib/externalLinks";

import { usePreviewTrigger } from "./HoverPreview";
import { dispatchWikilinkClick } from "./Wikilink/wikilinkClick";

// markdown-it types are exported via `export =` which TypeScript can't
// dereference as a namespace; keep this file untyped against markdown-it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MarkdownItLike = any;

// Inline TipTap node for Obsidian `[[X|alias]]` wikilinks.
//
// Same wiring shape as EmbedNode (markdown-it inline rule for load, input
// rule for typing, NodeView for render, serializer for save) but inline
// rather than block.

export interface WikilinkAttrs {
  target: string;
  alias: string | null;
}

function wikilinkMarkdownItPlugin(md: MarkdownItLike): void {
  md.inline.ruler.before(
    "link",
    "obsidian_wikilink",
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
      // `[[` — but NOT `![[` (that's the embed rule, runs first).
      if (state.src.charCodeAt(start) !== 0x5b) return false;
      if (state.src.charCodeAt(start + 1) !== 0x5b) return false;
      const close = state.src.indexOf("]]", start + 2);
      if (close < 0) return false;
      const inner = state.src.slice(start + 2, close);
      if (/\r?\n/.test(inner)) return false;
      // Don't match empty `[[]]`.
      if (inner.length === 0) return false;
      if (!silent) {
        const pipe = inner.indexOf("|");
        const target = pipe >= 0 ? inner.slice(0, pipe).trim() : inner.trim();
        const alias = pipe >= 0 ? inner.slice(pipe + 1).trim() : "";
        const token = state.push("obsidian_wikilink", "obsidian-wikilink", 0);
        token.attrs = [
          ["data-target", target],
          ["data-alias", alias],
        ];
        token.content = target;
      }
      state.pos = close + 2;
      return true;
    },
  );

  md.renderer.rules.obsidian_wikilink = (
    tokens: Array<{ attrGet: (k: string) => string | null }>,
    idx: number,
  ): string => {
    const target = tokens[idx].attrGet("data-target") || "";
    const alias = tokens[idx].attrGet("data-alias") || "";
    const safe = (s: string) =>
      s.replace(/"/g, "&quot;").replace(/</g, "&lt;");
    return `<obsidian-wikilink data-target="${safe(target)}"${
      alias ? ` data-alias="${safe(alias)}"` : ""
    }></obsidian-wikilink>`;
  };
}

export const WikilinkNode = Node.create({
  name: "obsidianWikilink",
  // Inline node so it sits within paragraphs / list items like regular text.
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  // Drag-to-move is implemented manually in `WikilinkNodeView` (dragstart
  // writes markdown to dataTransfer; drop pastes it; dragend deletes the
  // original on a move). We deliberately leave the node spec's `draggable`
  // at its default (`false`) so ProseMirror's parallel native drag pipeline
  // doesn't compete with our explicit handlers.

  addAttributes() {
    return {
      target: {
        default: "",
        parseHTML: (el: HTMLElement) => el.getAttribute("data-target") || "",
        renderHTML: (attrs: WikilinkAttrs) => ({ "data-target": attrs.target }),
      },
      alias: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute("data-alias") || null,
        renderHTML: (attrs: WikilinkAttrs) =>
          attrs.alias ? { "data-alias": attrs.alias } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: "obsidian-wikilink" }];
  },

  renderHTML({ HTMLAttributes }: { HTMLAttributes: Record<string, unknown> }) {
    return ["obsidian-wikilink", mergeAttributes(HTMLAttributes)];
  },

  addNodeView() {
    return ReactNodeViewRenderer(WikilinkNodeView);
  },

  addStorage() {
    return {
      markdown: {
        serialize(
          state: { write: (s: string) => void },
          node: { attrs: WikilinkAttrs },
        ) {
          const { target, alias } = node.attrs;
          if (!target) return;
          state.write(`[[${target}${alias ? `|${alias}` : ""}]]`);
        },
        parse: {
          setup(md: MarkdownItLike) {
            wikilinkMarkdownItPlugin(md);
          },
        },
      },
    };
  },

  addInputRules() {
    return [
      nodeInputRule({
        // Negative lookbehind `(?<!!)` keeps this rule from eating the
        // `[[X]]` half of an embed `![[X]]` — without it the wikilink
        // rule fires first on the closing `]]`, consumes the inner
        // `[[X]]`, and strands the `!` as literal text. With the
        // lookbehind, `![[X]]` is left alone for EmbedNode's input rule
        // to convert into a proper embed atom.
        find: /(?<!!)\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/,
        type: this.type,
        getAttributes: (match) => ({
          target: match[1].trim(),
          alias: match[2]?.trim() ?? null,
        }),
      }),
    ];
  },

  addPasteRules() {
    return [
      nodePasteRule({
        find: /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
        type: this.type,
        getAttributes: (match) => ({
          target: match[1].trim(),
          alias: match[2]?.trim() ?? null,
        }),
      }),
    ];
  },

  addProseMirrorPlugins() {
    const wikiType = this.type;
    // Whole-doc scanner that catches `[[X]]` text the input/paste rules
    // missed — including the case where the user types a target between
    // pre-inserted braces ("Add link" / autoPairBrackets). The scanner is
    // conservative on purpose: it only converts a match when the cursor
    // is OUTSIDE the matched text, so the user can keep typing `[[…]]`
    // with braces visible (matches Obsidian's live preview) and the
    // conversion only fires once the caret moves on.
    const pattern = /\[\[([^\]|\n]+?)(?:\|([^\]\n]+?))?\]\]/;
    return [
      new Plugin({
        key: new PluginKey("obsidianWikilinkScanner"),
        appendTransaction(transactions, _oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged || tr.selectionSet)) {
            return null;
          }
          const cursorPos = newState.selection.from;
          let tr = newState.tr;
          let didChange = false;
          newState.doc.descendants((node: PMNode, pos: number) => {
            if (!node.isText) return;
            const text = node.text ?? "";
            const m = pattern.exec(text);
            if (!m) return;
            const start = pos + m.index;
            const end = start + m[0].length;
            // Defer conversion while the caret is still parked inside the
            // brackets — braces remain visible until the user moves on,
            // matching the live-preview behavior in the reference where
            // `[[Untitled]]` only collapses to a clean styled link after
            // focus leaves the wikilink range.
            if (cursorPos >= start && cursorPos <= end) return false;
            const target = m[1].trim();
            if (!target) return;
            const alias = m[2]?.trim() || null;
            tr = tr.replaceWith(
              start,
              end,
              wikiType.create({ target, alias }),
            );
            didChange = true;
            return false; // bail after first replacement; next tick handles
            // any remaining matches without scanning the same text twice.
          });
          return didChange ? tr : null;
        },
      }),
    ];
  },
});

function WikilinkNodeView({
  node,
  editor,
  getPos,
}: ReactNodeViewProps<HTMLElement>) {
  const target = (node.attrs.target as string) || "";
  const alias = (node.attrs.alias as string | null) ?? null;
  // `null` while SWR hydrates — render in the resolved style so we don't
  // flash dashed underlines on every mount.
  const resolved = useResolveWikilink(target);
  const isUnresolved = resolved === false;
  const isExternalLink = isUnresolved && looksLikeExternalTarget(target);
  // Hover-preview trigger — live-preview mode, so `editing_view` toggle.
  const previewProps = usePreviewTrigger({
    context: "editing_view",
    targetName: target,
  });
  return (
    <NodeViewWrapper
      as="span"
      data-wikilink-target={target}
      data-wikilink-resolved={resolved === null ? "loading" : String(resolved)}
      contentEditable={false}
      // Native HTML5 drag — the dragstart handler writes the wikilink's
      // markdown form into `dataTransfer`. When the user drops elsewhere in
      // the editor (or in another editable area), the browser pastes the
      // text; the WikilinkNode's `addPasteRules` then rewrites that text
      // back into a proper wikilink atom. For a "move" drop (no Ctrl/⌥),
      // `onDragEnd` deletes the original node so the link relocates instead
      // of duplicating.
      draggable={true}
      onDragStart={(e: ReactDragEvent<HTMLSpanElement>) => {
        const md = `[[${target}${alias ? `|${alias}` : ""}]]`;
        e.dataTransfer.setData("text/plain", md);
        e.dataTransfer.effectAllowed = "copyMove";
      }}
      onDragEnd={(e: ReactDragEvent<HTMLSpanElement>) => {
        if (e.dataTransfer.dropEffect !== "move") return;
        // `getPos` returns the doc-position of THIS node. Delete the
        // single-character range that an inline atom occupies. Guard
        // against the (rare) case where the node was already removed by
        // another transaction during the drag.
        const pos = typeof getPos === "function" ? getPos() : null;
        if (typeof pos !== "number") return;
        editor
          .chain()
          .focus()
          .command(({ tr }) => {
            const size = node.nodeSize;
            if (pos + size > tr.doc.content.size) return false;
            tr.delete(pos, pos + size);
            return true;
          })
          .run();
      }}
    >
      {/*
        Use <button>, not <a href="#">. Chrome opens a real browser tab on
        Ctrl/Cmd/Shift+click of an anchor *before* the onClick handler can
        call preventDefault, so a modifier-click here leaks out of the app
        into a new browser tab. A button never triggers that path.
      */}
      <button
        type="button"
        disabled={isExternalLink}
        // `onMouseDown` runs before TipTap's atom-selection ProseMirror
        // handler, which would otherwise focus the editor + select the node
        // and steal the click before our onClick fires (especially on an
        // UNRESOLVED wikilink, where the auto-create branch in ObsidianApp's
        // listener does the visible work). Calling preventDefault here keeps
        // focus where it is so the upcoming click reaches our handler. The
        // actual dispatch still happens in onClick so keyboard activation
        // (Enter on a focused button) keeps working.
        onMouseDown={(e) => {
          if (isExternalLink) return;
          e.preventDefault();
          e.stopPropagation();
        }}
        onClick={(e) => {
          if (isExternalLink) return;
          e.preventDefault();
          e.stopPropagation();
          dispatchWikilinkClick(target, e.ctrlKey || e.metaKey || e.shiftKey);
        }}
        onAuxClick={(e) => {
          if (isExternalLink) return;
          if (e.button === 1) {
            e.preventDefault();
            e.stopPropagation();
            dispatchWikilinkClick(target, true);
          }
        }}
        {...previewProps}
        className={cn(
          "inline bg-transparent p-0 m-0 font-inherit",
          isExternalLink && "cursor-not-allowed opacity-50",
          !isExternalLink && "cursor-pointer",
          !isUnresolved &&
            "text-[color:var(--obs-accent,#8b5cf6)] underline decoration-[color:var(--obs-accent,#8b5cf6)]/40 hover:decoration-[color:var(--obs-accent,#8b5cf6)]",
          isUnresolved && !isExternalLink &&
            "text-[color:var(--obs-text-faint,#999)] underline decoration-dashed decoration-[color:var(--obs-text-faint,#999)]/70 hover:text-[color:var(--obs-text,#dcddde)] hover:decoration-[color:var(--obs-text,#dcddde)]/80",
          isExternalLink &&
            "text-[color:var(--obs-text-faint,#999)] underline decoration-dashed decoration-[color:var(--obs-text-faint,#999)]/70",
        )}
        title={isExternalLink ? "External links are not clickable" : undefined}
      >
        {alias || target}
      </button>
    </NodeViewWrapper>
  );
}
