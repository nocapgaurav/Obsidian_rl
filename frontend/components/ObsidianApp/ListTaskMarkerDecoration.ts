"use client";

// TipTap extension that turns `[ ]` / `[x]` text at the start of any
// `listItem`'s first paragraph into an inline checkbox visual. Pairs with
// the Numbered+Task exception in `switchListType` (LivePreviewEditor.tsx),
// which inserts the literal `[ ] ` text — without this decoration, the user
// would just see the bare characters in Live Preview.
//
// Why decorations + widget instead of a custom node:
//   - `[ ]` / `[x]` lives as plain text in the doc, so the markdown source
//     (`1. [ ] foo`) round-trips identically through tiptap-markdown's
//     ordered-list serializer. No schema or serializer changes required.
//   - The widget is a real `<button>`; clicking it toggles the underlying
//     `[ ]` ↔ `[x]` text via a single transaction. The click is wired in
//     two ways for robustness: a direct DOM click listener on the widget
//     (most reliable), plus a `handleClick` prop on the plugin (fallback
//     for environments where the DOM listener doesn't fire).
//   - A second `Decoration.inline` hides the literal characters by way of
//     a CSS class (`obs-task-marker-hidden`, defined in globals.css). The
//     class uses zero-size styles + `pointer-events: none`, so the
//     characters stay in the DOM (good for caret positioning + markdown
//     round-trips) but never receive clicks or render visually.

import { Extension } from "@tiptap/react";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

// `[ ]` or `[x]` at the very start of the listItem's first paragraph —
// trailing space is OPTIONAL (the toggler always emits it, but a user
// who deletes the space, or hits Enter on an empty `[ ]` line, would
// otherwise lose the checkbox painting). Case-insensitive on x to match
// GFM. The `markerEnd` math below always consumes exactly 3 chars (`[?]`)
// regardless of what follows.
const MARKER_RE = /^\[([ xX])\]/;

// Run the underlying replaceWith + selection nudge given a marker doc
// position. Shared by both the DOM click listener and the plugin's
// `handleClick` fallback so either entry point produces identical
// behaviour.
function toggleMarkerAt(view: EditorView, markerPos: number): boolean {
  const docSize = view.state.doc.content.size;
  if (markerPos + 3 > docSize) return false;
  const current = view.state.doc.textBetween(markerPos, markerPos + 3);
  if (current !== "[ ]" && current !== "[x]" && current !== "[X]") {
    return false;
  }
  const next = current === "[ ]" ? "[x]" : "[ ]";
  const tr = view.state.tr.replaceWith(
    markerPos,
    markerPos + 3,
    view.state.schema.text(next),
  );
  // If the caret was inside or before the marker, park it just past so
  // the next keystroke produces text to the RIGHT of the checkbox.
  const selFrom = view.state.selection.from;
  if (selFrom <= markerPos + 3) {
    tr.setSelection(TextSelection.create(tr.doc, markerPos + 3));
  }
  view.dispatch(tr);
  return true;
}

function buildDecorations(
  doc: ProseMirrorNode,
  view: EditorView | null,
): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== "listItem") return;
    const para = node.firstChild;
    if (!para || !para.isTextblock) return;
    const m = para.textContent.match(MARKER_RE);
    if (!m) return;
    // Inside-listItem positions:
    //   pos                → before the listItem node itself
    //   pos + 1            → before the paragraph node
    //   pos + 2            → first text position inside the paragraph
    const markerStart = pos + 2;
    const markerEnd = markerStart + 3; // exactly `[?]`
    const checked = m[1] !== " ";

    // Widget: a real checkbox button placed just before the literal
    // brackets. `side: -1` keeps the cursor at `markerStart` AFTER the
    // widget so the caret can still land on the original text position.
    const widget = document.createElement("button");
    widget.type = "button";
    widget.tabIndex = -1;
    widget.setAttribute("aria-label", checked ? "Uncheck task" : "Check task");
    widget.setAttribute("aria-checked", String(checked));
    widget.setAttribute("data-obs-task-marker", "true");
    widget.setAttribute("data-obs-task-pos", String(markerStart));
    widget.setAttribute("contenteditable", "false");
    widget.className = checked
      ? "obs-task-checkbox obs-task-checkbox--checked"
      : "obs-task-checkbox";

    // Direct DOM click listener — most reliable path because PM's own
    // `handleClick` can be flaky when the click lands on a widget that
    // sits inside a contentEditable. We do the toggle here and then
    // stopPropagation so PM doesn't ALSO try to handle it. View is
    // captured via the `view()` lifecycle hook below — guard against
    // null in case a paint races mount/unmount.
    widget.addEventListener("click", (e) => {
      if (!view) return;
      e.preventDefault();
      e.stopPropagation();
      toggleMarkerAt(view, markerStart);
    });

    decorations.push(
      Decoration.widget(markerStart, widget, {
        side: -1,
        ignoreSelection: true,
      }),
    );

    // Zero-size the literal `[ ]`/`[x]` text via CSS.
    decorations.push(
      Decoration.inline(markerStart, markerEnd, {
        class: "obs-task-marker-hidden",
      }),
    );
  });
  return DecorationSet.create(doc, decorations);
}

const pluginKey = new PluginKey<DecorationSet>("obsidianListTaskMarker");

export const ListTaskMarkerDecoration = Extension.create({
  name: "obsidianListTaskMarker",

  addProseMirrorPlugins() {
    // Captured by the plugin's view() lifecycle so buildDecorations can
    // close over it when wiring up widget click handlers. Initialised to
    // null and populated on the first view mount.
    let currentView: EditorView | null = null;
    return [
      new Plugin<DecorationSet>({
        key: pluginKey,
        view(editorView) {
          currentView = editorView;
          return {
            destroy() {
              currentView = null;
            },
          };
        },
        state: {
          init: (_config, { doc }) => buildDecorations(doc, currentView),
          apply: (tr, oldSet) =>
            tr.docChanged ? buildDecorations(tr.doc, currentView) : oldSet,
        },
        props: {
          decorations(state) {
            return pluginKey.getState(state) ?? null;
          },
          // Suppress the browser's default mousedown handling ONLY when
          // the click landed on a checkbox widget — keeps the editor
          // caret from snapping to the widget's anchor coords (which can
          // resolve to the next line). The click event still fires so
          // our DOM click listener (or this `handleClick` below) runs.
          handleDOMEvents: {
            mousedown(_view, event) {
              const target = event.target as HTMLElement | null;
              if (target?.closest("[data-obs-task-marker]")) {
                event.preventDefault();
                return false;
              }
              return false;
            },
          },
          // Fallback path — fires if the DOM click listener didn't bind
          // for some reason. Same toggle logic via the shared helper.
          handleClick(view, _pos, event) {
            const target = event.target as HTMLElement | null;
            const btn = target?.closest(
              "[data-obs-task-marker]",
            ) as HTMLElement | null;
            if (!btn) return false;
            const markerPosAttr = btn.getAttribute("data-obs-task-pos");
            if (markerPosAttr == null) return false;
            const markerPos = Number(markerPosAttr);
            if (!Number.isFinite(markerPos)) return false;
            return toggleMarkerAt(view, markerPos);
          },
        },
      }),
    ];
  },
});
