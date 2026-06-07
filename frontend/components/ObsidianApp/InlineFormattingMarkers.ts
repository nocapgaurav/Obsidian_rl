"use client";

// TipTap extension that mirrors how MathMarkers handles `$..$` styling:
// keep the markdown delimiter characters (`**`, `*`, `~~`, `==`) as REAL
// TEXT in the document, and style them via `Decoration.inline`. The
// chars are selectable and editable just like in Source mode — caret
// can land on them, Backspace deletes them, etc.
//
// The catch: TipTap's Bold / Italic / Strike / Highlight marks strip
// these delimiters during parse, so a doc loaded from `**foo**` ends up
// as bold-marked `foo` with NO `**` left to decorate. We solve this with
// an `appendTransaction` plugin that, after every transaction, finds any
// text node carrying one of these marks and replaces it with plain text
// wrapping the delimiters (`**foo**`, `*foo*`, `~~foo~~`, `==foo==`).
// All paths (initial parse, input rule, toolbar, paste) converge to
// "raw text with delimiters", which the second half of this extension
// then decorates via `Decoration.inline`.

import { Extension } from "@tiptap/react";
import type { Mark as PMMark } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

const MARK_DELIM: Record<string, string> = {
  bold: "**",
  strike: "~~",
  highlight: "==",
  italic: "*",
  code: "`",
};

interface MarkerSpec {
  delim: string;
  delimClass: string;
  innerClass: string;
  re: RegExp;
}

// Inner-content regexes ALLOW `\n` so multi-line spans match. The
// global doc walk below concatenates hardBreaks AND paragraph breaks
// as `\n` so any number of lines / paragraphs between the delimiters
// is captured.
//
// Inline code is listed FIRST because CommonMark treats backtick spans
// as rigid — any `~~`, `**`, `*`, `==` inside `` `…` `` stays literal
// (no strike / bold / italic / highlight applied). Claiming the code
// range first means the later specs see an overlap and skip, so e.g.
// `` `~~foo~~` `` renders as a code pill containing the literal text
// `~~foo~~` instead of struck-through `foo`.
const SPECS: MarkerSpec[] = [
  {
    // Inline code: backtick pair, multi-line allowed. CommonMark permits
    // a single backtick pair to span hardBreaks within the same
    // paragraph; allowing `\n` in the inner class means pressing Enter
    // inside `code` keeps the SAME code span open across lines, instead
    // of forcing the user to re-open with another `` ` ``.
    delim: "`",
    delimClass: "obs-md-mark",
    innerClass: "obs-md-code",
    re: /`([^`]+?)`/g,
  },
  {
    delim: "**",
    delimClass: "obs-md-mark",
    innerClass: "obs-md-bold",
    re: /\*\*([^*]+?)\*\*/g,
  },
  {
    delim: "~~",
    delimClass: "obs-md-mark",
    innerClass: "obs-md-strike",
    re: /~~([^~]+?)~~/g,
  },
  {
    delim: "==",
    delimClass: "obs-md-mark",
    innerClass: "obs-md-highlight",
    re: /==([^=]+?)==/g,
  },
  {
    delim: "*",
    delimClass: "obs-md-mark",
    innerClass: "obs-md-italic",
    re: /(?<!\*)\*([^*]+?)\*(?!\*)/g,
  },
];

// ── 1. Mark to raw text converter ────────────────────────────────────
//
// Walks the doc post-transaction and rewrites any text node carrying a
// formatting mark back into a plain text node wrapping the markdown
// delimiters around the content. Single-pass per render; after the
// rewrite the doc has no formatting marks left, so the next time this
// fires it's a no-op (early exit on "no marks found").

function buildRawTextTransaction(state: EditorState):
  | import("@tiptap/pm/state").Transaction
  | null {
  const { doc, tr, schema } = state;
  const replacements: Array<{
    from: number;
    to: number;
    text: string;
  }> = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    const interesting: PMMark[] = node.marks.filter(
      (m) => MARK_DELIM[m.type.name] !== undefined,
    );
    if (interesting.length === 0) return;
    interesting.sort(
      (a, b) =>
        MARK_DELIM[b.type.name].length - MARK_DELIM[a.type.name].length,
    );
    let wrapped = node.text;
    for (const m of interesting)
      wrapped = `${MARK_DELIM[m.type.name]}${wrapped}${MARK_DELIM[m.type.name]}`;
    replacements.push({ from: pos, to: pos + node.nodeSize, text: wrapped });
  });
  if (replacements.length === 0) return null;
  for (let i = replacements.length - 1; i >= 0; i--) {
    const r = replacements[i];
    tr.replaceWith(r.from, r.to, schema.text(r.text));
  }
  tr.setMeta("obsidian-mark-to-raw-text", true);
  return tr;
}

// ── 2. Inline decoration styling ────────────────────────────────────
//
// Walks the WHOLE doc and assembles a single concat string of every
// inline char from every textblock, with `\n` inserted at hardBreaks
// AND at paragraph (textblock) boundaries. This lets one `**..**`
// match span any number of lines AND paragraphs the user typed.

function buildDecorations(state: EditorState): DecorationSet {
  const { doc, selection } = state;
  const cursorFrom = selection.from;
  const cursorTo = selection.to;
  const decorations: Decoration[] = [];
  // Track CODE claims only. CommonMark treats inline code as rigid:
  // `**`, `*`, `~~`, `==` inside backticks stay literal. Non-code
  // matches that fall fully INSIDE a code claim are dropped so the
  // delimiters render as plain text inside the pill. Non-code matches
  // that *contain* a code claim (e.g. `` **`hello`** ``) are still
  // applied — bold wrapping a code span should bold the pill, just
  // like real markdown.
  const codeClaimed: Array<{ from: number; to: number }> = [];
  const isInsideCodeClaim = (from: number, to: number): boolean =>
    codeClaimed.some((r) => from >= r.from && to <= r.to);

  let concat = "";
  // positions[i] maps concat index i to a doc position. For real chars
  // and hardBreaks the position is exact; for the synthetic paragraph
  // separator `\n` we use the previous block's end as an ordering
  // anchor (Decoration.inline skips paragraph open/close positions
  // when applying the class).
  const positions: number[] = [];
  let isFirstBlock = true;
  let lastBlockEnd = 0;
  doc.descendants((blockNode, blockPos) => {
    if (!blockNode.isTextblock) return undefined;
    if (!isFirstBlock) {
      positions.push(lastBlockEnd);
      concat += "\n";
    }
    isFirstBlock = false;
    let childOffset = 0;
    blockNode.forEach((child) => {
      const childDocPos = blockPos + 1 + childOffset;
      if (child.isText && child.text) {
        for (let i = 0; i < child.text.length; i++) {
          positions.push(childDocPos + i);
          concat += child.text[i];
        }
      } else if (child.type.name === "hardBreak") {
        positions.push(childDocPos);
        concat += "\n";
      } else {
        // Atomic inline node (math, embed, wikilink). Inject a space
        // placeholder so the regex can't see through it as content.
        positions.push(childDocPos);
        concat += " ";
      }
      childOffset += child.nodeSize;
    });
    lastBlockEnd = blockPos + 1 + childOffset;
    return false; // skip descending — we already walked the inline content
  });
  positions.push(lastBlockEnd);

  for (const spec of SPECS) {
    spec.re.lastIndex = 0;
    for (let m = spec.re.exec(concat); m !== null; m = spec.re.exec(concat)) {
      const matchStart = m.index;
      const matchEnd = m.index + m[0].length;
      const innerLen = m[1].length;
      const docStart = positions[matchStart];
      const innerDocStart = positions[matchStart + spec.delim.length];
      const innerDocEnd = positions[matchStart + spec.delim.length + innerLen];
      const docEnd = positions[matchEnd];
      const isCode = spec.delim === "`";
      if (!isCode && isInsideCodeClaim(docStart, docEnd)) continue;
      if (isCode) codeClaimed.push({ from: docStart, to: docEnd });
      decorations.push(
        Decoration.inline(innerDocStart, innerDocEnd, {
          class: spec.innerClass,
        }),
      );
      const intersects = cursorTo > docStart && cursorFrom < docEnd;
      const delimClass = intersects
        ? spec.delimClass
        : `${spec.delimClass} obs-md-mark-hidden`;
      decorations.push(
        Decoration.inline(docStart, innerDocStart, { class: delimClass }),
        Decoration.inline(innerDocEnd, docEnd, { class: delimClass }),
      );
    }
  }
  return DecorationSet.create(doc, decorations);
}

const decorationKey = new PluginKey<DecorationSet>(
  "obsidianInlineFormattingMarkersDeco",
);
const rawTextKey = new PluginKey(
  "obsidianInlineFormattingMarkersRawText",
);

export const InlineFormattingMarkers = Extension.create({
  name: "obsidianInlineFormattingMarkers",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: rawTextKey,
        appendTransaction: (_trs, _oldState, newState) =>
          buildRawTextTransaction(newState),
      }),
      new Plugin<DecorationSet>({
        key: decorationKey,
        state: {
          init: (_config, state) => buildDecorations(state),
          apply: (tr, oldSet, _oldState, newState) =>
            tr.docChanged || tr.selectionSet
              ? buildDecorations(newState)
              : oldSet,
        },
        props: {
          decorations(state) {
            return decorationKey.getState(state) ?? null;
          },
        },
      }),
    ];
  },
});
