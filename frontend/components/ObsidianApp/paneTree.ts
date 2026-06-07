/**
 * Pane tree for the editor area.
 *
 * The workspace is a binary tree of `Leaf` and `Split` nodes:
 *   - `Leaf` holds an own list of tabs + an active tab id.
 *   - `Split` divides its parent area into two children (vertical = side by
 *     side, horizontal = stacked).
 *
 * "Split right" replaces the focused leaf with a vertical split whose
 * children are `[originalLeaf, newLeafWithDuplicateTab]`. "Split down" does
 * the same horizontally. Closing the last tab in a non-root leaf collapses
 * its parent split so the sibling takes over; the tree never accumulates
 * dead nodes.
 *
 * Tab ids are the same numeric ids the shell already uses — this module
 * doesn't introduce a separate id scheme.
 */

import type { Tab } from "./types";

export type Leaf = {
  type: "leaf";
  id: string;
  tabs: Tab[];
  activeTabId: number;
  /** Per-leaf stacked-tabs flag. When true, this leaf renders its tabs as a
   * vertical column on the left with only the active tab's content visible.
   * Stacking is per-pane: toggling one pane doesn't affect siblings. */
  stacked?: boolean;
};

export type Split = {
  type: "split";
  id: string;
  direction: "vertical" | "horizontal";
  children: [PaneNode, PaneNode];
};

export type PaneNode = Leaf | Split;

// Deterministic id generator — must produce the same sequence on server and
// client to avoid hydration mismatches (Date.now / Math.random / randomUUID
// would diverge between SSR and the first client render and shift Radix's
// React.useId counter downstream).
let paneIdCounter = 0;
export const newPaneId = (): string => {
  paneIdCounter += 1;
  return `p_${paneIdCounter}`;
};

// Depth-first leaf lookup.
export function findLeaf(node: PaneNode, id: string): Leaf | null {
  if (node.type === "leaf") return node.id === id ? node : null;
  return findLeaf(node.children[0], id) ?? findLeaf(node.children[1], id);
}

// Immutable update: returns a new tree with the target leaf replaced by
// `updater(leaf)`. Returns the original tree if the id wasn't found.
export function updateLeaf(
  node: PaneNode,
  id: string,
  updater: (leaf: Leaf) => Leaf,
): PaneNode {
  if (node.type === "leaf") {
    return node.id === id ? updater(node) : node;
  }
  const [left, right] = node.children;
  const nextLeft = updateLeaf(left, id, updater);
  const nextRight = updateLeaf(right, id, updater);
  if (nextLeft === left && nextRight === right) return node;
  return { ...node, children: [nextLeft, nextRight] };
}

// Replace a leaf with the given subtree — used when splitting.
export function replaceLeaf(
  node: PaneNode,
  id: string,
  replacement: PaneNode,
): PaneNode {
  if (node.type === "leaf") {
    return node.id === id ? replacement : node;
  }
  const [left, right] = node.children;
  const nextLeft = replaceLeaf(left, id, replacement);
  const nextRight = replaceLeaf(right, id, replacement);
  if (nextLeft === left && nextRight === right) return node;
  return { ...node, children: [nextLeft, nextRight] };
}

// Remove a leaf from the tree, collapsing its parent split — the sibling
// takes the split's place. Returns `null` if removing this leaf would empty
// the tree (caller should keep at least one blank leaf as a fallback).
export function removeLeaf(node: PaneNode, id: string): PaneNode | null {
  if (node.type === "leaf") {
    return node.id === id ? null : node;
  }
  const [left, right] = node.children;
  if (left.type === "leaf" && left.id === id) return right;
  if (right.type === "leaf" && right.id === id) return left;
  const nextLeft = removeLeaf(left, id);
  const nextRight = removeLeaf(right, id);
  if (!nextLeft && !nextRight) return null;
  if (!nextLeft) return nextRight!;
  if (!nextRight) return nextLeft;
  return { ...node, children: [nextLeft, nextRight] };
}

// Walk left-to-right collecting every leaf — used when picking a fallback
// focused leaf after the previous focus is closed.
export function collectLeaves(node: PaneNode): Leaf[] {
  if (node.type === "leaf") return [node];
  return [
    ...collectLeaves(node.children[0]),
    ...collectLeaves(node.children[1]),
  ];
}

// Count Split nodes by direction. Used to cap "Split right" at 6 actions —
// real Obsidian permits more, but in our viewport beyond 6 side-by-side
// panes becomes unusable (bug 12 in QA).
export function countSplitsByDirection(
  node: PaneNode,
  direction: "vertical" | "horizontal",
): number {
  if (node.type === "leaf") return 0;
  const self = node.direction === direction ? 1 : 0;
  return (
    self +
    countSplitsByDirection(node.children[0], direction) +
    countSplitsByDirection(node.children[1], direction)
  );
}
