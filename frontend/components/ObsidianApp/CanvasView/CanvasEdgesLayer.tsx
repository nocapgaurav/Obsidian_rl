"use client";

import { arrowhead, closestSide, edgePath, sideAnchor } from "./geometry";
import type { CanvasNode, CardSide } from "./types";

export type EdgeRender = {
  id: string;
  path: string;
  fromHead: string | null;
  toHead: string | null;
  color: string | null;
  label: string | undefined;
  labelPos: { x: number; y: number };
  /** World-coord positions of the two endpoints — used to draw the
   *  reconnect handles when the edge is selected. */
  fromAnchor: { x: number; y: number };
  toAnchor: { x: number; y: number };
};

type Props = {
  edges: EdgeRender[];
  scale: number;
  selectedEdge: string | null;
  onEdgeSelect: (id: string) => void;
  /** Double-click on the edge body → start label editing. Routes through
   *  CanvasView's `editingEdgeId` state. */
  onEdgeDoubleClick?: (id: string) => void;
  /** Mouse-down on a reconnect handle (one of the edge's two endpoints).
   *  Hands the edge id + which end was grabbed so CanvasView can start
   *  the `kind: "reconnect"` drag. */
  onEndpointMouseDown?: (e: React.MouseEvent, id: string, end: "to" | "from") => void;
  /** While the user is dragging a ghost-edge from an anchor handle. The
   *  ghost ends at (x, y) in world coordinates. When `snapToSide` is set,
   *  the ghost has locked to a target node's side — route through that
   *  side so the preview matches the edge that mouseup will commit. */
  connectDrag: {
    fromNode: string;
    fromSide: CardSide;
    x: number;
    y: number;
    snapToSide: CardSide | null;
  } | null;
  /** Ghost preview for the "drag an existing edge's endpoint" gesture.
   *  Anchored at the FIXED end of the edge (the one not being moved)
   *  with the dragged end tracking the cursor. */
  reconnectDrag?: {
    edgeId: string;
    fixedAnchor: { x: number; y: number };
    fixedSide: CardSide;
    x: number;
    y: number;
    snapToSide: CardSide | null;
  } | null;
  nodes: readonly CanvasNode[];
};

// SVG overlay that paints every persisted edge + the ghost edge while a
// connect drag is in progress. Lives inside the canvas world-transform so
// stroke widths divide by scale to stay visually consistent across zoom.
export function CanvasEdgesLayer({
  edges,
  scale,
  selectedEdge,
  onEdgeSelect,
  onEdgeDoubleClick,
  onEndpointMouseDown,
  connectDrag,
  reconnectDrag,
  nodes,
}: Props) {
  const ghost = connectDrag
    ? (() => {
        const from = nodes.find((n) => n.id === connectDrag.fromNode);
        if (!from) return null;
        const a = sideAnchor(from, connectDrag.fromSide);
        const b = { x: connectDrag.x, y: connectDrag.y };
        // When snapped to a target node, route through its locked side so
        // the preview matches the persisted edge that mouseup creates.
        // Otherwise treat the ghost endpoint as a 1x1 node so closestSide
        // picks a side based on pointer direction relative to the source.
        const toSide =
          connectDrag.snapToSide ??
          closestSide(
            { ...from, x: b.x, y: b.y, width: 1, height: 1 },
            a.x,
            a.y,
          );
        return {
          d: edgePath(a, connectDrag.fromSide, b, toSide),
          head: arrowhead(b, toSide),
        };
      })()
    : null;

  // Reconnect-drag ghost — anchored at the fixed end of the existing edge
  // with the dragged endpoint following the cursor (and snapping to a
  // hovered target side). Drawn solid so it reads as "this is the new
  // shape the edge will take on mouseup."
  const reconnectGhost = reconnectDrag
    ? (() => {
        const a = reconnectDrag.fixedAnchor;
        const b = { x: reconnectDrag.x, y: reconnectDrag.y };
        const toSide =
          reconnectDrag.snapToSide ??
          closestSide(
            { id: "_ghost", type: "text", x: b.x, y: b.y, width: 1, height: 1, text: "" } as CanvasNode,
            a.x,
            a.y,
          );
        return {
          d: edgePath(a, reconnectDrag.fixedSide, b, toSide),
          head: arrowhead(b, toSide),
        };
      })()
    : null;

  return (
    <svg
      width={1}
      height={1}
      style={{ overflow: "visible", position: "absolute", left: 0, top: 0 }}
    >
      {edges.map((e) => {
        // Hide the edge currently being reconnected — the ghost replaces
        // it for the duration of the drag so the user sees the new shape
        // they're heading toward instead of a stale double-line.
        if (reconnectDrag?.edgeId === e.id) return null;
        const active = selectedEdge === e.id;
        const stroke = active
          ? "var(--obs-accent, #7f6df2)"
          : e.color ?? "rgba(255,255,255,0.55)";
        return (
          <g
            key={e.id}
            onMouseDown={(ev) => {
              ev.stopPropagation();
              onEdgeSelect(e.id);
            }}
            onDoubleClick={(ev) => {
              ev.stopPropagation();
              onEdgeDoubleClick?.(e.id);
            }}
            style={{ cursor: "pointer" }}
          >
            {/* Invisible hit target so users can grab thin lines. Kept
                narrow (8 screen px) so it doesn't extend over adjacent
                cards and steal their mousedown events. */}
            <path
              d={e.path}
              fill="none"
              stroke="transparent"
              strokeWidth={8 / scale}
            />
            <path
              d={e.path}
              fill="none"
              stroke={stroke}
              strokeWidth={2 / scale}
            />
            {e.fromHead ? <path d={e.fromHead} fill={stroke} /> : null}
            {e.toHead ? <path d={e.toHead} fill={stroke} /> : null}
            {/* Label is rendered as an HTML div in CanvasView's screen-
                space overlay so it can carry a background + border. */}
            {active && onEndpointMouseDown ? (
              <>
                {/* Endpoint handles — visible only while the edge is
                    selected. Mousedown on a handle starts a reconnect
                    drag for that end of the edge: drop on another node
                    rewrites it; drop on empty canvas deletes the edge. */}
                <circle
                  cx={e.fromAnchor.x}
                  cy={e.fromAnchor.y}
                  r={6 / scale}
                  fill="var(--obs-accent, #7f6df2)"
                  stroke="#fff"
                  strokeWidth={1 / scale}
                  style={{ cursor: "grab" }}
                  onMouseDown={(ev) => {
                    ev.stopPropagation();
                    onEndpointMouseDown(ev, e.id, "from");
                  }}
                />
                <circle
                  cx={e.toAnchor.x}
                  cy={e.toAnchor.y}
                  r={6 / scale}
                  fill="var(--obs-accent, #7f6df2)"
                  stroke="#fff"
                  strokeWidth={1 / scale}
                  style={{ cursor: "grab" }}
                  onMouseDown={(ev) => {
                    ev.stopPropagation();
                    onEndpointMouseDown(ev, e.id, "to");
                  }}
                />
              </>
            ) : null}
          </g>
        );
      })}
      {ghost ? (
        <g pointerEvents="none">
          {/* Solid stroke + arrowhead — matches the live look of a real
              edge so dragging feels like you're drawing the final
              connection, not a preview. */}
          <path
            d={ghost.d}
            fill="none"
            stroke="rgba(255,255,255,0.55)"
            strokeWidth={2 / scale}
          />
          <path d={ghost.head} fill="rgba(255,255,255,0.55)" />
        </g>
      ) : null}
      {reconnectGhost ? (
        <g pointerEvents="none">
          <path
            d={reconnectGhost.d}
            fill="none"
            stroke="rgba(255,255,255,0.55)"
            strokeWidth={2 / scale}
          />
          <path d={reconnectGhost.head} fill="rgba(255,255,255,0.55)" />
        </g>
      ) : null}
    </svg>
  );
}
