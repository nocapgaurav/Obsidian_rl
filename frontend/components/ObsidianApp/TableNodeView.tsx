"use client";

import type React from "react";
import { GripHorizontal, GripVertical, Plus } from "lucide-react";
import { Fragment } from "@tiptap/pm/model";
import {
  NodeViewContent,
  NodeViewWrapper,
  type NodeViewProps,
} from "@tiptap/react";

const COL_MIME = "application/x-obs-table-col";
const ROW_MIME = "application/x-obs-table-row";

/**
 * React node view for TipTap tables. The default Table extension renders a
 * plain `<table>`; we wrap it in a relative container that paints
 * Obsidian-style hover affordances around the edges:
 *
 *   • Top strip — one drag handle per column. Drag a handle onto another
 *     column's handle to swap those columns.
 *   • Left strip — one drag handle per row. Drag onto another row's handle
 *     to swap those rows.
 *   • Right + button — append a column at the rightmost position.
 *   • Bottom + button — append a row at the bottom.
 *
 * The wrapper reserves padding on all four sides so the affordances sit
 * INSIDE the hover region — otherwise the cursor leaves the wrapper as soon
 * as it moves toward a handle, `:hover` drops, and the affordance hides
 * before the user can click or drop on it.
 *
 * Why `table-layout: fixed`: it makes every column equal width by default.
 * The top strip uses `display: flex; > * { flex: 1 }` so the N handles fall
 * exactly above the N columns without needing JS to measure cell widths.
 */
export function TableNodeView({ editor, getPos, node }: NodeViewProps) {
  const rowCount = node.childCount;
  const colCount = node.maybeChild(0)?.childCount ?? 0;

  const tablePos = () => (typeof getPos === "function" ? getPos() : null);

  // Replace the children of the table with `newRows`. We replace the inner
  // range (pos+1 .. pos+1+content.size) rather than the whole node so the
  // table's own attrs survive untouched and ProseMirror only sees a content
  // change, not a node-type change.
  const replaceTableContent = (newRows: ReturnType<typeof node.child>[]) => {
    const pos = tablePos();
    if (pos == null) return;
    const tr = editor.state.tr.replaceWith(
      pos + 1,
      pos + 1 + node.content.size,
      Fragment.fromArray(newRows),
    );
    editor.view.dispatch(tr);
  };

  const swapRows = (a: number, b: number) => {
    if (a === b || a < 0 || b < 0 || a >= rowCount || b >= rowCount) return;
    const rows = [];
    for (let i = 0; i < rowCount; i++) rows.push(node.child(i));
    [rows[a], rows[b]] = [rows[b], rows[a]];
    replaceTableContent(rows);
  };

  const swapCols = (a: number, b: number) => {
    if (a === b || a < 0 || b < 0 || a >= colCount || b >= colCount) return;
    const newRows = [];
    for (let i = 0; i < rowCount; i++) {
      const row = node.child(i);
      const cells = [];
      for (let j = 0; j < row.childCount; j++) cells.push(row.child(j));
      if (a < cells.length && b < cells.length) {
        [cells[a], cells[b]] = [cells[b], cells[a]];
      }
      newRows.push(row.type.create(row.attrs, Fragment.fromArray(cells), row.marks));
    }
    replaceTableContent(newRows);
  };

  // Walk the first row to find the start position of its last cell, drop
  // the cursor there, then run `addColumnAfter` so the new column always
  // lands on the right edge.
  const addColumn = () => {
    const pos = tablePos();
    if (pos == null) return;
    const firstRow = node.maybeChild(0);
    if (!firstRow) return;
    let cursor = pos + 2;
    let lastCellStart = cursor;
    for (let i = 0; i < firstRow.childCount; i++) {
      lastCellStart = cursor;
      cursor += firstRow.child(i).nodeSize;
    }
    editor
      .chain()
      .focus()
      .setTextSelection(lastCellStart + 1)
      .addColumnAfter()
      .run();
  };

  // Walk to the start of the last row, drop the cursor inside it, then
  // append below.
  const addRow = () => {
    const pos = tablePos();
    if (pos == null) return;
    let cursor = pos + 1;
    let lastRowStart = cursor;
    for (let i = 0; i < rowCount; i++) {
      lastRowStart = cursor;
      cursor += node.child(i).nodeSize;
    }
    editor
      .chain()
      .focus()
      .setTextSelection(lastRowStart + 2)
      .addRowAfter()
      .run();
  };

  // Drag handle props — we deliberately only set a custom MIME (no
  // `text/plain`). If we wrote `text/plain` too, a stray drop on a table
  // *cell* (which is contentEditable and accepts text drops by default)
  // would paste the literal `"col:0"` / `"row:1"` string into the cell.
  // Custom MIMEs are ignored by contentEditable's default drop handler, so
  // cross-target drops are safely no-ops.
  const colHandleProps = (idx: number) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData(COL_MIME, String(idx));
      e.dataTransfer.effectAllowed = "move";
    },
    onDragOver: (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes(COL_MIME)) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      }
    },
    onDrop: (e: React.DragEvent) => {
      const raw = e.dataTransfer.getData(COL_MIME);
      if (!raw) return;
      e.preventDefault();
      const src = Number.parseInt(raw, 10);
      if (Number.isNaN(src)) return;
      swapCols(src, idx);
    },
  });

  const rowHandleProps = (idx: number) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData(ROW_MIME, String(idx));
      e.dataTransfer.effectAllowed = "move";
    },
    onDragOver: (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes(ROW_MIME)) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      }
    },
    onDrop: (e: React.DragEvent) => {
      const raw = e.dataTransfer.getData(ROW_MIME);
      if (!raw) return;
      e.preventDefault();
      const src = Number.parseInt(raw, 10);
      if (Number.isNaN(src)) return;
      swapRows(src, idx);
    },
  });

  return (
    <NodeViewWrapper className="obs-table-wrapper">
      <div className="obs-table-col-strip" contentEditable={false}>
        {Array.from({ length: colCount }, (_, i) => (
          <button
            key={i}
            type="button"
            className="obs-table-col-handle"
            title="Drag to swap columns"
            aria-label={`Drag column ${i + 1} to swap`}
            {...colHandleProps(i)}
          >
            <GripHorizontal className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
        ))}
      </div>

      <div className="obs-table-row-strip" contentEditable={false}>
        {Array.from({ length: rowCount }, (_, i) => (
          <button
            key={i}
            type="button"
            className="obs-table-row-handle"
            title="Drag to swap rows"
            aria-label={`Drag row ${i + 1} to swap`}
            {...rowHandleProps(i)}
          >
            <GripVertical className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
        ))}
      </div>

      <NodeViewContent<"table"> as="table" className="obs-table" />

      <button
        type="button"
        contentEditable={false}
        onMouseDown={(e) => e.preventDefault()}
        onClick={addColumn}
        title="Add column to the right"
        aria-label="Add column to the right"
        className="obs-table-add-col"
      >
        <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
      </button>

      <button
        type="button"
        contentEditable={false}
        onMouseDown={(e) => e.preventDefault()}
        onClick={addRow}
        title="Add row below"
        aria-label="Add row below"
        className="obs-table-add-row"
      >
        <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
      </button>
    </NodeViewWrapper>
  );
}
