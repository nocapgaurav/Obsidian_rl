import type { Editor } from "@tiptap/react";
import { Fragment, type Node as PMNode } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";

export type CellAlignment = "left" | "center" | "right";

/**
 * Row / column operations bound to the table the editor's selection is
 * currently inside. `getTableContext` returns `null` if the selection isn't
 * inside a table — used by the right-click context menu to decide whether to
 * surface the Row / Column submenus.
 *
 * Mirrors what Obsidian shows on right-click inside a table cell:
 *   Row submenu     — add above/below, move up/down, duplicate, delete
 *   Column submenu  — add left/right, move left/right, align L/C/R,
 *                     duplicate, delete
 *   Both submenus   — sort by current column (A→Z and Z→A)
 *
 * All operations dispatch a single ProseMirror transaction so undo / redo
 * round-trip cleanly.
 */
export interface TableContext {
  rowIndex: number;
  colIndex: number;
  rowCount: number;
  colCount: number;
  currentAlign: CellAlignment | null;
  addRowAbove: () => void;
  addRowBelow: () => void;
  moveRowUp: () => void;
  moveRowDown: () => void;
  duplicateRow: () => void;
  deleteRow: () => void;
  addColumnLeft: () => void;
  addColumnRight: () => void;
  moveColumnLeft: () => void;
  moveColumnRight: () => void;
  duplicateColumn: () => void;
  deleteColumn: () => void;
  alignColumn: (align: CellAlignment) => void;
  sortByColumn: (direction: "asc" | "desc") => void;
}

export function getTableContext(editor: Editor | null): TableContext | null {
  if (!editor) return null;
  const { state } = editor;
  const { $from } = state.selection;

  let tableNode: PMNode | null = null;
  let tablePos = -1;
  let rowNode: PMNode | null = null;
  let cellNode: PMNode | null = null;

  for (let d = $from.depth; d >= 0; d--) {
    const n = $from.node(d);
    const name = n.type.name;
    if ((name === "tableCell" || name === "tableHeader") && !cellNode) {
      cellNode = n;
    } else if (name === "tableRow" && !rowNode) {
      rowNode = n;
    } else if (name === "table") {
      tableNode = n;
      tablePos = $from.before(d);
      break;
    }
  }

  if (!tableNode || !rowNode || !cellNode || tablePos < 0) return null;

  let rowIndex = -1;
  for (let i = 0; i < tableNode.childCount; i++) {
    if (tableNode.child(i) === rowNode) {
      rowIndex = i;
      break;
    }
  }
  let colIndex = -1;
  for (let i = 0; i < rowNode.childCount; i++) {
    if (rowNode.child(i) === cellNode) {
      colIndex = i;
      break;
    }
  }
  if (rowIndex < 0 || colIndex < 0) return null;

  const rowCount = tableNode.childCount;
  const colCount = rowNode.childCount;
  const currentAlign = (cellNode.attrs.align as CellAlignment | null) ?? null;

  const allRows = (): PMNode[] => {
    const out: PMNode[] = [];
    for (let i = 0; i < tableNode!.childCount; i++) {
      out.push(tableNode!.child(i));
    }
    return out;
  };
  const rowCells = (row: PMNode): PMNode[] => {
    const cells: PMNode[] = [];
    for (let i = 0; i < row.childCount; i++) cells.push(row.child(i));
    return cells;
  };
  // `focusTarget` (when provided) is the (row, col) the caret should land
  // in INSIDE the new table content. Without this the row / column ops
  // that rebuild the whole table via `replaceWith` leave the selection
  // pointing at an out-of-range position, ProseMirror's mapping puts the
  // caret somewhere outside the table, and the user has to click back in
  // to keep editing. Restoring selection in the same transaction keeps
  // typing continuous after move-row, duplicate-row, align-column, etc.
  const replaceContent = (
    newRows: PMNode[],
    focusTarget?: { row: number; col: number },
  ) => {
    // Compute the caret position in the rebuilt table BEFORE the
    // transaction is dispatched. The math walks the new row/cell tree:
    // each row + cell node contributes nodeSize tokens, and `+ 1` steps
    // into the next content layer. We add an extra `+ 1` at the bottom
    // to land inside the cell's paragraph (not at the cell/paragraph
    // boundary, where TextSelection.near with bias=1 would otherwise
    // resolve to the END of the previous cell — that's what was making
    // move-column-right land the caret outside the table).
    let nextPos: number | null = null;
    if (
      focusTarget &&
      focusTarget.row >= 0 &&
      focusTarget.row < newRows.length
    ) {
      const targetRow = newRows[focusTarget.row];
      let pos = tablePos + 1;
      for (let r = 0; r < focusTarget.row; r++) {
        pos += newRows[r].nodeSize;
      }
      pos += 1;
      const safeCol = Math.max(
        0,
        Math.min(focusTarget.col, targetRow.childCount - 1),
      );
      for (let c = 0; c < safeCol; c++) {
        pos += targetRow.child(c).nodeSize;
      }
      pos += 1; // inside cell
      pos += 1; // inside cell's paragraph
      nextPos = pos;
    }

    let tr = editor.state.tr.replaceWith(
      tablePos + 1,
      tablePos + 1 + tableNode!.content.size,
      Fragment.fromArray(newRows),
    );
    if (nextPos !== null) {
      try {
        const $pos = tr.doc.resolve(nextPos);
        tr = tr.setSelection(TextSelection.near($pos, 1)).scrollIntoView();
      } catch {
        // Pos resolved outside the doc — fall through without setting
        // the selection rather than crashing the editor.
      }
    }
    editor.view.dispatch(tr);

    // Defer the DOM focus restoration until after the context menu's
    // React unmount cycle. Without this, the menu's overlay removal
    // races our focus() call and the editor loses the caret (which is
    // why "move column right" appeared to drop the caret outside the
    // table even though our transaction's selection was correctly set).
    queueMicrotask(() => {
      editor.view.focus();
    });
  };
  // Re-clone a row with new cells while preserving its attrs / marks.
  const cloneRow = (row: PMNode, cells: PMNode[]): PMNode =>
    row.type.create(row.attrs, Fragment.fromArray(cells), row.marks);

  return {
    rowIndex,
    colIndex,
    rowCount,
    colCount,
    currentAlign,

    addRowAbove: () => {
      editor.chain().focus().addRowBefore().run();
    },
    addRowBelow: () => {
      editor.chain().focus().addRowAfter().run();
    },
    moveRowUp: () => {
      if (rowIndex === 0) return;
      const rows = allRows();
      [rows[rowIndex - 1], rows[rowIndex]] = [rows[rowIndex], rows[rowIndex - 1]];
      // Caret follows the row to its new position.
      replaceContent(rows, { row: rowIndex - 1, col: colIndex });
    },
    moveRowDown: () => {
      if (rowIndex >= rowCount - 1) return;
      const rows = allRows();
      [rows[rowIndex + 1], rows[rowIndex]] = [rows[rowIndex], rows[rowIndex + 1]];
      replaceContent(rows, { row: rowIndex + 1, col: colIndex });
    },
    duplicateRow: () => {
      const rows = allRows();
      // `.copy(content)` keeps the row's attrs but clones content fragment.
      rows.splice(rowIndex + 1, 0, rowNode!.copy(rowNode!.content));
      // Land in the duplicated row so the user can immediately edit it.
      replaceContent(rows, { row: rowIndex + 1, col: colIndex });
    },
    deleteRow: () => {
      editor.chain().focus().deleteRow().run();
    },

    addColumnLeft: () => {
      editor.chain().focus().addColumnBefore().run();
    },
    addColumnRight: () => {
      editor.chain().focus().addColumnAfter().run();
    },
    moveColumnLeft: () => {
      if (colIndex === 0) return;
      const newRows = allRows().map((r) => {
        const cells = rowCells(r);
        [cells[colIndex - 1], cells[colIndex]] = [
          cells[colIndex],
          cells[colIndex - 1],
        ];
        return cloneRow(r, cells);
      });
      replaceContent(newRows, { row: rowIndex, col: colIndex - 1 });
    },
    moveColumnRight: () => {
      if (colIndex >= colCount - 1) return;
      const newRows = allRows().map((r) => {
        const cells = rowCells(r);
        [cells[colIndex + 1], cells[colIndex]] = [
          cells[colIndex],
          cells[colIndex + 1],
        ];
        return cloneRow(r, cells);
      });
      replaceContent(newRows, { row: rowIndex, col: colIndex + 1 });
    },
    duplicateColumn: () => {
      const newRows = allRows().map((r) => {
        const cells = rowCells(r);
        const src = cells[colIndex];
        if (src) cells.splice(colIndex + 1, 0, src.copy(src.content));
        return cloneRow(r, cells);
      });
      // Original column stays at its index; duplicate lands at col+1.
      replaceContent(newRows, { row: rowIndex, col: colIndex });
    },
    deleteColumn: () => {
      editor.chain().focus().deleteColumn().run();
    },
    alignColumn: (align) => {
      const newRows = allRows().map((r) => {
        const cells = rowCells(r).map((cell, idx) => {
          if (idx !== colIndex) return cell;
          return cell.type.create(
            { ...cell.attrs, align },
            cell.content,
            cell.marks,
          );
        });
        return cloneRow(r, cells);
      });
      // Caret stays in the same cell so the user can keep editing.
      replaceContent(newRows, { row: rowIndex, col: colIndex });
    },
    sortByColumn: (direction) => {
      const rows = allRows();
      // If the table has a header row (first row's cells are `tableHeader`),
      // keep it fixed at the top and only sort the data rows below — mirrors
      // Obsidian's behavior on markdown-imported tables.
      const firstRow = rows[0];
      const hasHeader =
        firstRow && firstRow.maybeChild(0)?.type.name === "tableHeader";
      const head = hasHeader ? rows.slice(0, 1) : [];
      const body = hasHeader ? rows.slice(1) : rows.slice();
      body.sort((a, b) => {
        const aText = a.maybeChild(colIndex)?.textContent ?? "";
        const bText = b.maybeChild(colIndex)?.textContent ?? "";
        const cmp = aText.localeCompare(bText, undefined, {
          numeric: true,
          sensitivity: "base",
        });
        return direction === "asc" ? cmp : -cmp;
      });
      replaceContent([...head, ...body]);
    },
  };
}
