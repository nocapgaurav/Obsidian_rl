"use client";

import type { Leaf, PaneNode } from "./paneTree";

interface PaneRendererProps {
  node: PaneNode;
  focusedLeafId: string;
  renderLeaf: (leaf: Leaf, isFocused: boolean) => React.ReactNode;
}

/**
 * Recursively renders a pane tree. Splits become flex containers (vertical
 * = flex-row, horizontal = flex-col); leaves are passed back to the shell
 * via `renderLeaf`. The same component handles any nesting depth — splits
 * inside splits are just more containers.
 *
 * Every split is fixed 50/50 with a thin divider; no drag-resize yet.
 *
 * Children render directly into the split's flex container — no per-child
 * wrapper. The previous wrapper (`flex-1 flex min-w-0 min-h-0`, no direction)
 * inverted the flex axis on horizontal splits and dropped `overflow-hidden`,
 * which let deeply nested splits leak content past their slot. Bug 164.
 */
export function PaneRenderer({
  node,
  focusedLeafId,
  renderLeaf,
}: PaneRendererProps) {
  if (node.type === "leaf") {
    return <>{renderLeaf(node, node.id === focusedLeafId)}</>;
  }
  const isVertical = node.direction === "vertical";
  // Both split directions share the same overflow rules: panes shrink
  // proportionally inside their container, never spilling a workspace-
  // level scrollbar. Internal pane content (editor body, etc.) handles
  // its own overflow with its own scroll regions.
  return (
    <div
      className={`flex-1 flex min-w-0 min-h-0 overflow-hidden ${
        isVertical ? "flex-row" : "flex-col"
      }`}
    >
      <PaneRenderer
        node={node.children[0]}
        focusedLeafId={focusedLeafId}
        renderLeaf={renderLeaf}
      />
      <div
        className={
          isVertical ? "w-px bg-black/40 shrink-0" : "h-px bg-black/40 shrink-0"
        }
      />
      <PaneRenderer
        node={node.children[1]}
        focusedLeafId={focusedLeafId}
        renderLeaf={renderLeaf}
      />
    </div>
  );
}
