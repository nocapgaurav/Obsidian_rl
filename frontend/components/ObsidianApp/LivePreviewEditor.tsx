"use client";

import {
  EditorContent,
  Extension,
  ReactNodeViewRenderer,
  useEditor,
  type Editor,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Blockquote from "@tiptap/extension-blockquote";
import CodeBlock from "@tiptap/extension-code-block";
import Highlight from "@tiptap/extension-highlight";
import { Table } from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import { Markdown } from "tiptap-markdown";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import {
  goToNextCell as goToNextCellPM,
  addRowAfter as addRowAfterPM,
} from "@tiptap/pm/tables";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { SuggestionPluginKey } from "@tiptap/suggestion";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";

import { BaseBlockNodeView } from "./BaseBlockNodeView";
import { CalloutBlockquoteNodeView } from "./CalloutNodeView";
import { EditableHeading } from "./EditableHeading";
import { EmbedNode } from "./EmbedNode";
import { LivePreviewBehaviors } from "./LivePreviewBehaviors";
import { TableNodeView } from "./TableNodeView";
import { getTableContext, type TableContext } from "./tableContextOps";
import { CommentDecoration } from "./CommentDecoration";
import { InlineCodeMarkers } from "./InlineCodeMarkers";
import { InlineFormattingMarkers } from "./InlineFormattingMarkers";
import { MathAutoEdit } from "./MathAutoEdit";
import { MathBlockNode } from "./MathBlockNode";
import { MathMarkers } from "./MathMarkers";
import { MathNode } from "./MathNode";
import { ListTaskMarkerDecoration } from "./ListTaskMarkerDecoration";
import { TagDecoration } from "./TagDecoration";
import { WikilinkAutocompletePopup } from "./Wikilink/WikilinkAutocompletePopup";
import { WikilinkSuggestion } from "./Wikilink/WikilinkSuggestion";
import { WikilinkNode } from "./WikilinkNode";
import type { VaultItem } from "./types";

/**
 * Live Preview editor — TipTap-based contentEditable surface. The editor
 * accepts and emits Markdown via the `tiptap-markdown` extension; format
 * commands (Bold, Italic, etc.) update the ProseMirror document directly so
 * formatting actually RENDERS while the user types instead of being raw
 * `**text**` markers.
 *
 * Why TipTap (vs custom contentEditable + execCommand):
 *   - `document.execCommand` is deprecated and inconsistent across browsers
 *   - TipTap (built on ProseMirror) has battle-tested cursor handling,
 *     copy/paste, undo/redo, IME support, and is the editor underneath
 *     Notion clones, Linear, etc.
 *   - The `Markdown` extension serializes ProseMirror → Markdown and the
 *     reverse, so persistence stays in our existing string-based draft model.
 *
 * Why we still expose a Source mode separately: power-user keystrokes
 * (auto-pair brackets, smart lists, in-file Find/Replace) are easier in a
 * plain textarea. LivePreviewEditor is the default; the textarea-based
 * SourceTextarea is available via the editor header's Source toggle.
 */

// Decoration plugin that paints the markdown `# ` (or `##`, …) marker before
// the active heading line and clears it as soon as the caret leaves the
// heading. The marker is a ProseMirror widget — purely visual, never part
// of the doc — so source mode + tiptap-markdown serialization stay
// untouched.
// Remap Shift+Enter so it behaves identically to plain Enter — a real
// paragraph break instead of a `<br>` soft break. StarterKit normally
// installs HardBreak with a Shift-Enter keybind; we disable HardBreak in
// the StarterKit config below and reclaim the shortcut here. Without this
// remap, Shift+Enter would have no effect, which would be confusing for
// users who reach for it habitually.
// Collapse any extended selection to its caret position. Used before list
// toggles (bullet / ordered / task) so the wrap only ever applies to the
// block under the caret — multi-block selections used to drag headings
// and adjacent paragraphs into a single list, which read as "everything
// became a list" from the user's point of view.
function collapseSelectionToCaret(editor: Editor): void {
  const { from, empty } = editor.state.selection;
  if (empty) return;
  editor.chain().setTextSelection(from).run();
}

// Toolbar-style "wrap or insert delimiter" — matches the Math insert flow:
//   • No selection → insert `<delim><delim>` and park the caret between
//     them, ready for the user to type. Matches Obsidian: clicking Bold
//     with no selection shows `**|**` with the cursor primed inside.
//   • With selection → wrap the selection in `<delim>…<delim>` so the
//     visible markers stay around the chosen text. The decoration in
//     InlineFormattingMarkers picks the pattern up and styles it.
// Bold = `**`, italic = `*`, strike = `~~`, highlight = `==`. The
// appendTransaction in InlineFormattingMarkers takes care of stripping
// any TipTap bold/italic/strike/highlight mark applied by an InputRule
// later, so the doc always converges to raw text + decoration.
function wrapOrInsertDelim(editor: Editor, delim: string): void {
  const { from, to, empty } = editor.state.selection;
  if (empty) {
    // Build the transaction directly so we control the caret position
    // explicitly. Inserting via chain().insertContent + chain().command
    // proved unreliable: the chain re-reads `tr.selection.from` against
    // a state slice that hadn't applied the insert yet, producing a
    // negative caret offset (RangeError: Position -2 out of range).
    const tr = editor.state.tr;
    const insertAt = from;
    tr.insertText(delim + delim, insertAt);
    const between = insertAt + delim.length;
    tr.setSelection(TextSelection.create(tr.doc, between));
    editor.view.dispatch(tr.scrollIntoView());
    editor.view.focus();
    return;
  }
  const selected = editor.state.doc.textBetween(from, to);
  editor
    .chain()
    .focus()
    .insertContent(`${delim}${selected}${delim}`)
    .run();
}

type ListKind = "bullet" | "ordered" | "task";
const LIST_KIND_TO_NODE: Record<ListKind, string> = {
  bullet: "bulletList",
  ordered: "orderedList",
  task: "taskList",
};

function findParentListType(editor: Editor): string | null {
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const name = $from.node(d).type.name;
    if (name === "bulletList" || name === "orderedList" || name === "taskList") {
      return name;
    }
  }
  return null;
}

function runListToggle(editor: Editor, target: ListKind): void {
  if (target === "bullet") editor.chain().focus().toggleBulletList().run();
  else if (target === "ordered") editor.chain().focus().toggleOrderedList().run();
  else editor.chain().focus().toggleTaskList().run();
}

// When the caret sits in an EMPTY paragraph (typical result of Shift+Enter
// inside a list item), replace that paragraph with a fresh sublist of the
// target type so the user gets a nested item without disturbing the
// surrounding list structure. Returns true on success.
//
// Doc shape before:
//   orderedList
//     listItem
//       paragraph "asdas"
//       paragraph ""     <- caret
//
// Doc shape after `convertEmptyParagraphToSublist(editor, "bullet")`:
//   orderedList
//     listItem
//       paragraph "asdas"
//       bulletList
//         listItem
//           paragraph "" <- caret
function convertEmptyParagraphToSublist(
  editor: Editor,
  target: ListKind,
): boolean {
  const { state } = editor;
  const { $from } = state.selection;

  // The textblock containing the caret must be an empty paragraph.
  if ($from.depth < 1) return false;
  const para = $from.parent;
  if (para.type.name !== "paragraph") return false;
  if (para.textContent !== "") return false;

  // It must live inside a listItem / taskItem so the resulting sublist
  // ends up nested rather than at doc top-level (which liftListItem +
  // toggle already handles).
  let inListItem = false;
  for (let d = $from.depth - 1; d > 0; d--) {
    const name = $from.node(d).type.name;
    if (name === "listItem" || name === "taskItem") {
      inListItem = true;
      break;
    }
  }
  if (!inListItem) return false;

  const schema = state.schema;
  const listTypeName =
    target === "bullet"
      ? "bulletList"
      : target === "ordered"
        ? "orderedList"
        : "taskList";
  const itemTypeName = target === "task" ? "taskItem" : "listItem";
  const listNodeType = schema.nodes[listTypeName];
  const itemNodeType = schema.nodes[itemTypeName];
  const paragraphType = schema.nodes.paragraph;
  if (!listNodeType || !itemNodeType || !paragraphType) return false;

  // Build the replacement: list > item > empty paragraph. For task target
  // we need to seed the marker text so ListTaskMarkerDecoration paints a
  // checkbox immediately (mirrors how toggleNumberedTaskMarker emits
  // "[ ] " into a freshly created item).
  const inner =
    target === "task"
      ? paragraphType.create()
      : paragraphType.create();
  const newItem = itemNodeType.create(null, inner);
  const newList = listNodeType.create(null, newItem);

  const paraStart = $from.before($from.depth);
  const paraEnd = $from.after($from.depth);
  const tr = state.tr.replaceWith(paraStart, paraEnd, newList);
  // Caret target: paraStart + 1 (inside listType) + 1 (inside itemType) +
  // 1 (inside paragraph) = paraStart + 3. Clamp against doc size for
  // safety in case the schema demands extra wrapping.
  const docSize = tr.doc.content.size;
  const caret = Math.min(paraStart + 3, docSize);
  tr.setSelection(TextSelection.create(tr.doc, caret));
  editor.view.dispatch(tr);
  editor.view.focus();
  return true;
}

// Switch the caret's list-item to a different list type. Matches
// Obsidian's nested-list flow:
//
// Cases:
//   1. Not in any list → plain toggle (wrap caret's block).
//   2. In the same list type → plain toggle (un-list the item).
//   3. Exception: ordered list + task target → keep the ordered structure
//      and prepend a `[ ]` checkbox marker to the current item's text.
//      `ListTaskMarkerDecoration` renders that marker as a clickable
//      checkbox, so the user gets `1. ☐ item` in Live Preview without
//      losing the numbering. Toggle-off strips the marker.
//   4. Cross-type switch AND caret is on an empty paragraph inside a
//      listItem (typical Shift+Enter result) → replace that empty
//      paragraph with a fresh sublist of the target type. Preserves the
//      parent list AND the current item's content above the new sublist.
//   5. Cross-type switch otherwise → liftListItem + toggle target (the
//      original behavior; user explicitly converted the row's type).
function switchListType(editor: Editor, target: ListKind): void {
  collapseSelectionToCaret(editor);
  const parentListType = findParentListType(editor);
  const wantedListType = LIST_KIND_TO_NODE[target];

  if (parentListType === null || parentListType === wantedListType) {
    runListToggle(editor, target);
    return;
  }

  if (parentListType === "orderedList" && target === "task") {
    toggleNumberedTaskMarker(editor);
    return;
  }

  // Shift+Enter inside `2. asdas` produces an empty paragraph inside that
  // listItem. Clicking Bullet there should create a nested bullet sublist
  // attached to item 2, not replace item 2's number marker. The helper
  // detects exactly that shape (`<li><p>text</p><p>|empty</p></li>`) and
  // does the surgical sublist insert.
  if (convertEmptyParagraphToSublist(editor, target)) return;

  // `taskList` items use `taskItem`; ordered + bullet share `listItem`.
  const itemTypeName = parentListType === "taskList" ? "taskItem" : "listItem";
  editor.chain().focus().liftListItem(itemTypeName).run();
  runListToggle(editor, target);
}

// Matches a task marker (`[ ]`, `[x]`, `[X]`) at the very start of a
// paragraph. The trailing space is OPTIONAL on parse (so empty lines that
// just have `[ ]` still toggle) but ALWAYS emitted on insert (so the user
// gets a space between the checkbox and where they'll type next).
const TASK_MARKER_RE = /^\[[ xX]\] ?/;

// Toggle the `[ ] ` / `[x] ` marker on the caret's orderedList item ONLY.
// Matches Obsidian: clicking Format → Task List flips just the row under
// the cursor; siblings stay untouched. New rows pick up the checkbox via
// `NumberedTaskListContinue` (the Enter handler below) so the chain
// propagates naturally as the user types more lines.
function toggleNumberedTaskMarker(editor: Editor): void {
  const { state } = editor;
  const { $from } = state.selection;

  // Walk up to the enclosing listItem (must live in an orderedList).
  let itemDepth = -1;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === "listItem") {
      const parent = $from.node(d - 1);
      if (parent?.type.name !== "orderedList") return;
      itemDepth = d;
      break;
    }
  }
  if (itemDepth < 0) return;

  const itemStart = $from.start(itemDepth);
  const para = state.doc.nodeAt(itemStart);
  if (!para || !para.isTextblock) return;
  const firstTextStart = itemStart + 1;
  const itemText = state.doc.textBetween(
    firstTextStart,
    firstTextStart + para.content.size,
    "\n",
  );
  const m = itemText.match(TASK_MARKER_RE);
  const tr = state.tr;
  if (m) {
    tr.delete(firstTextStart, firstTextStart + m[0].length);
    // Park the cursor at the start of the now-marker-less paragraph so the
    // user can immediately keep typing where the checkbox used to be.
    tr.setSelection(TextSelection.create(tr.doc, firstTextStart));
  } else {
    tr.insertText("[ ] ", firstTextStart);
    // Park the cursor AFTER the inserted `[ ] ` (4 chars) so the next
    // keystroke produces visible text RIGHT of the checkbox — without
    // this, the caret can stay logically inside the now-hidden bracket
    // range and the user types into a position that re-renders as part
    // of the marker, looking like nothing happened.
    tr.setSelection(TextSelection.create(tr.doc, firstTextStart + 4));
  }
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
}

// Keymap hook for Enter inside an orderedList listItem that already has a
// task marker. The default Enter splits the listItem; we then prepend
// `[ ] ` to the new item so the next row keeps the checkbox + numbering
// (matches Obsidian: pressing Enter in `1. ☐ foo` produces `2. ☐ `).
const NumberedTaskListContinue = Extension.create({
  name: "obsidianNumberedTaskListContinue",
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const editor = this.editor;
        const { state } = editor;
        const { $from, empty } = state.selection;
        if (!empty) return false;

        // Are we inside `orderedList > listItem > paragraph` AND does the
        // current item start with `[ ]` / `[x]`?
        let itemDepth = -1;
        for (let d = $from.depth; d > 0; d--) {
          if ($from.node(d).type.name === "listItem") {
            const parent = $from.node(d - 1);
            if (parent?.type.name === "orderedList") {
              itemDepth = d;
            }
            break;
          }
        }
        if (itemDepth < 0) return false;
        const item = $from.node(itemDepth);
        const para = item.firstChild;
        if (!para || !para.isTextblock) return false;
        const text = para.textContent;
        if (!TASK_MARKER_RE.test(text)) return false;

        // Empty marker line (just `[ ]` with no other text) → strip the
        // marker rather than create another empty checkbox below. Matches
        // Obsidian's "Enter on empty task exits the task list" UX.
        if (text.replace(TASK_MARKER_RE, "").trim() === "") {
          const itemStart = $from.start(itemDepth);
          const firstTextStart = itemStart + 1;
          const m = text.match(TASK_MARKER_RE);
          const len = m ? m[0].length : 0;
          if (len > 0) {
            const tr = state.tr.delete(firstTextStart, firstTextStart + len);
            tr.setSelection(TextSelection.create(tr.doc, firstTextStart));
            editor.view.dispatch(tr.scrollIntoView());
            return true;
          }
          return false;
        }

        // Default split, then prepend a fresh `[ ] ` to whatever the new
        // listItem turned out to be.
        const splat = editor.commands.splitListItem("listItem");
        if (!splat) return false;
        editor.commands.insertContent("[ ] ");
        return true;
      },
    };
  },
});

// Atomic inline nodes (wikilinks, embeds, inline math) render as zero-width
// holes from `editor.getText()`'s point of view by default. The status bar's
// word/character count reads that plain text, so `Hello [[abc]]` was being
// counted as just `Hello ` — 1 word, 6 characters instead of the expected
// 2 words / 13 characters. Restore each atom's markdown source so counts
// match what the user sees on disk.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TEXT_SERIALIZERS: Record<string, (props: { node: any }) => string> = {
  obsidianWikilink: ({ node }) => {
    const target = (node.attrs?.target as string) ?? "";
    const alias = (node.attrs?.alias as string | null) ?? null;
    if (!target) return "";
    return `[[${target}${alias ? `|${alias}` : ""}]]`;
  },
  obsidianEmbed: ({ node }) => {
    const target = (node.attrs?.target as string) ?? "";
    return target ? `![[${target}]]` : "";
  },
  obsidianMathInline: ({ node }) => {
    const src = (node.attrs?.src as string) ?? "";
    return src ? `$${src}$` : "";
  },
  obsidianMathBlock: ({ node }) => {
    const src = (node.attrs?.src as string) ?? "";
    return src ? `$$${src}$$` : "";
  },
};

const ShiftEnterParagraphBreak = Extension.create({
  name: "obsidianShiftEnterParagraphBreak",
  addKeyboardShortcuts() {
    return {
      "Shift-Enter": () => this.editor.commands.splitBlock(),
    };
  },
});

const ActiveHeadingMarker = Extension.create({
  name: "obsidianActiveHeadingMarker",
  addProseMirrorPlugins() {
    const key = new PluginKey("obsidianActiveHeadingMarker");
    return [
      new Plugin({
        key,
        props: {
          decorations(state) {
            const { from } = state.selection;
            const $pos = state.doc.resolve(from);
            // Walk up the ancestor chain looking for a heading node.
            for (let depth = $pos.depth; depth >= 0; depth--) {
              const node = $pos.node(depth);
              if (node.type.name !== "heading") continue;
              const level = (node.attrs.level as number) || 1;
              const headingStart = $pos.before(depth);
              const marker = "#".repeat(level) + " ";
              const widget = document.createElement("span");
              widget.className = "obs-active-heading-marker";
              widget.textContent = marker;
              widget.setAttribute("aria-hidden", "true");
              widget.contentEditable = "false";
              return DecorationSet.create(state.doc, [
                // `side: -1` keeps the widget left of the first character
                // so cursor positioning at column 0 of the heading still
                // works naturally.
                Decoration.widget(headingStart + 1, widget, { side: -1 }),
              ]);
            }
            return DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

export interface LivePreviewEditorHandle {
  /** Toggle bold on the current selection (or upcoming input). */
  toggleBold: () => void;
  toggleItalic: () => void;
  toggleStrike: () => void;
  toggleHighlight: () => void;
  toggleInlineCode: () => void;
  /** Strip every inline mark (bold/italic/strike/code/highlight/etc.) from
   *  the current selection AND reset any block-level wrappers (heading,
   *  blockquote, list item) back to a plain paragraph. Backed by
   *  TipTap's `unsetAllMarks` + `clearNodes` chain. */
  clearFormatting: () => void;
  /** Insert an inline math node (`$source$`) at the caret. With a
   *  non-empty selection, the selected text becomes the source so the
   *  user can highlight `x^2`, click Math, and have it convert. */
  insertInlineMath: () => void;
  /** Apply heading level 1–6, or 0 to convert back to a paragraph. */
  setHeading: (level: 0 | 1 | 2 | 3 | 4 | 5 | 6) => void;
  toggleBulletList: () => void;
  toggleOrderedList: () => void;
  toggleTaskList: () => void;
  toggleBlockquote: () => void;
  insertHorizontalRule: () => void;
  toggleCodeBlock: () => void;
  insertLink: (url: string) => void;
  /**
   * Insert an empty external-link stub `[selection]()` at the caret (or wrap
   * the current selection) and position the cursor inside the `()` so the
   * user can immediately type the URL. Mirrors Obsidian's "Add external
   * link" behavior — no placeholder `url` text is written into the document.
   */
  insertExternalLink: () => void;
  /**
   * Insert an empty internal-link stub `[[selection]]` (or `[[]]` with no
   * selection) and position the cursor inside the brackets so the wikilink
   * autocomplete popup picks up the typed query immediately.
   */
  insertInternalLink: () => void;
  /**
   * Move the editor's selection to the document position under the supplied
   * viewport coordinates. Called by the right-click context-menu plumbing so
   * subsequent block-level commands (toggleHeading, toggleBlockquote, …) act
   * on the clicked block rather than wherever the caret happened to sit.
   */
  setSelectionAtCoords: (clientX: number, clientY: number) => void;
  /** Programmatic focus + content reset — used when an item switches. */
  focus: () => void;
  /** Select the entire document — wired to the right-click Select all. */
  selectAll: () => void;
  /** Read selection as plain text — used by Cut / Copy menu items. */
  getSelection: () => string;
  /**
   * Rendered plain text of the entire document, joined with a single `\n`
   * between blocks. Critical for the status-bar character count: the
   * markdown serializer drops trailing empty paragraphs (`<p>Hi</p><p></p>`
   * → `"Hi"`), so the markdown draft can't tell us "the user pressed Enter
   * after Hi". `editor.getText` preserves that empty trailing block as a
   * single newline, which is what real Obsidian counts.
   */
  getPlainText: () => string;
  /**
   * Insert a markdown string at the current selection — used by the
   * "Insert template" flow. Unlike `insertText`, this routes through
   * tiptap-markdown's parser so headings, lists, etc. RENDER instead of
   * appearing as raw `##` / `-` text. Replaces the selection if any.
   */
  insertMarkdown: (markdown: string) => void;
  /**
   * Replace the current selection with `text` (or insert at the caret if
   * the selection is collapsed). Used by markdown-only menu items like
   * Math / Callout that don't have dedicated TipTap commands — they just
   * write the raw markdown and it survives as plain text.
   *
   * When `caretOffset` is supplied, the caret lands `caretOffset` characters
   * after the insertion start (instead of at the very end). E.g. inserting
   * `"[[]]"` with `caretOffset: 2` parks the caret between the braces so the
   * user can immediately type the link target.
   */
  insertText: (text: string, caretOffset?: number) => void;
  /**
   * Wrap the current selection with `open`...`close`. With a non-empty
   * selection the inner text stays selected (so the user can keep typing
   * to replace it). Caret-only insertion drops the cursor BETWEEN the
   * delimiters — matches Source mode and Obsidian's "Add link" behavior
   * so `[[ | ]]` doesn't strand the caret after the closing `]]`.
   */
  wrap: (open: string, close: string) => void;
  /**
   * Insert an interactive TipTap table at the current selection. Used by
   * the right-click Insert > Table menu item; the table renders through
   * `TableNodeView`, which provides the hover "+" add-column / add-row
   * affordances.
   */
  insertTable: (rows: number, cols: number) => void;
  /**
   * Resolve the word under a mouse-event coordinate, returning the word
   * plus a `replace` callback that swaps it for the supplied string. Used
   * by the right-click spellcheck flow so the menu can replace a
   * misspelled word without the caller knowing ProseMirror positions.
   */
  getWordAtClick: (
    clientX: number,
    clientY: number,
  ) => { word: string; replace: (next: string) => void } | null;
  /**
   * If the click point lands on a heading node, return its level (1-6),
   * current text, and a `replace` callback that swaps just the heading's
   * inline text (the node stays a heading). Returns null on non-heading
   * blocks so the menu's Rename-this-heading entry can disable itself.
   */
  getHeadingAtClick: (
    clientX: number,
    clientY: number,
  ) => { level: number; text: string; replace: (next: string) => void } | null;
  /**
   * Whether the current ProseMirror selection has the given mark active.
   * Used by the right-click Format submenu to render a tick on Bold /
   * Italic / Code / Highlight / Strike when the selection is already
   * formatted that way — matches Obsidian's reference UX.
   */
  isMarkActive: (mark: string) => boolean;
  /**
   * True when the caret/selection is inside an inline-math span. Distinct
   * from `isMarkActive` because math can be in TWO forms in the live editor:
   *   • a rendered `obsidianMathInline` atom node (after MathAutoEdit fires)
   *   • a raw `$src$` text pattern (briefly after typing / Math menu insert,
   *     while the caret still sits inside)
   * Both states should show the Math menu item as "checked".
   */
  isMathActive: () => boolean;
  /**
   * If the current selection is inside a table cell, return a bundle of
   * row/column operations (add, move, duplicate, delete, align, sort) bound
   * to that cell. Returns null on selections outside tables. Used by the
   * right-click context menu to surface Row + Column submenus that mirror
   * Obsidian's reference UX.
   */
  getTableContext: () => TableContext | null;
}

interface Props {
  value: string;
  onChange: (next: string) => void;
  /**
   * Fires on EVERY editor update with the document's rendered plain text
   * (markdown markers stripped, blocks joined with `\n`). Distinct from
   * `onChange` because the markdown serializer drops trailing empty
   * paragraphs — pressing Enter after typed text doesn't change `onChange`'s
   * value but DOES change the plain text (`"d"` → `"d\n"`). Status-bar
   * character counts subscribe to this for live updates.
   */
  onPlainTextChange?: (text: string) => void;
  fontSize: number;
  spellcheck: boolean;
  spellcheckLang: string;
  readableLineLength: boolean;
  /** Display setting → flips the editor body to right-to-left. */
  rtl: boolean;
  /** Display setting → renders a numbered gutter alongside the editor. */
  lineNumbers: boolean;
  /** Display setting → paints a faint vertical line at every indent stop. */
  indentationGuides: boolean;
  /** Behavior setting → tab-size used by indentation guides and code blocks. */
  indentVisualWidth: number;
  /**
   * Display setting → when false, single newlines render as `<br>` (loose
   * mode). When true (default), single newlines collapse — the CommonMark
   * default and what most Obsidian vaults expect.
   */
  strictLineBreaks: boolean;
  /**
   * Advanced setting → when true, pasted rich-HTML is converted to Markdown
   * before being inserted. When false, HTML on the clipboard is stripped
   * and only the plain-text equivalent is pasted.
   */
  convertPastedHtml: boolean;
  /** Display setting → enables fold chevrons next to heading lines. */
  foldHeading: boolean;
  /** Display setting → enables fold chevrons next to indented blocks. */
  foldIndent: boolean;
  inlineTitle: boolean;
  displayName: string;
  /** Fired when the user commits an inline-title edit (Enter or blur). */
  onTitleCommit?: (next: string) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  /** Vault items the wikilink-autocomplete popup pulls suggestions from.
   *  Optional so the editor still renders when items haven't loaded yet. */
  items?: VaultItem[];
  /** Files & Links → "Use [[Wikilinks]]". When true (default), the `[[`
   *  autocomplete inserts an `obsidianWikilink` node. When false, it inserts
   *  a plain markdown link `[name](name.ext)` so the saved file uses standard
   *  markdown syntax instead of wikilinks. */
  useWikilinks: boolean;
  /** Editor → Behavior → "Auto-pair brackets". When on, `(` `[` `{` insert
   *  the matching close char and place the cursor between (or wrap the
   *  current selection). Same behavior the Source-mode key handler has
   *  applied for a while — this brings parity to Live Preview. */
  autoPairBrackets: boolean;
  /** Editor → Behavior → "Auto-pair Markdown syntax". With a non-empty
   *  selection, wraps it with `*` `_` `~` or `=`. Caret-only typing of
   *  these chars passes through (no auto-pair at the caret). */
  autoPairMarkdown: boolean;
  /** Editor → Behavior → "Smart lists". When on, Enter on an empty list
   *  item exits the list instead of inserting another empty bullet. */
  smartLists: boolean;
  /** Editor → Behavior → "Indent using tabs". When on, Tab outside a
   *  list inserts a `\t`; when off, inserts `indentVisualWidth` spaces.
   *  Inside a list TipTap's default (sink) wins. */
  indentUsingTabs: boolean;
}

export const LivePreviewEditor = forwardRef<LivePreviewEditorHandle, Props>(
  function LivePreviewEditor(
    {
      value,
      onChange,
      onPlainTextChange,
      fontSize,
      spellcheck,
      spellcheckLang,
      readableLineLength,
      rtl,
      lineNumbers,
      indentationGuides,
      indentVisualWidth,
      strictLineBreaks,
      convertPastedHtml,
      foldHeading,
      foldIndent,
      inlineTitle,
      displayName,
      onTitleCommit,
      onContextMenu,
      items,
      useWikilinks,
      autoPairBrackets,
      autoPairMarkdown,
      smartLists,
      indentUsingTabs,
    },
    ref,
  ) {
    // Tracks which block-index ranges the user has folded via the gutter
    // chevrons. We address by paragraph/heading DOM index because TipTap's
    // doc positions shift on every keystroke, but the visible block index
    // is stable until the document topology actually changes.
    const [foldedBlocks, setFoldedBlocks] = useState<Set<number>>(() => new Set());

    // `useEditor`'s extension array is captured ONCE at mount; closures inside
    // it can't see updated prop values directly. Route `onPlainTextChange`
    // through a ref so the onUpdate handler always calls the latest callback.
    const onPlainTextChangeRef = useRef(onPlainTextChange);
    useEffect(() => {
      onPlainTextChangeRef.current = onPlainTextChange;
    }, [onPlainTextChange]);

    // tiptap-markdown options react to Editor → Display / Advanced settings.
    // `breaks` controls strict-line-breaks (inverse: strict=true → breaks=false);
    // `html` controls whether pasted HTML is converted to Markdown.
    const markdownOptions = useMemo(
      () => ({
        html: convertPastedHtml,
        tightLists: true,
        transformPastedText: true,
        transformCopiedText: true,
        breaks: !strictLineBreaks,
      }),
      [convertPastedHtml, strictLineBreaks],
    );

    // ── Wikilink autocomplete plumbing ────────────────────────────────
    // The TipTap extensions list is captured ONCE at useEditor time, so we
    // can't close over reactive React state inside the suggestion callbacks.
    // Instead we route through refs that get updated each render, with a
    // parallel React `useState` purely for rendering the popup.
    type PopupCoords = { left: number; top: number; bottom: number };
    type PopupState = {
      open: boolean;
      query: string;
      items: VaultItem[];
      selectedIndex: number;
      coords: PopupCoords | null;
    };
    const [popup, setPopup] = useState<PopupState>({
      open: false,
      query: "",
      items: [],
      selectedIndex: 0,
      coords: null,
    });

    // Refs let the suggestion callbacks (closed-over) read fresh state.
    const itemsRef = useRef<VaultItem[]>([]);
    useEffect(() => {
      itemsRef.current = items ?? [];
    }, [items]);
    const popupRef = useRef<PopupState>(popup);
    useEffect(() => {
      popupRef.current = popup;
    }, [popup]);
    // Same closure-escape pattern: the suggestion `command` callback below is
    // captured once when `useEditor` runs, so it must read the current Files
    // & Links → Use Wikilinks setting via a ref rather than the prop.
    const useWikilinksRef = useRef<boolean>(useWikilinks);
    useEffect(() => {
      useWikilinksRef.current = useWikilinks;
    }, [useWikilinks]);
    // Editor → Behavior flag snapshot for the LivePreviewBehaviors extension.
    // The extension reads via `getOptions()` on every keystroke, so toggling
    // the setting in the Settings modal takes effect without re-mounting the
    // editor. Each new flag added to LivePreviewBehaviorsSnapshot needs a
    // matching slot here.
    const behaviorRef = useRef({
      autoPairBrackets,
      autoPairMarkdown,
      smartLists,
      indentUsingTabs,
      indentVisualWidth,
    });
    useEffect(() => {
      behaviorRef.current = {
        autoPairBrackets,
        autoPairMarkdown,
        smartLists,
        indentUsingTabs,
        indentVisualWidth,
      };
    }, [
      autoPairBrackets,
      autoPairMarkdown,
      smartLists,
      indentUsingTabs,
      indentVisualWidth,
    ]);
    // `props.command` from the suggestion lifecycle — stashed so the mouse
    // click handler in the popup can also commit a selection.
    const commandRef = useRef<((item: VaultItem) => void) | null>(null);

    // `props.clientRect` is a live function that re-queries the trigger
    // decoration's bounding rect on every call (see @tiptap/suggestion's
    // `clientRectFor`). We stash it here so a scroll/resize listener can
    // re-read it independently of the suggestion plugin's onUpdate (which
    // only fires when the QUERY changes, not when the page scrolls).
    const clientRectRef = useRef<(() => DOMRect | null) | null>(null);

    // Keep the popup pinned to the `[[` anchor as the editor body scrolls.
    // Without this the popup's stored viewport coords go stale and the
    // panel appears to "stick" to the screen while the anchor scrolls away
    // — Obsidian's popup tracks the anchor by re-positioning on scroll.
    useEffect(() => {
      if (!popup.open) return;
      const reposition = () => {
        const rect = clientRectRef.current?.();
        if (!rect) return;
        setPopup((prev) =>
          prev.open
            ? {
                ...prev,
                coords: { left: rect.left, top: rect.top, bottom: rect.bottom },
              }
            : prev,
        );
      };
      // `capture: true` so we catch scrolls in any ancestor scroll container
      // (the editor body, the tab pane, the window) without enumerating them.
      window.addEventListener("scroll", reposition, { capture: true, passive: true });
      window.addEventListener("resize", reposition);
      return () => {
        window.removeEventListener("scroll", reposition, { capture: true });
        window.removeEventListener("resize", reposition);
      };
    }, [popup.open]);

    function filterVaultItems(query: string): VaultItem[] {
      const q = query.trim().toLowerCase();
      const base = itemsRef.current.filter((i) => i.kind === "markdown");
      if (!q) return base.slice(0, 10);
      return base
        .filter(
          (i) =>
            i.name.toLowerCase().includes(q) ||
            i.path.toLowerCase().includes(q),
        )
        .slice(0, 10);
    }

    function commitSelected(index: number, fallbackQuery: string) {
      const items = popupRef.current.items;
      const cmd = commandRef.current;
      if (!cmd) return;
      if (index < items.length) {
        cmd(items[index]);
        return;
      }
      // "Create new" row — pass a synthetic VaultItem just to carry the
      // name forward. Skip if the query is empty (no name to insert).
      const name = fallbackQuery.trim();
      if (!name) return;
      cmd({
        id: -1,
        path: name,
        name,
        parent_path: "",
        kind: "markdown",
        created_at: "",
        updated_at: "",
      });
    }

    const editor = useEditor({
      // ProseMirror requires `immediatelyRender: false` in Next.js SSR so
      // the editor mounts on the client side only.
      immediatelyRender: false,
      extensions: [
        StarterKit.configure({
          // Disable StarterKit's bundled codeBlock so we can swap in our
          // own extended CodeBlock with a NodeView that renders ```base```
          // fences as a live BasesView (and other languages as a normal
          // <pre><code>). Same pattern as Blockquote below.
          codeBlock: false,
          // Disable StarterKit's bundled blockquote so we can swap in our
          // own extended Blockquote with a NodeView that paints callouts.
          blockquote: false,
          // Drop the hardBreak (`<br>`) node entirely. Users expect
          // Shift+Enter to behave exactly like Enter — start a new
          // paragraph — not insert a soft break. The override below
          // remaps Shift+Enter to splitBlock so the keybind still has a
          // sensible effect; disabling the extension here also prevents
          // the markdown serializer from emitting trailing spaces +
          // newline for any stray hardBreak that might have survived from
          // an older draft.
          hardBreak: false,
        }),
        CodeBlock.configure({
          HTMLAttributes: { class: "prose-code-block" },
        }).extend({
          addNodeView() {
            return ReactNodeViewRenderer(BaseBlockNodeView);
          },
        }),
        Blockquote.extend({
          addNodeView() {
            return ReactNodeViewRenderer(CalloutBlockquoteNodeView);
          },
        }),
        // Task list — `- [ ] task` / `- [x] task` syntax with a real
        // checkbox in Live Preview. `TaskList` is the container node;
        // `TaskItem` is each row. `nested: true` lets users indent task
        // items into sub-tasks with Tab, matching Obsidian behavior.
        TaskList.configure({
          HTMLAttributes: { class: "obs-task-list" },
        }),
        TaskItem.configure({
          nested: true,
          HTMLAttributes: { class: "obs-task-item" },
        }),
        Highlight.configure({ multicolor: false }),
        Table.configure({
          resizable: false,
          HTMLAttributes: { class: "obs-table" },
        }).extend({
          addNodeView() {
            return ReactNodeViewRenderer(TableNodeView);
          },
          // Re-declare Tab / Shift-Tab so we're guaranteed cell navigation
          // even when surrounding keymaps (StarterKit, decorations) would
          // otherwise let Tab fall through to the browser's focus-cycle.
          // `goToNextCell` returns false at the last cell; Tab there
          // appends a new row + steps into its first cell, matching
          // Obsidian's behaviour.
          addKeyboardShortcuts() {
            return {
              Tab: () => {
                if (this.editor.commands.goToNextCell()) return true;
                if (!this.editor.can().addRowAfter()) return false;
                return this.editor
                  .chain()
                  .addRowAfter()
                  .goToNextCell()
                  .run();
              },
              "Shift-Tab": () => this.editor.commands.goToPreviousCell(),
            };
          },
        }),
        TableRow,
        // TableHeader / TableCell are extended to accept an `align` attribute
        // so the right-click "Align left/center/right" column actions can
        // persist alignment on the cell as inline `text-align`. Default null
        // means "no alignment override" — won't affect the rendered table or
        // markdown round-trip for tables created without alignment.
        TableHeader.extend({
          addAttributes() {
            return {
              ...this.parent?.(),
              align: {
                default: null,
                parseHTML: (el) =>
                  (el as HTMLElement).style.textAlign || null,
                renderHTML: (attrs) =>
                  attrs.align
                    ? { style: `text-align: ${attrs.align}` }
                    : {},
              },
            };
          },
        }),
        TableCell.extend({
          addAttributes() {
            return {
              ...this.parent?.(),
              align: {
                default: null,
                parseHTML: (el) =>
                  (el as HTMLElement).style.textAlign || null,
                renderHTML: (attrs) =>
                  attrs.align
                    ? { style: `text-align: ${attrs.align}` }
                    : {},
              },
            };
          },
        }),
        Markdown.configure(markdownOptions),
        // Obsidian `![[X]]` embeds — registers a markdown-it inline rule for
        // load, an input rule for typing, and a React NodeView for render.
        EmbedNode,
        // Obsidian `[[X]]` wikilinks — inline variant of the same pattern.
        WikilinkNode,
        // Obsidian `$…$` inline math — atomic node, NodeView renders via
        // KaTeX. Same round-trip pattern as WikilinkNode.
        MathNode,
        // Obsidian `$$…$$` display math — block-level companion to the
        // inline `$…$` node. Markdown-it block rule + KaTeX NodeView.
        MathBlockNode,
        // Cursor-driven decompose + auto-render for inline math. Mirrors
        // Obsidian Live Preview's "magic": click / arrow onto a rendered
        // `$src$` atom → it expands to source for editing; move the
        // caret away → it re-renders. Pure transactional plugin, no
        // schema changes.
        MathAutoEdit,
        // `#tag` inline highlights — pure decoration, document stays as raw
        // markdown so source mode and serialization are unaffected.
        TagDecoration,
        // `[ ]` / `[x]` at the start of any listItem renders as a clickable
        // checkbox (so numbered + task lines like `1. [ ] foo` show a real
        // tickbox in Live Preview). Same shape as TagDecoration — pure
        // visual overlay, the underlying text stays in the doc and
        // round-trips through markdown intact.
        ListTaskMarkerDecoration,
        // Continues a numbered+task list on Enter — pressing Enter inside
        // `1. [ ] foo` produces `2. [ ] ` (rather than just `2. `) so the
        // checkbox carries to the next row, matching Obsidian. Lives next
        // to ListTaskMarkerDecoration because they jointly own the
        // numbered-task-list UX.
        NumberedTaskListContinue,
        // Inline `#` markdown marker on the active heading. Matches Obsidian's
        // live-preview: when the caret sits inside a heading, the leading
        // `# ` characters appear as a faint prefix; click away and they
        // disappear (bug 72 in QA). The decoration is widget-only — the
        // doc text never contains those `#`s, so source mode and the
        // serializer stay unaffected.
        ActiveHeadingMarker,
        ShiftEnterParagraphBreak,
        // Show visible backtick markers around inline-code spans when the
        // cursor is inside them — matches real Obsidian's Live Preview
        // "reveal syntax near cursor" UX. Also pure decoration (widget),
        // so the underlying document and markdown serialization are
        // unaffected.
        InlineCodeMarkers,
        // Visible markdown delimiters (**bold**, *italic*, ~~strike~~,
        // ==highlight==) painted as widget decorations around the marked
        // text. Same pattern as InlineCodeMarkers — gives users an at-a-
        // glance indicator of which inline formatting is applied to each
        // span while the doc text + markdown serialization stay clean.
        InlineFormattingMarkers,
        // Dim the `%%` markers + italicize the inner content of inline
        // `%%comment%%` patterns so the syntax reads as syntax, not text.
        // Same decoration approach as `TagDecoration` — no document
        // mutation, source mode + serialization stay untouched.
        CommentDecoration,
        // Dim the `$` delimiters of inline `$…$` math source text (the
        // pre-render typing state + the post-Backspace decomposed state).
        // Once a math atom is rendered the `$` chars disappear anyway, so
        // this only paints text the user is actively editing.
        MathMarkers,
        // Editor → Behavior flags that affect typing in Live Preview
        // (auto-pair, smart-lists, etc). Reads the current setting via
        // `behaviorRef` so toggling in Settings takes effect immediately
        // without re-mounting the editor.
        LivePreviewBehaviors.configure({
          getOptions: () => behaviorRef.current,
        }),
        // `[[…` autocomplete popup. Routes vault items through the
        // suggestion plugin; on pick, inserts a real WikilinkNode (so the
        // existing render path takes over) and a trailing space.
        WikilinkSuggestion.configure({
          suggestion: {
            char: "[[",
            allowSpaces: true,
            startOfLine: false,
            items: ({ query }) => filterVaultItems(query),
            render: () => ({
              onStart: (props) => {
                commandRef.current = props.command;
                clientRectRef.current = props.clientRect ?? null;
                const rect = props.clientRect?.();
                setPopup({
                  open: true,
                  query: props.query,
                  items: props.items,
                  selectedIndex: 0,
                  coords: rect
                    ? { left: rect.left, top: rect.top, bottom: rect.bottom }
                    : null,
                });
              },
              onUpdate: (props) => {
                commandRef.current = props.command;
                clientRectRef.current = props.clientRect ?? null;
                const rect = props.clientRect?.();
                setPopup((prev) => {
                  const total = props.items.length + 1; // +1 for "Create"
                  return {
                    open: true,
                    query: props.query,
                    items: props.items,
                    selectedIndex: Math.min(
                      prev.selectedIndex,
                      Math.max(0, total - 1),
                    ),
                    coords: rect
                      ? { left: rect.left, top: rect.top, bottom: rect.bottom }
                      : prev.coords,
                  };
                });
              },
              onKeyDown: ({ event, view }) => {
                const state = popupRef.current;
                if (!state.open) return false;
                // User is manually completing the wikilink with `]]`. Force
                // the @tiptap/suggestion plugin to exit BEFORE the second `]`
                // lands — otherwise its tracked `range` outlives the
                // impending nodeInputRule conversion of `[[X]]` into a
                // single-position atom, and a stale offset eventually feeds
                // `doc.resolve(-2)` (PM throws "Position -2 out of range").
                if (event.key === "]") {
                  view.dispatch(
                    view.state.tr.setMeta(SuggestionPluginKey, { exit: true }),
                  );
                  const next = { ...state, open: false };
                  popupRef.current = next;
                  setPopup(next);
                  return false; // let the keystroke propagate
                }
                const showCreate = state.query.trim().length > 0;
                const total = state.items.length + (showCreate ? 1 : 0);
                if (total === 0 && event.key !== "Escape") return false;
                if (event.key === "Escape") {
                  const next = { ...state, open: false };
                  popupRef.current = next;
                  setPopup(next);
                  return true;
                }
                if (event.key === "ArrowDown") {
                  setPopup((p) => {
                    const n = { ...p, selectedIndex: (p.selectedIndex + 1) % total };
                    popupRef.current = n;
                    return n;
                  });
                  return true;
                }
                if (event.key === "ArrowUp") {
                  setPopup((p) => {
                    const n = {
                      ...p,
                      selectedIndex: (p.selectedIndex - 1 + total) % total,
                    };
                    popupRef.current = n;
                    return n;
                  });
                  return true;
                }
                if (event.key === "Enter" || event.key === "Tab") {
                  commitSelected(state.selectedIndex, state.query);
                  return true;
                }
                return false;
              },
              onExit: () => {
                commandRef.current = null;
                clientRectRef.current = null;
                setPopup((p) => ({ ...p, open: false }));
              },
            }),
            command: ({ editor: ed, range, props }) => {
              const item = props as VaultItem;
              const target = item.name;
              if (!target) return;
              // The suggestion plugin's `range` spans `[[query` — it does
              // NOT include any trailing `]`s. When the user reached the
              // popup via "Add link" (which pre-inserts `[[]]` and parks
              // the caret between) OR by typing the closing `]` themselves,
              // there are 1-2 stray `]`s sitting just past `range.to` that
              // must be consumed alongside the trigger; otherwise they
              // strand as plain text after the atom (e.g. `<atom> ]]`).
              let endPos = range.to;
              const tail = ed.state.doc.textBetween(
                endPos,
                Math.min(endPos + 2, ed.state.doc.content.size),
              );
              if (tail.startsWith("]]")) endPos += 2;
              else if (tail.startsWith("]")) endPos += 1;
              const fullRange = { from: range.from, to: endPos };
              if (useWikilinksRef.current) {
                ed.chain()
                  .focus()
                  .insertContentAt(fullRange, [
                    {
                      type: "obsidianWikilink",
                      attrs: { target, alias: null },
                    },
                    { type: "text", text: " " },
                  ])
                  .run();
                return;
              }
              // Files & Links → "Use Wikilinks" is off: insert a plain markdown
              // link so the saved file contains `[name](name.ext)` instead of
              // `[[name]]`. Extension follows the item's kind.
              const ext =
                item.kind === "canvas"
                  ? ".canvas"
                  : item.kind === "base"
                    ? ".base"
                    : ".md";
              ed.chain()
                .focus()
                .insertContentAt(fullRange, `[${target}](${target}${ext}) `)
                .run();
            },
          },
        }),
      ],
      content: value,
      onUpdate: ({ editor }) => {
        // tiptap-markdown stashes the serializer on `editor.storage.markdown`.
        const md = (editor.storage as unknown as { markdown: { getMarkdown: () => string } }).markdown.getMarkdown();
        // Un-escape stray `\[` / `\]` introduced by prosemirror-markdown's
        // text serializer. The default serializer escapes every `[`/`]`
        // in plain text to prevent the markdown round-trip from
        // accidentally producing a link — but in our schema, real links
        // (`[text](url)`) and wikilinks (`[[Name]]`) are serialized by
        // their own mark/node serializers and never go through this
        // text path, so any `\[` / `\]` we see at this point came from
        // literal characters the user typed. Source mode showed the
        // backslashes verbatim, which read as broken output. Reverting
        // them gives the user what they actually typed.
        //
        // We leave `\\` (literal backslash before a backslash) and the
        // GFM emphasis escapes (`\*`, `\_`, `` \` ``, `\~`) alone — those
        // can change parse meaning when surrounded by word boundaries,
        // and the user typically doesn't see them as confusing.
        const fixed = md.replace(/\\([[\]])/g, "$1");
        onChange(fixed);
        // Also publish the rendered plain text on EVERY update — the
        // markdown serializer drops trailing empty paragraphs so onChange
        // may not fire (pressing Enter after typed text), but the plain
        // text DOES change (`"d"` → `"d\n"`) and the status bar needs that.
        onPlainTextChangeRef.current?.(
          editor.getText({
            blockSeparator: "\n",
            textSerializers: TEXT_SERIALIZERS,
          }),
        );
      },
      editorProps: {
        attributes: {
          spellcheck: String(spellcheck),
          lang: spellcheckLang,
          dir: rtl ? "rtl" : "ltr",
          // Same marker the existing Find bar + Cut/Copy/Paste helpers look
          // for. They expect a textarea but reading `el.textContent` works
          // on the contentEditable too.
          "data-obs-editor": "true",
          class:
            "ProseMirror-obs focus:outline-none text-obs-textNormal leading-relaxed",
        },
        // Strip pasted HTML when the "Convert pasted HTML" setting is off —
        // mirrors what SourceTextarea does for plain-text paste. We can't
        // disable the extension after init, so we filter at the paste point.
        transformPastedHTML: convertPastedHtml
          ? undefined
          : (html: string) =>
              html
                .replace(/<br\s*\/?>/gi, "\n")
                .replace(/<\/p>/gi, "\n\n")
                .replace(/<[^>]+>/g, "")
                .replace(/&nbsp;/g, " ")
                .replace(/&amp;/g, "&"),
        // Cmd+V on plain text used to collapse multi-line clipboards into a
        // single jammed-up line because tiptap-markdown's `transformPastedText`
        // sends the raw string through the CommonMark parser, where single
        // `\n` is a soft break (whitespace) and tiptap's text-node
        // normalization then strips the literal newline. Promote every lone
        // `\n` to `\n\n` so each pasted line becomes its own paragraph —
        // matches Obsidian's "preserve line structure on plain paste". Bare
        // `\r\n` / `\r` line endings are normalized first so the regex
        // doesn't miss Windows clipboards. Existing `\n\n` paragraph breaks
        // are left intact by the lookbehind/lookahead.
        transformPastedText: (text: string) =>
          text
            .replace(/\r\n?/g, "\n")
            .replace(/(?<!\n)\n(?!\n)/g, "\n\n"),
        // Surface right-clicks to the parent so EditorPane's custom menu
        // can decide whether to override (only Source mode does — in Live
        // mode the browser's native menu carries spellcheck suggestions).
        handleDOMEvents: onContextMenu
          ? {
              contextmenu: (_view, event) => {
                onContextMenu(event as unknown as React.MouseEvent);
                return false;
              },
            }
          : undefined,
        // View-level Tab handler. Runs BEFORE every extension keymap, so
        // when the caret is inside a table cell we always navigate to the
        // next cell — regardless of any other extension that might claim
        // the Tab keystroke. Outside tables we return false and Tab falls
        // through to whatever else wants it (list indent / browser focus).
        // Uses the raw ProseMirror table commands so this doesn't depend
        // on the Tiptap `editor` instance being ready yet (this prop is
        // captured at useEditor() time, before `editor` resolves).
        handleKeyDown: (view, event) => {
          if (event.key !== "Tab") return false;
          if (event.altKey || event.metaKey || event.ctrlKey) return false;
          const { $head } = view.state.selection;
          let inCell = false;
          for (let d = $head.depth; d > 0; d--) {
            const name = $head.node(d).type.name;
            if (name === "tableCell" || name === "tableHeader") {
              inCell = true;
              break;
            }
          }
          if (!inCell) return false;
          const dir = event.shiftKey ? -1 : 1;
          if (goToNextCellPM(dir)(view.state, view.dispatch)) {
            event.preventDefault();
            return true;
          }
          if (event.shiftKey) {
            // No previous cell to step to — let Tab fall through.
            return false;
          }
          // At the last cell going forward: append a new row + step in.
          if (
            addRowAfterPM(view.state, (tr) => {
              const newState = view.state.apply(tr);
              view.updateState(newState);
              goToNextCellPM(1)(newState, view.dispatch);
            })
          ) {
            event.preventDefault();
            return true;
          }
          return false;
        },
      },
    });

    // Reactive DOM attributes — `useEditor` reads `editorProps.attributes`
    // ONCE at mount, so toggling spellcheck / RTL / lang from the Settings
    // modal wouldn't reach the live DOM otherwise. We sync via the element
    // directly each time the relevant settings change.
    useEffect(() => {
      const dom = editor?.view?.dom as HTMLElement | undefined;
      if (!dom) return;
      dom.setAttribute("spellcheck", String(spellcheck));
      dom.setAttribute("lang", spellcheckLang);
      dom.setAttribute("dir", rtl ? "rtl" : "ltr");
    }, [editor, spellcheck, spellcheckLang, rtl]);

    // External-content sync — only runs when the value comes from something
    // OTHER than user input (item switch, BroadcastChannel sync, etc.).
    // Without the equality guard we'd set the content on every keystroke
    // and lose the caret.
    useEffect(() => {
      if (!editor) return;
      // Apply the same `\[` / `\]` un-escape the `onUpdate` handler does
      // before saving — otherwise `current` carries the raw-serializer
      // escapes (`\[\]`) while `value` was stored without them (`[]`),
      // the equality check fails on every keystroke that contains a `[`
      // or `]`, and `setContent` resets the caret. The most visible
      // symptom: typing `[[` parks the caret outside the auto-paired
      // brackets instead of between `[[` and `]]`.
      const normalize = (s: string): string => s.replace(/\\([[\]])/g, "$1");
      const current = normalize(
        (editor.storage as unknown as { markdown: { getMarkdown: () => string } }).markdown.getMarkdown(),
      );
      if (current.trim() === value.trim()) return;
      // Defer via setTimeout(0) so the call lands AFTER React's commit phase.
      // TipTap 3's ReactNodeViewRenderer uses `flushSync` to mount node views
      // (callouts, tables) synchronously, and calling it from inside a
      // useEffect would trip "flushSync was called from inside a lifecycle
      // method". setTimeout is cancellable on cleanup so a rapid value flip
      // doesn't fire stale setContent calls.
      const id = window.setTimeout(() => {
        if (editor.isDestroyed) return;
        const latest = normalize(
          (editor.storage as unknown as { markdown: { getMarkdown: () => string } }).markdown.getMarkdown(),
        );
        if (latest.trim() === value.trim()) return;
        try {
          editor.commands.setContent(value, {
            emitUpdate: false,
            errorOnInvalidContent: false,
          });
        } catch (err) {
          // Last-ditch fallback if setContent still throws. Log and keep
          // the editor alive on its previous content.
          // eslint-disable-next-line no-console
          console.error("LivePreviewEditor: setContent failed", err);
        }
      }, 0);
      return () => window.clearTimeout(id);
    }, [value, editor]);

    useImperativeHandle(
      ref,
      (): LivePreviewEditorHandle => ({
        toggleBold: () => {
          if (!editor) return;
          if (isMathActive(editor)) {
            wrapMathSourceWithMarkers(editor, "**");
            return;
          }
          wrapOrInsertDelim(editor, "**");
        },
        toggleItalic: () => {
          if (!editor) return;
          wrapOrInsertDelim(editor, "*");
        },
        toggleStrike: () => {
          if (!editor) return;
          wrapOrInsertDelim(editor, "~~");
        },
        toggleHighlight: () => {
          if (!editor) return;
          wrapOrInsertDelim(editor, "==");
        },
        toggleInlineCode: () => {
          if (!editor) return;
          wrapOrInsertDelim(editor, "`");
        },
        clearFormatting: () => {
          if (!editor) return;
          // Inline formatting in Live mode is stored as RAW TEXT with the
          // markdown delimiters intact (see InlineFormattingMarkers' raw-
          // text converter), so `unsetAllMarks` alone leaves `**foo**` /
          // `` `foo` `` / `~~foo~~` chars in the doc and nothing visually
          // changes. We have to regex-strip the delimiters from the
          // selected text the same way the source-mode handler does.
          let { from, to } = editor.state.selection;
          const doc = editor.state.doc;

          // Expand the selection outward to absorb the SINGLE pair of
          // immediately-adjacent delimiter chars. Lets the user select
          // only what they SEE (e.g. the word inside a code pill) and
          // have Clear Formatting strip just that wrap.
          //
          // We deliberately do NOT loop — selecting the inside of a
          // nested wrap like `` **`hello`** `` and clicking Clear
          // should strip only the inner `` ` `` pair, leaving the
          // surrounding bold intact. The user can reselect and clear
          // again to peel the next layer.
          const DELIMS = ["**", "~~", "==", "`", "*"];
          for (const d of DELIMS) {
            const before = doc.textBetween(
              Math.max(0, from - d.length),
              from,
            );
            const after = doc.textBetween(
              to,
              Math.min(doc.content.size, to + d.length),
            );
            if (before === d && after === d) {
              from = Math.max(0, from - d.length);
              to = Math.min(doc.content.size, to + d.length);
              break;
            }
          }

          // Only collapse block wrappers (heading / quote / list) when
          // the selection actually covers the full content of the
          // block(s) it touches — a "select all"-ish gesture. A partial
          // in-block selection (e.g. one word inside a heading) should
          // only strip inline marks and leave the heading alone.
          let coversBlockFully = false;
          try {
            const $from = doc.resolve(from);
            const $to = doc.resolve(to);
            if ($from.depth > 0 && $to.depth > 0) {
              const firstBlockStart = $from.start($from.depth);
              const lastBlockEnd = $to.end($to.depth);
              coversBlockFully =
                from <= firstBlockStart && to >= lastBlockEnd;
            } else {
              coversBlockFully = from === 0 && to === doc.content.size;
            }
          } catch {
            coversBlockFully = false;
          }

          if (from === to) {
            if (coversBlockFully) {
              editor.chain().focus().clearNodes().unsetAllMarks().run();
            }
            return;
          }

          // Use `\n` as both block- and leaf-separator so multi-block
          // selections stripped below still split into the right number
          // of paragraphs on reinsert.
          const selectedText = doc.textBetween(from, to, "\n", "\n");
          const stripped = selectedText
            .replace(/\*\*([\s\S]+?)\*\*/g, "$1")
            .replace(/__([\s\S]+?)__/g, "$1")
            .replace(/~~([\s\S]+?)~~/g, "$1")
            .replace(/==([\s\S]+?)==/g, "$1")
            .replace(/`([\s\S]+?)`/g, "$1")
            .replace(/(?<!\*)\*([\s\S]+?)\*(?!\*)/g, "$1")
            .replace(/(?<!_)_([\s\S]+?)_(?!_)/g, "$1");

          // Build the chain conditionally — `clearNodes` only fires for
          // the "select all" / "select whole block" gesture so partial
          // selections preserve the surrounding heading.
          const chain = editor.chain().focus().setTextSelection({ from, to });
          if (coversBlockFully) chain.clearNodes();
          chain
            .unsetAllMarks()
            .deleteSelection()
            .insertContent(stripped)
            .run();
        },
        insertInlineMath: () => {
          if (!editor) return;
          // TOGGLE behavior — matches Obsidian. If the caret/selection is
          // already inside a math span, clicking Math again UNWRAPS:
          //   • Rendered atom → replace with the raw source text (so any
          //     bold/italic markdown inside it becomes visible markdown
          //     that the document can render).
          //   • Raw `$src$` text → strip the outer `$` delimiters.
          // After unwrap the remaining content (e.g. `**text**`) is plain
          // markdown — Bold's `isActive` detection picks it up on the next
          // render so the menu state stays correct.
          if (unwrapMathAtCursor(editor)) return;
          // Otherwise: insert flow.
          // Two flows:
          //   1. With a selection — replace it with a rendered math atom
          //      so the `$` markers never linger as visible text. Matches
          //      real Obsidian, which renders the math inline immediately
          //      when Format → Math is applied to a selection.
          //   2. No selection — insert literal `$$` and drop the caret
          //      between the two dollar signs. The user types their
          //      LaTeX, then hits Enter to trigger MathNode's keymap
          //      which converts the `$source$` text into a math atom.
          //      Mirrors the "type between markers" feel of inline code.
          const { from, to } = editor.state.selection;
          if (from === to) {
            editor
              .chain()
              .focus()
              .insertContent("$$")
              .command(({ tr, dispatch }) => {
                if (dispatch) {
                  const between = tr.selection.from - 1;
                  tr.setSelection(TextSelection.create(tr.doc, between));
                }
                return true;
              })
              .run();
          } else {
            const selectedText = editor.state.doc.textBetween(from, to);
            const inlineMath = editor.schema.nodes.obsidianMathInline;
            if (inlineMath && selectedText.trim().length > 0) {
              // Insert a real math atom — no `$` markers appear in the UI,
              // KaTeX renders the source immediately. Round-trips back to
              // `$selectedText$` in markdown via MathNode's serializer.
              editor
                .chain()
                .focus()
                .insertContent({
                  type: "obsidianMathInline",
                  attrs: { source: selectedText },
                })
                .run();
            } else {
              // Empty / whitespace-only selection — fall back to the old
              // "drop literal `$selection$` and let the user edit" path.
              editor
                .chain()
                .focus()
                .insertContent(`$${selectedText}$`)
                .run();
            }
          }
        },
        setHeading: (level) => {
          if (!editor) return;
          // Collapse so the heading / paragraph change only applies to the
          // caret's block. Otherwise a stale multi-block selection would
          // promote/demote every covered block — surprising when the user
          // intends just to retype the current line as a heading.
          collapseSelectionToCaret(editor);
          if (level === 0) {
            editor.chain().focus().setParagraph().run();
          } else {
            editor.chain().focus().toggleHeading({ level }).run();
          }
        },
        toggleBulletList: () => {
          if (!editor) return;
          switchListType(editor, "bullet");
        },
        toggleOrderedList: () => {
          if (!editor) return;
          switchListType(editor, "ordered");
        },
        toggleTaskList: () => {
          // Real task-list toggle via @tiptap/extension-task-list. Each
          // item gets a clickable checkbox + strikethrough styling via
          // the CSS rules in globals.css. Markdown serialization is
          // handled by tiptap-markdown's built-in support for GFM task
          // lists, so `- [ ] x` / `- [x] x` round-trip cleanly.
          if (!editor) return;
          switchListType(editor, "task");
        },
        toggleBlockquote: () => {
          if (!editor) return;
          collapseSelectionToCaret(editor);
          const before = editor.state.selection.from;
          editor.chain().focus().toggleBlockquote().run();
          // Park the caret on the SAME visual line as the new
          // blockquote indicator (`>` bar). The toggle wrapped the
          // current paragraph in a `<blockquote>`; the inner paragraph
          // is where typing should continue.
          const { doc, tr } = editor.state;
          let target: number | null = null;
          doc.descendants((node, pos) => {
            if (target !== null) return false;
            if (node.type.name !== "blockquote") return undefined;
            const nodeStart = pos;
            const nodeEnd = pos + node.nodeSize;
            if (before >= nodeStart && before <= nodeEnd) {
              // nodeStart + 2 = inside the first paragraph child of
              // the blockquote (past the blockquote open + paragraph
              // open). For non-empty content we keep the caret at the
              // start of that paragraph; the user can then arrow-right
              // through their content.
              target = nodeStart + 2;
              return false;
            }
            return undefined;
          });
          if (target !== null) {
            // Dispatch the selection update directly so no chain step
            // (e.g. focus()) can override the position we just set.
            const sel = TextSelection.create(tr.doc, target);
            editor.view.dispatch(tr.setSelection(sel).scrollIntoView());
            editor.view.focus();
          }
        },
        insertHorizontalRule: () =>
          editor?.chain().focus().setHorizontalRule().run(),
        toggleCodeBlock: () => {
          if (!editor) return;
          collapseSelectionToCaret(editor);
          // TipTap's toggleCodeBlock converts the current block to a
          // codeBlock and leaves the caret inside the `<code>` content
          // area. The CSS `::before` / `::after` on `.ProseMirror-obs pre`
          // paint the visible `` ``` `` markers above/below, so the
          // caret ends up visually BETWEEN them — matching Obsidian.
          editor.chain().focus().toggleCodeBlock().run();
        },
        insertLink: (url) => {
          // StarterKit's `link` is part of the default but inactive unless
          // configured. Until we add @tiptap/extension-link, fall back to
          // typing a markdown-style link inline.
          if (!editor) return;
          const { from, to } = editor.state.selection;
          const slice = editor.state.doc.textBetween(from, to, "\n");
          editor
            .chain()
            .focus()
            .insertContent(`[${slice || "text"}](${url || "https://"})`)
            .run();
        },
        insertExternalLink: () => {
          if (!editor) return;
          const { from, to } = editor.state.selection;
          const slice = editor.state.doc.textBetween(from, to, "\n");
          const inserted = `[${slice}]()`;
          // `tr.insertText` keeps the link as plain markdown (no Link mark),
          // which round-trips through tiptap-markdown unchanged. Calling
          // setTextSelection afterwards positions the caret between the two
          // parens so the user can type the URL straight away.
          const tr = editor.state.tr.insertText(inserted, from, to);
          const caret = from + inserted.length - 1;
          tr.setSelection(TextSelection.create(tr.doc, caret));
          editor.view.dispatch(tr);
          editor.view.focus();
        },
        insertInternalLink: () => {
          if (!editor) return;
          const { from, to } = editor.state.selection;
          const slice = editor.state.doc.textBetween(from, to, "\n");
          const inserted = `[[${slice}]]`;
          const tr = editor.state.tr.insertText(inserted, from, to);
          // Caret lands between the two close brackets: `[[selection|]]`
          // (or `[[|]]` when no selection). That feeds the next keystroke
          // straight into the wikilink-autocomplete suggestion popup.
          const caret = from + inserted.length - 2;
          tr.setSelection(TextSelection.create(tr.doc, caret));
          editor.view.dispatch(tr);
          editor.view.focus();
        },
        setSelectionAtCoords: (clientX, clientY) => {
          if (!editor) return;
          const coords = editor.view.posAtCoords({
            left: clientX,
            top: clientY,
          });
          if (!coords) return;
          // `setTextSelection` is a no-op outside the doc bounds; clamp by
          // resolving the position first so a click on padding still lands
          // on the nearest valid text position.
          const $pos = editor.state.doc.resolve(coords.pos);
          editor.commands.setTextSelection($pos.pos);
        },
        focus: () => editor?.chain().focus().run(),
        selectAll: () => editor?.chain().focus().selectAll().run(),
        getSelection: () => {
          if (!editor) return "";
          const { from, to } = editor.state.selection;
          return editor.state.doc.textBetween(from, to, "\n");
        },
        getPlainText: () => {
          if (!editor) return "";
          return editor.getText({
            blockSeparator: "\n",
            textSerializers: TEXT_SERIALIZERS,
          });
        },
        insertTable: (rows, cols) => {
          if (!editor) return;
          editor
            .chain()
            .focus()
            .insertTable({ rows, cols, withHeaderRow: false })
            .run();
        },
        getTableContext: () => getTableContext(editor),
        insertMarkdown: (markdown) => {
          if (!editor) return;
          // Append at document end so multiple "Insert template" calls
          // each create a sibling top-level block (instead of nesting
          // inside whatever node the caret happened to sit in).
          //
          // Must use `insertContent` (not `insertContentAt`) — only the
          // former is patched by tiptap-markdown to parse the string as
          // markdown; the latter treats the string as HTML and would
          // leave text like `![[X.base]]` as literal characters instead
          // of converting it to the embed atom node.
          //
          // `focus("end")` moves the caret to the document end AND
          // focuses the editor in one shot, so the subsequent
          // `insertContent` lands at the new end.
          editor.chain().focus("end").insertContent(markdown).run();
        },
        insertText: (text, caretOffset) => {
          if (!editor) return;
          // Use ProseMirror's primitive `tr.insertText` rather than
          // `insertContentAt`: the latter routes the string through
          // tiptap-markdown's parser, so a multi-line markdown blob (e.g. the
          // Insert > Table snippet `| col | col |\n|---|---|\n...`) gets
          // interpreted as block nodes and rejected by the schema whenever
          // the caret sits inside a node that doesn't accept blocks (table
          // cells, list items, blockquotes). `tr.insertText` inserts raw
          // text only — the markdown survives as plain text the same way it
          // did before the Table extension was registered.
          const { from, to } = editor.state.selection;
          let tr = editor.state.tr.insertText(text, from, to);
          if (typeof caretOffset === "number") {
            // Reposition the caret `caretOffset` characters into the
            // inserted range. Used for `[[]]` style wikilinks where the
            // caret has to land between the braces.
            const selPos = from + caretOffset;
            tr = tr.setSelection(TextSelection.create(tr.doc, selPos));
          }
          editor.view.dispatch(tr);
          editor.view.focus();
        },
        wrap: (open, close) => {
          if (!editor) return;
          const { from, to } = editor.state.selection;
          const inner = editor.state.doc.textBetween(from, to, "\n");
          const tr = editor.state.tr.insertText(open + inner + close, from, to);
          const innerStart = from + open.length;
          const innerEnd = innerStart + inner.length;
          tr.setSelection(TextSelection.create(tr.doc, innerStart, innerEnd));
          editor.view.dispatch(tr);
          editor.view.focus();
        },
        getHeadingAtClick: (clientX, clientY) => {
          if (!editor) return null;
          const coords = editor.view.posAtCoords({ left: clientX, top: clientY });
          if (!coords) return null;
          const $pos = editor.state.doc.resolve(coords.pos);
          const node = $pos.parent;
          if (node.type.name !== "heading") return null;
          const level = Number(node.attrs.level) || 1;
          const blockStart = coords.pos - $pos.parentOffset;
          const blockEnd = blockStart + node.content.size;
          return {
            level,
            text: node.textContent,
            replace: (next: string) => {
              editor
                .chain()
                .focus()
                .insertContentAt({ from: blockStart, to: blockEnd }, next)
                .run();
            },
          };
        },
        getWordAtClick: (clientX, clientY) => {
          if (!editor) return null;
          // ProseMirror gives us the document position under a viewport
          // coordinate, then `nodeAt` resolves the text node at that
          // position so we can read its plain-text contents and walk
          // outward to find word boundaries.
          const coords = editor.view.posAtCoords({ left: clientX, top: clientY });
          if (!coords) return null;
          const $pos = editor.state.doc.resolve(coords.pos);
          const node = $pos.parent;
          // Cap walking to the surrounding text-block boundary so we
          // don't bleed across paragraphs.
          const blockStart = coords.pos - $pos.parentOffset;
          const blockEnd = blockStart + node.content.size;
          const text = editor.state.doc.textBetween(blockStart, blockEnd, "\n");
          const within = coords.pos - blockStart;
          const WORD_CHAR = /[\p{L}\p{N}'-]/u;
          let s = within;
          while (s > 0 && WORD_CHAR.test(text[s - 1])) s--;
          let e = within;
          while (e < text.length && WORD_CHAR.test(text[e])) e++;
          if (s === e) return null;
          const word = text.slice(s, e);
          if (!/[\p{L}]/u.test(word)) return null;
          const docFrom = blockStart + s;
          const docTo = blockStart + e;
          return {
            word,
            replace: (next: string) => {
              editor
                .chain()
                .focus()
                .insertContentAt({ from: docFrom, to: docTo }, next)
                .run();
            },
          };
        },
        isMarkActive: (mark: string) => isMarkActive(editor, mark),
        isMathActive: () => isMathActive(editor),
      }),
      [editor],
    );

    const showGutter = lineNumbers || foldHeading || foldIndent;

    return (
      <div
        className={`flex-1 min-h-0 relative ${
          readableLineLength ? "max-w-[760px] mx-auto w-full" : "w-full"
        } ${showGutter ? "pl-16 pr-12" : "px-12"} pt-14 pb-20`}
        style={{
          fontSize: `${fontSize}px`,
          // The indent-guide gradient mirrors source mode — only painted
          // when the user actually enabled it. Anchored to the editor body
          // so it tracks the contentEditable's full height.
          ...(indentationGuides
            ? {
                backgroundImage:
                  "linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px)",
                backgroundSize: `${indentVisualWidth}ch 100%`,
                backgroundRepeat: "repeat",
                // Shift the gradient one indent-stop right so the first
                // guide doesn't sit on the gutter / left padding edge.
                backgroundPositionX: showGutter
                  ? `calc(4rem + ${indentVisualWidth}ch)`
                  : `calc(3rem + ${indentVisualWidth}ch)`,
              }
            : null),
        }}
        data-obs-rtl={rtl ? "true" : undefined}
      >
        {inlineTitle ? (
          <EditableHeading
            value={displayName}
            onCommit={(next) => onTitleCommit?.(next)}
            className="text-[34px] leading-tight font-extrabold text-obs-textNormal tracking-tight mb-6 outline-none cursor-text"
          />
        ) : null}
        {showGutter ? (
          <LivePreviewGutter
            editor={editor}
            fontSize={fontSize}
            lineNumbers={lineNumbers}
            foldHeading={foldHeading}
            foldIndent={foldIndent}
            foldedBlocks={foldedBlocks}
            // External `value` changes (note switch, mode flip,
            // setContent with emitUpdate:false) don't fire the editor's
            // "update" event, so the gutter needs an explicit signal to
            // re-measure. Without this, switching to a freshly created
            // empty note inherits the previous note's row count and
            // shows a stale "1, 2, 3, …" gutter under no content.
            contentKey={value}
            onToggleFold={(idx) =>
              setFoldedBlocks((prev) => {
                const next = new Set(prev);
                if (next.has(idx)) next.delete(idx);
                else next.add(idx);
                return next;
              })
            }
          />
        ) : null}
        <EditorContent editor={editor} />
        <WikilinkAutocompletePopup
          open={popup.open}
          coords={popup.coords}
          items={popup.items}
          showCreateOption={popup.query.trim().length > 0}
          query={popup.query}
          selectedIndex={popup.selectedIndex}
          onSelect={(i) => commitSelected(i, popup.query)}
          onHover={(i) => setPopup((p) => ({ ...p, selectedIndex: i }))}
        />
      </div>
    );
  },
);

/**
 * Floating gutter column for the Live Preview editor. Mirrors the source
 * mode gutter: numbered rows + clickable chevrons at heading / indented
 * blocks. Positions are measured via `getBoundingClientRect` against each
 * top-level block in the contentEditable, then absolutely positioned so the
 * chevrons line up with their owning block without disturbing layout.
 *
 * We re-measure on every editor transaction (`editor.on('update')`) so
 * adding/removing blocks keeps the gutter in sync. The measurement happens
 * after the layout commits via `requestAnimationFrame` to avoid reading a
 * stale rect from the previous render.
 */
interface LivePreviewGutterProps {
  editor: Editor | null;
  /** Editor body font-size in px — gutter digits use this so their
   *  line-box matches the body text and the digit baseline aligns with
   *  each block's first text line, mirroring Source mode's gutter. */
  fontSize: number;
  lineNumbers: boolean;
  foldHeading: boolean;
  foldIndent: boolean;
  foldedBlocks: Set<number>;
  /** External signal that the editor doc has changed via setContent
   *  (which fires with `emitUpdate: false` so the editor's "update" event
   *  doesn't bubble out). Without this, switching to a new note inherits
   *  the previous note's measured row count until the user clicks into
   *  the editor and triggers a selectionUpdate. */
  contentKey?: string;
  onToggleFold: (blockIndex: number) => void;
}

function LivePreviewGutter({
  editor,
  fontSize,
  lineNumbers,
  foldHeading,
  foldIndent,
  foldedBlocks,
  contentKey,
  onToggleFold,
}: LivePreviewGutterProps) {
  const [rows, setRows] = useState<
    Array<{ top: number; index: number; foldable: boolean; folded: boolean }>
  >([]);
  // Ref on the gutter root so we can measure block positions relative to
  // the same containing block the gutter is absolutely positioned in.
  // Without this, the previous code used `dom.parentElement` (TipTap's
  // EditorContent wrapper) as the reference, but that wrapper sits BELOW
  // any inline title / properties pane — so every measured `top` was
  // short by the title's height, and the digits rendered well above the
  // lines they were meant to label.
  const gutterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!editor) return;
    let raf = 0;
    let delayed = 0;
    const measure = () => {
      const dom = editor.view.dom as HTMLElement;
      // The outer wrapper IS the gutter's parent (LivePreviewEditor
      // renders both as siblings). Measuring against it puts row offsets
      // and the gutter container in the same coord space.
      const wrapper = gutterRef.current?.parentElement;
      if (!wrapper) return;
      const containerRect = wrapper.getBoundingClientRect();
      const out: Array<{
        top: number;
        index: number;
        foldable: boolean;
        folded: boolean;
      }> = [];
      let blockIndex = 0;
      Array.from(dom.children).forEach((child) => {
        const el = child as HTMLElement;
        const rect = el.getBoundingClientRect();
        const top = rect.top - containerRect.top;
        const tag = el.tagName.toLowerCase();
        const isHeading = /^h[1-6]$/.test(tag);
        // Indent fold candidates: list-likes whose siblings nest deeper.
        const isIndentRoot = (tag === "ul" || tag === "ol") && foldIndent;
        const foldable = (foldHeading && isHeading) || isIndentRoot;
        const folded = foldedBlocks.has(blockIndex);
        out.push({ top, index: blockIndex, foldable, folded });
        blockIndex++;
      });
      setRows(out);
    };
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };
    // Clear stale rows IMMEDIATELY so the previous note's gutter doesn't
    // paint over the new (often empty) doc during the transition. The
    // value-sync effect in LivePreviewEditor calls setContent via
    // setTimeout(0), so the next rAF would otherwise measure the OLD DOM
    // (before setContent runs) and write the stale row count back in.
    setRows([]);
    schedule();
    // Re-measure once the macrotask queue drains — by then the setContent
    // setTimeout(0) has run and the editor's DOM reflects the new doc.
    // Without this second pass the gutter would keep the cleared/empty
    // state until the user clicks in (selectionUpdate triggers a
    // re-measure manually).
    delayed = window.setTimeout(schedule, 32);
    editor.on("update", schedule);
    editor.on("selectionUpdate", schedule);
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(delayed);
      editor.off("update", schedule);
      editor.off("selectionUpdate", schedule);
      window.removeEventListener("resize", schedule);
    };
    // `contentKey` is intentionally a dep: setContent with `emitUpdate:
    // false` (see the value-sync effect in LivePreviewEditor) suppresses
    // the editor's "update" event on note switch, so without re-running
    // this effect on contentKey change the gutter would keep showing the
    // previous note's row count over the new (often empty) doc.
  }, [editor, foldHeading, foldIndent, foldedBlocks, contentKey]);

  // Hide / show the actual block content by toggling `display:none` on the
  // sibling that follows a folded heading. Done as a side-effect so the
  // gutter chevron stays the source of truth.
  useEffect(() => {
    if (!editor) return;
    const dom = editor.view.dom as HTMLElement;
    const children = Array.from(dom.children) as HTMLElement[];
    children.forEach((el) => {
      el.style.display = "";
      // Also reset child rows for list blocks so a previously-folded list
      // becomes fully visible after the user un-folds it (the indent-fold
      // branch below hides individual list items).
      const tag = el.tagName.toLowerCase();
      if (tag === "ul" || tag === "ol") {
        (Array.from(el.children) as HTMLElement[]).forEach((li) => {
          li.style.display = "";
        });
      }
    });
    foldedBlocks.forEach((idx) => {
      const root = children[idx];
      if (!root) return;
      const rootTag = root.tagName.toLowerCase();
      const headingMatch = /^h([1-6])$/.exec(rootTag);
      if (headingMatch) {
        const level = Number(headingMatch[1]);
        for (let j = idx + 1; j < children.length; j++) {
          const sib = children[j];
          const sibMatch = /^h([1-6])$/.exec(sib.tagName.toLowerCase());
          if (sibMatch && Number(sibMatch[1]) <= level) break;
          sib.style.display = "none";
        }
      } else if (rootTag === "ul" || rootTag === "ol") {
        // Indent fold: hide every list item past the first so the parent /
        // first item stays visible. Mirrors Obsidian's "collapse list"
        // affordance — the chevron flips and only the first row remains.
        const listItems = Array.from(root.children) as HTMLElement[];
        listItems.forEach((li, i) => {
          li.style.display = i === 0 ? "" : "none";
        });
      }
    });
  }, [editor, foldedBlocks, rows]);

  if (!editor) return null;

  // Match Source mode's gutter rhythm: digits inherit the body fontSize
  // and use the same 1.7 line-height. That way the digit's line-box has
  // the same vertical extents as one line of body text, so anchoring each
  // row to its block's measured `top` lands the digit on the same
  // baseline as the block's first text line — no per-block heuristics
  // needed for headings vs paragraphs.
  return (
    <div
      ref={gutterRef}
      aria-hidden
      // `top-0`, not `top-14`. `row.top` is measured against the outer
      // wrapper (which already accounts for the wrapper's `pt-14` and the
      // inline title above the editor), so the gutter container needs to
      // start at that same wrapper origin. Any non-zero offset here would
      // stack on top of every row's measured Y and the digits would
      // render below the lines they label.
      className="absolute left-0 top-0 w-12 select-none text-obs-textFaint font-sans tabular-nums leading-[1.7]"
      style={{ minHeight: "100%", fontSize: `${fontSize}px` }}
    >
      {rows.map((row) => (
        <div
          key={row.index}
          // `group` enables `group-hover:` on the fold button so the
          // chevron stays out of the way until the user actually points at
          // the gutter row — matches Obsidian's fold affordance, which
          // only paints when the heading is hovered or already collapsed
          // (bug 73 in QA flagged the always-visible arrow).
          className="group absolute right-2 flex items-center gap-1 justify-end leading-[1.7]"
          style={{ top: row.top }}
        >
          {row.foldable ? (
            <button
              type="button"
              onClick={() => onToggleFold(row.index)}
              aria-label={row.folded ? "Unfold" : "Fold"}
              title={row.folded ? "Unfold" : "Fold"}
              className={`w-3 h-3 flex items-center justify-center text-obs-textFaint hover:text-obs-textNormal pointer-events-auto transition-opacity ${
                row.folded
                  ? "opacity-100"
                  : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              }`}
            >
              {row.folded ? (
                <ChevronRightGlyph />
              ) : (
                <ChevronDownGlyph />
              )}
            </button>
          ) : (
            <span className="w-3 h-3" />
          )}
          {lineNumbers ? <span>{row.index + 1}</span> : null}
        </div>
      ))}
    </div>
  );
}

// Tiny inline SVG chevrons — avoid bringing in lucide-react here because
// EditorPane already owns this dep and the live editor file should stay
// focused on TipTap concerns.
function ChevronDownGlyph() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}
function ChevronRightGlyph() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
      <polyline points="9 6 15 12 9 18" />
    </svg>
  );
}

/**
 * Lightweight check: does the running editor instance currently have the
 * given mark active? Useful for menu items that want a "checked" indicator
 * when the cursor sits inside e.g. bold text.
 */
export function isMarkActive(editor: Editor | null, mark: string): boolean {
  if (!editor) return false;
  return editor.isActive(mark);
}

/**
 * If the math source matches a recognized markdown wrapper (`**bold**`,
 * `*italic*`, `` `code` ``), build a Text node with the corresponding mark
 * applied so post-unwrap detection (`isMarkActive("bold")`) immediately
 * sees the format and the menu reflects it. Falls back to plain text.
 */
function buildUnwrappedTextNode(
  editor: Editor,
  source: string,
): import("@tiptap/pm/model").Node | null {
  if (!source) return null;
  const { schema } = editor.state;
  // Walk recognized wrappers in priority order so `***x***` falls through
  // as plain text (no nested mark support here — keep it simple, match
  // only single-level wrappers which is the common Math+Bold case).
  const boldMatch = source.match(/^\*\*([\s\S]+)\*\*$/);
  if (boldMatch && schema.marks.bold) {
    return schema.text(boldMatch[1], [schema.marks.bold.create()]);
  }
  const italicMatch =
    source.match(/^\*([^*][\s\S]*?)\*$/) ||
    source.match(/^_([^_][\s\S]*?)_$/);
  if (italicMatch && schema.marks.italic) {
    return schema.text(italicMatch[1], [schema.marks.italic.create()]);
  }
  const codeMatch = source.match(/^`([\s\S]+)`$/);
  if (codeMatch && schema.marks.code) {
    return schema.text(codeMatch[1], [schema.marks.code.create()]);
  }
  return schema.text(source);
}

/**
 * Wrap (or un-wrap when already present) the math source with a markdown
 * marker pair (e.g. `**` for bold, `*` for italic, `` ` `` for code). Used
 * by toggleBold / toggleItalic / toggleCode when the caret sits inside
 * math — Obsidian inserts the literal markers into the math source rather
 * than applying an editor mark, so the round-trip preserves the user's
 * intent in the markdown.
 *
 * Atom case: the atom's `source` attr is rewritten in place.
 * Raw `$src$` text case: the `$src$` slice is rewritten with markers
 * inserted around the inner content.
 */
function wrapMathSourceWithMarkers(editor: Editor, marker: string): void {
  const { state, schema } = editor;
  const { selection } = state;
  const inlineMath = schema.nodes.obsidianMathInline;

  const rewriteSource = (source: string): string => {
    const open = marker;
    const close = marker;
    if (source.startsWith(open) && source.endsWith(close) && source.length >= open.length + close.length) {
      return source.slice(open.length, source.length - close.length);
    }
    return `${open}${source}${close}`;
  };

  // Atom — rewrite the source attribute.
  if (inlineMath && editor.isActive("obsidianMathInline")) {
    let nodeFrom = -1;
    let nodeTo = -1;
    let source = "";
    state.doc.nodesBetween(selection.from, selection.to + 1, (node, pos) => {
      if (node.type === inlineMath) {
        nodeFrom = pos;
        nodeTo = pos + node.nodeSize;
        source = (node.attrs.source as string) ?? "";
        return false;
      }
      return true;
    });
    if (nodeFrom < 0 && selection.empty && selection.from > 0) {
      const $pos = state.doc.resolve(selection.from);
      const nodeBefore = $pos.nodeBefore;
      if (nodeBefore && nodeBefore.type === inlineMath) {
        nodeTo = selection.from;
        nodeFrom = nodeTo - nodeBefore.nodeSize;
        source = (nodeBefore.attrs.source as string) ?? "";
      }
    }
    if (nodeFrom >= 0) {
      const next = inlineMath.create({ source: rewriteSource(source) });
      editor.view.dispatch(state.tr.replaceWith(nodeFrom, nodeTo, next));
    }
    return;
  }

  // Raw `$src$` text — find the pair around the caret, rewrite the slice.
  const $pos = state.doc.resolve(selection.from);
  const parent = $pos.parent;
  if (!parent.isTextblock) return;
  const text = parent.textContent;
  const blockStart = selection.from - $pos.parentOffset;
  const caret = $pos.parentOffset;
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
    const next = `$${rewriteSource(inner)}$`;
    const from = blockStart + openIdx;
    const to = blockStart + closeIdx + 1;
    editor.view.dispatch(state.tr.replaceWith(from, to, schema.text(next)));
    return;
  }
}

/**
 * Toggle-off path for the Math menu. If the caret/selection is inside a
 * math span (rendered atom OR raw `$src$` text), removes the math wrapping
 * in-place and returns `true`. Otherwise returns `false` so the caller
 * can fall through to the insert path.
 */
export function unwrapMathAtCursor(editor: Editor | null): boolean {
  if (!editor) return false;
  const { state } = editor;
  const { selection, schema } = state;
  const inlineMath = schema.nodes.obsidianMathInline;

  // Case 1: rendered atom — selection is on it (or `isActive` reports yes).
  if (inlineMath && editor.isActive("obsidianMathInline")) {
    // Find the math node at/around the selection.
    let nodeFrom = -1;
    let nodeTo = -1;
    let source = "";
    state.doc.nodesBetween(selection.from, selection.to + 1, (node, pos) => {
      if (node.type === inlineMath) {
        nodeFrom = pos;
        nodeTo = pos + node.nodeSize;
        source = (node.attrs.source as string) ?? "";
        return false;
      }
      return true;
    });
    // Fallback: check immediately before the caret too (selection at the
    // right edge of the atom puts the resolved position AFTER it).
    if (nodeFrom < 0 && selection.empty && selection.from > 0) {
      const $pos = state.doc.resolve(selection.from);
      const nodeBefore = $pos.nodeBefore;
      if (nodeBefore && nodeBefore.type === inlineMath) {
        nodeTo = selection.from;
        nodeFrom = nodeTo - nodeBefore.nodeSize;
        source = (nodeBefore.attrs.source as string) ?? "";
      }
    }
    if (nodeFrom >= 0 && source.length > 0) {
      const textNode = buildUnwrappedTextNode(editor, source);
      if (!textNode) return false;
      const tr = state.tr.replaceWith(nodeFrom, nodeTo, textNode);
      editor.view.dispatch(tr);
      return true;
    }
    if (nodeFrom >= 0) {
      // Empty-source atom — just delete it.
      const tr = state.tr.delete(nodeFrom, nodeTo);
      editor.view.dispatch(tr);
      return true;
    }
  }

  // Case 2: raw `$src$` text in the current block.
  const $pos = state.doc.resolve(selection.from);
  const parent = $pos.parent;
  if (!parent.isTextblock) return false;
  const text = parent.textContent;
  const blockStart = selection.from - $pos.parentOffset;
  const caret = $pos.parentOffset;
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
    const from = blockStart + openIdx;
    const to = blockStart + closeIdx + 1;
    // Replace `$src$` with just `src` (applying any recognized inline
    // mark so the menu state reflects the unwrapped formatting). Empty
    // src → delete the whole `$$` span.
    if (inner.length === 0) {
      editor.view.dispatch(state.tr.delete(from, to));
      return true;
    }
    const textNode = buildUnwrappedTextNode(editor, inner);
    if (!textNode) return false;
    editor.view.dispatch(state.tr.replaceWith(from, to, textNode));
    return true;
  }
  return false;
}

/**
 * True when the caret/selection is inside an inline-math span — either a
 * rendered `obsidianMathInline` atom or a raw `$src$` text pattern that
 * `MathAutoEdit` is about to render.
 *
 * The raw-text check looks at the current block: find unescaped `$`
 * positions, pair them as open/close, and return true if the caret falls
 * inside (or immediately after the closing `$` of) any pair on the same
 * line. Mirrors `MathNode`'s Enter-handler detection logic.
 */
export function isMathActive(editor: Editor | null): boolean {
  if (!editor) return false;
  // Rendered atom — selection is on or inside the math node.
  if (editor.isActive("obsidianMathInline")) return true;
  // Raw `$src$` text — scan the current block around the caret.
  const { state } = editor;
  const { selection } = state;
  const $pos = state.doc.resolve(selection.from);
  const parent = $pos.parent;
  if (!parent.isTextblock) return false;
  const text = parent.textContent;
  const caret = $pos.parentOffset;
  const dollars: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text.charAt(i) !== "$") continue;
    if (i > 0 && text.charAt(i - 1) === "\\") continue;
    dollars.push(i);
  }
  for (let p = 0; p + 1 < dollars.length; p += 2) {
    const openIdx = dollars[p];
    const closeIdx = dollars[p + 1];
    // Caret strictly inside the inner content, or right after the closer.
    if (caret >= openIdx + 1 && caret <= closeIdx + 1) return true;
  }
  return false;
}
