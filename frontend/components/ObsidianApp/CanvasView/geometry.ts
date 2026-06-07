import type { CanvasNode, CardSide } from "./types";

// World-space point on a node's side. Used both for rendering anchor handles
// and for routing edges to the right edge of each card.
export function sideAnchor(node: CanvasNode, side: CardSide): { x: number; y: number } {
  const cx = node.x + node.width / 2;
  const cy = node.y + node.height / 2;
  switch (side) {
    case "top":
      return { x: cx, y: node.y };
    case "bottom":
      return { x: cx, y: node.y + node.height };
    case "left":
      return { x: node.x, y: cy };
    case "right":
      return { x: node.x + node.width, y: cy };
  }
}

// Pick the closest side of `node` to a world-space point. Used when an edge
// is dropped on a card without an explicit `toSide`.
export function closestSide(node: CanvasNode, x: number, y: number): CardSide {
  const cx = node.x + node.width / 2;
  const cy = node.y + node.height / 2;
  const dx = x - cx;
  const dy = y - cy;
  // Compare against the half-extents so wider cards correctly resolve to
  // top/bottom for points that are above/below them.
  if (Math.abs(dx) / (node.width / 2) > Math.abs(dy) / (node.height / 2)) {
    return dx > 0 ? "right" : "left";
  }
  return dy > 0 ? "bottom" : "top";
}

// Build an orthogonal-ish bezier path between two world-space endpoints.
// The control points push outward from each anchor by `outset(side)` so the
// line leaves the card perpendicular to its edge, the same look Obsidian's
// canvas uses for its default edges.
export function edgePath(
  from: { x: number; y: number },
  fromSide: CardSide,
  to: { x: number; y: number },
  toSide: CardSide,
): string {
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  // Outset scales with distance so very short edges don't bow violently.
  const reach = Math.max(40, Math.min(160, dist * 0.4));
  const c1 = offsetPoint(from, fromSide, reach);
  const c2 = offsetPoint(to, toSide, reach);
  return `M ${from.x} ${from.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${to.x} ${to.y}`;
}

function offsetPoint(
  p: { x: number; y: number },
  side: CardSide,
  reach: number,
): { x: number; y: number } {
  switch (side) {
    case "top":
      return { x: p.x, y: p.y - reach };
    case "bottom":
      return { x: p.x, y: p.y + reach };
    case "left":
      return { x: p.x - reach, y: p.y };
    case "right":
      return { x: p.x + reach, y: p.y };
  }
}

// Arrowhead at the `to` endpoint, oriented to leave the target side
// perpendicular to its edge so it visually "lands" on the card.
export function arrowhead(
  to: { x: number; y: number },
  toSide: CardSide,
  size = 8,
): string {
  // Direction the arrow points INTO the card.
  const dir = sideInward(toSide);
  const base = { x: to.x - dir.x * size, y: to.y - dir.y * size };
  // Perpendicular for the two wings.
  const perp = { x: -dir.y, y: dir.x };
  const half = size * 0.55;
  const a = { x: base.x + perp.x * half, y: base.y + perp.y * half };
  const b = { x: base.x - perp.x * half, y: base.y - perp.y * half };
  return `M ${to.x} ${to.y} L ${a.x} ${a.y} L ${b.x} ${b.y} Z`;
}

function sideInward(side: CardSide): { x: number; y: number } {
  // Unit vector pointing INTO the card from this side.
  switch (side) {
    case "top":
      return { x: 0, y: 1 };
    case "bottom":
      return { x: 0, y: -1 };
    case "left":
      return { x: 1, y: 0 };
    case "right":
      return { x: -1, y: 0 };
  }
}

// Bounding box of every node, used by "Fit to view" so the canvas frames the
// content with a comfortable margin. Returns `null` when there are no nodes.
export function nodesBounds(
  nodes: readonly CanvasNode[],
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (nodes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + n.width > maxX) maxX = n.x + n.width;
    if (n.y + n.height > maxY) maxY = n.y + n.height;
  }
  return { minX, minY, maxX, maxY };
}
