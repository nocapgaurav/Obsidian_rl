import type React from "react";
import { useEffect } from "react";
import { closestSide, sideAnchor } from "./geometry";
import type {
  CanvasDoc,
  CanvasNode,
  CardSide,
  CanvasView as ViewTransform,
} from "./types";

export type DragState =
  | { kind: "pan"; startX: number; startY: number; tx: number; ty: number }
  | {
      kind: "node";
      ids: string[];
      // World-space deltas between the pointer-down point and each node's
      // origin, so the group can be repositioned without snapping the lead
      // card to the cursor.
      offsets: Record<string, { dx: number; dy: number }>;
      startX: number;
      startY: number;
      moved: boolean;
    }
  | {
      kind: "resize";
      nodeId: string;
      // Which handle the user grabbed. Encodes the axes that should
      // respond to pointer motion: n/s/e/w for edges, nw/ne/sw/se for
      // corners. Edge handles only move one axis; corners move both.
      direction: "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";
      startX: number;
      startY: number;
      // The node's initial top-left corner, captured at mousedown.
      // `n`/`w` resizing has to translate the origin in addition to
      // adjusting width/height.
      startNodeX: number;
      startNodeY: number;
      startW: number;
      startH: number;
    }
  | {
      // Resize the multi-selection bounding box. Scales every selected
      // node's position + size proportionally so the user can grow /
      // shrink an entire selection in one gesture (matches Figma's
      // multi-select transform).
      kind: "resize-selection";
      direction: "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";
      startX: number;
      startY: number;
      // Pre-drag content bounding box (unpadded — minimal rectangle that
      // encloses every selected node). The scale factors are computed
      // against this rect so each node maps onto the new bounds in the
      // same relative position.
      boundsX: number;
      boundsY: number;
      boundsW: number;
      boundsH: number;
      // Snapshot of every selected node's geometry at mousedown. Resize
      // math reads from these instead of the live doc so the gesture is
      // idempotent across mousemove frames.
      snapshots: Record<
        string,
        { x: number; y: number; w: number; h: number }
      >;
    }
  | {
      kind: "connect";
      fromNode: string;
      fromSide: CardSide;
      // Ghost endpoint position. When snapped to a target this matches the
      // target's side anchor; otherwise it tracks the cursor freely.
      x: number;
      y: number;
      // Snap state. When set, the cursor is over a connectable target —
      // the ghost has locked to the target's nearest side and mouseup will
      // commit an edge to (snapToNode, snapToSide).
      snapToNode: string | null;
      snapToSide: CardSide | null;
    }
  | {
      // User grabbed an EXISTING edge's endpoint (head or tail) and is
      // dragging it to a new node. On release: if over another node →
      // reconnect (rewrite the to/from of the edge). If released over
      // empty canvas → delete the edge entirely. Matches Obsidian's
      // "drag arrow head to break / move" affordance.
      kind: "reconnect";
      edgeId: string;
      end: "to" | "from";
      // Anchor point on the OTHER (fixed) end — used to draw the ghost
      // back to the cursor while dragging.
      fixedAnchor: { x: number; y: number };
      fixedSide: CardSide;
      x: number;
      y: number;
      snapToNode: string | null;
      snapToSide: CardSide | null;
    }
  | {
      kind: "marquee";
      startWorldX: number;
      startWorldY: number;
      worldX: number;
      worldY: number;
      additive: boolean;
    };

type Context = {
  dragRef: React.MutableRefObject<DragState | null>;
  toWorld: (sx: number, sy: number) => { x: number; y: number };
  hitNodeAt: (sx: number, sy: number) => CanvasNode | null;
  setView: React.Dispatch<React.SetStateAction<ViewTransform>>;
  setDoc: (next: CanvasDoc | ((prev: CanvasDoc) => CanvasDoc)) => void;
  setSelected: React.Dispatch<React.SetStateAction<Set<string>>>;
  addEdge: (
    fromNode: string,
    fromSide: CardSide,
    toNode: string,
    toSide: CardSide,
  ) => void;
  /** Update an edge's endpoint — used by the reconnect drag when it
   *  lands on a new target node. */
  updateEdgeEndpoint: (
    id: string,
    end: "to" | "from",
    newNode: string,
    newSide: CardSide,
  ) => void;
  /** Delete an edge by id — used by the reconnect drag when released on
   *  empty canvas (breaks the connection). */
  removeEdge: (id: string) => void;
  bumpDrag: () => void;
  doc: CanvasDoc;
  viewScale: number;
  /** Called once when any drag gesture finishes (mouseup). Used to commit
   *  the in-flight history coalescing window so the next edit starts a
   *  fresh undo step. */
  onDragEnd?: () => void;
  /** Fired when a "connect" drag is released with no target node under the
   *  cursor — the canvas surfaces a small menu so the user can decide what
   *  to spawn at the drop point (matches the reference's "Add card / Add
   *  note from vault" affordance). Passed both world + screen coords so
   *  the canvas can spawn a card AT the drop and anchor a popup there. */
  onConnectDropMiss?: (info: {
    fromNode: string;
    fromSide: CardSide;
    worldX: number;
    worldY: number;
    screenX: number;
    screenY: number;
  }) => void;
  /** When > 0, snap node positions and resize dimensions to multiples of
   *  this size during drag. 0 disables snapping. */
  gridSize?: number;
};

// Wire the global mousemove/mouseup listeners that drive every drag gesture
// on the canvas (pan, node move, resize, connect, marquee). Lives outside
// the component to keep CanvasView focused on declarative render logic.
//
// We use window-level listeners so a drag that strays outside the canvas
// wrap still completes — the same trick GraphView uses for its node drag.
export function useCanvasDrag(ctx: Context): void {
  const {
    dragRef,
    toWorld,
    hitNodeAt,
    setView,
    setDoc,
    setSelected,
    addEdge,
    bumpDrag,
    doc,
    viewScale,
    onDragEnd,
    onConnectDropMiss,
    gridSize = 0,
  } = ctx;

  const snap = (v: number): number =>
    gridSize > 0 ? Math.round(v / gridSize) * gridSize : v;

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (d.kind === "pan") {
        setView((v) => ({
          ...v,
          tx: d.tx + (e.clientX - d.startX),
          ty: d.ty + (e.clientY - d.startY),
        }));
        return;
      }
      if (d.kind === "node") {
        const world = toWorld(e.clientX, e.clientY);
        const dx = e.clientX - d.startX;
        const dy = e.clientY - d.startY;
        if (!d.moved && dx * dx + dy * dy > 4) d.moved = true;
        setDoc((doc0) => ({
          ...doc0,
          nodes: doc0.nodes.map((n) => {
            const off = d.offsets[n.id];
            if (!off) return n;
            return {
              ...n,
              x: snap(world.x + off.dx),
              y: snap(world.y + off.dy),
            };
          }),
        }));
        return;
      }
      if (d.kind === "resize") {
        const dx = (e.clientX - d.startX) / viewScale;
        const dy = (e.clientY - d.startY) / viewScale;
        const MIN_W = 80;
        const MIN_H = 40;
        // Resolve per-axis intent from the handle direction:
        //   - east/west move the right/left edge respectively
        //   - north/south move the top/bottom edge
        //   - corners move both axes simultaneously
        // For the `w`/`n` edges (and any corner that includes them) we also
        // shift the node's origin so the OPPOSITE edge stays anchored —
        // matches the native Obsidian / Figma resize behavior where the
        // corner you DIDN'T grab doesn't move.
        const dir = d.direction;
        const usesEast = dir.includes("e");
        const usesWest = dir.includes("w");
        const usesNorth = dir.includes("n");
        const usesSouth = dir.includes("s");

        let nextX = d.startNodeX;
        let nextY = d.startNodeY;
        let nextW = d.startW;
        let nextH = d.startH;

        if (usesEast) {
          nextW = Math.max(MIN_W, snap(d.startW + dx));
        } else if (usesWest) {
          const proposedW = Math.max(MIN_W, snap(d.startW - dx));
          // Anchor the right edge: width grows leftward, so origin shifts
          // by the same amount the width changed.
          nextX = snap(d.startNodeX + (d.startW - proposedW));
          nextW = proposedW;
        }

        if (usesSouth) {
          nextH = Math.max(MIN_H, snap(d.startH + dy));
        } else if (usesNorth) {
          const proposedH = Math.max(MIN_H, snap(d.startH - dy));
          nextY = snap(d.startNodeY + (d.startH - proposedH));
          nextH = proposedH;
        }

        setDoc((doc0) => ({
          ...doc0,
          nodes: doc0.nodes.map((n) =>
            n.id === d.nodeId
              ? { ...n, x: nextX, y: nextY, width: nextW, height: nextH }
              : n,
          ),
        }));
        return;
      }
      if (d.kind === "resize-selection") {
        const dx = (e.clientX - d.startX) / viewScale;
        const dy = (e.clientY - d.startY) / viewScale;
        const MIN_W = 80;
        const MIN_H = 40;
        const dir = d.direction;
        const usesEast = dir.includes("e");
        const usesWest = dir.includes("w");
        const usesNorth = dir.includes("n");
        const usesSouth = dir.includes("s");

        // Compute the new content bounds from the drag delta. The
        // OPPOSITE edge from the grabbed handle stays anchored — that
        // matches the single-node resize behavior and feels natural to
        // anyone who's resized a multi-selection in Figma.
        let nextBoundsX = d.boundsX;
        let nextBoundsY = d.boundsY;
        let nextBoundsW = d.boundsW;
        let nextBoundsH = d.boundsH;

        if (usesEast) {
          nextBoundsW = Math.max(MIN_W, d.boundsW + dx);
        } else if (usesWest) {
          const proposedW = Math.max(MIN_W, d.boundsW - dx);
          nextBoundsX = d.boundsX + (d.boundsW - proposedW);
          nextBoundsW = proposedW;
        }

        if (usesSouth) {
          nextBoundsH = Math.max(MIN_H, d.boundsH + dy);
        } else if (usesNorth) {
          const proposedH = Math.max(MIN_H, d.boundsH - dy);
          nextBoundsY = d.boundsY + (d.boundsH - proposedH);
          nextBoundsH = proposedH;
        }

        // Scale factors: 1 on an axis the handle doesn't move so e.g.
        // dragging the east edge doesn't shrink things vertically.
        const sx =
          usesEast || usesWest ? nextBoundsW / d.boundsW : 1;
        const sy =
          usesNorth || usesSouth ? nextBoundsH / d.boundsH : 1;

        setDoc((doc0) => ({
          ...doc0,
          nodes: doc0.nodes.map((n) => {
            const snap0 = d.snapshots[n.id];
            if (!snap0) return n;
            const relX = snap0.x - d.boundsX;
            const relY = snap0.y - d.boundsY;
            const newX = snap(nextBoundsX + relX * sx);
            const newY = snap(nextBoundsY + relY * sy);
            const newW = Math.max(MIN_W, snap(snap0.w * sx));
            const newH = Math.max(MIN_H, snap(snap0.h * sy));
            return { ...n, x: newX, y: newY, width: newW, height: newH };
          }),
        }));
        return;
      }
      if (d.kind === "connect") {
        const world = toWorld(e.clientX, e.clientY);
        // Snap the ghost endpoint to a target node when the cursor is
        // over one — the ghost locks to the side closest to the source
        // anchor, previewing the exact edge mouseup will create.
        const hit = hitNodeAt(e.clientX, e.clientY);
        if (hit && hit.id !== d.fromNode) {
          const side = closestSide(hit, world.x, world.y);
          const anchor = sideAnchor(hit, side);
          d.x = anchor.x;
          d.y = anchor.y;
          d.snapToNode = hit.id;
          d.snapToSide = side;
        } else {
          d.x = world.x;
          d.y = world.y;
          d.snapToNode = null;
          d.snapToSide = null;
        }
        bumpDrag();
        return;
      }
      if (d.kind === "reconnect") {
        const world = toWorld(e.clientX, e.clientY);
        const hit = hitNodeAt(e.clientX, e.clientY);
        if (hit) {
          const side = closestSide(hit, world.x, world.y);
          const anchor = sideAnchor(hit, side);
          d.x = anchor.x;
          d.y = anchor.y;
          d.snapToNode = hit.id;
          d.snapToSide = side;
        } else {
          d.x = world.x;
          d.y = world.y;
          d.snapToNode = null;
          d.snapToSide = null;
        }
        bumpDrag();
        return;
      }
      if (d.kind === "marquee") {
        const world = toWorld(e.clientX, e.clientY);
        d.worldX = world.x;
        d.worldY = world.y;
        bumpDrag();
      }
    };

    const onUp = (e: MouseEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (d.kind === "connect") {
        // Prefer the snap target locked in during mousemove — that's
        // the preview the user saw at release. Fall back to a fresh
        // hit-test only if no snap was registered (e.g. release happened
        // between mousemove samples).
        let landedOnNode = false;
        if (d.snapToNode && d.snapToSide) {
          addEdge(d.fromNode, d.fromSide, d.snapToNode, d.snapToSide);
          landedOnNode = true;
        } else {
          const hit = hitNodeAt(e.clientX, e.clientY);
          if (hit && hit.id !== d.fromNode) {
            const world = toWorld(e.clientX, e.clientY);
            const toSide = closestSide(hit, world.x, world.y);
            addEdge(d.fromNode, d.fromSide, hit.id, toSide);
            landedOnNode = true;
          }
        }
        // Released into empty canvas → surface the "Add card / Add note
        // from vault" menu so the user can spawn a target inline rather
        // than having to create a node first and re-drag.
        if (!landedOnNode) {
          const world = toWorld(e.clientX, e.clientY);
          onConnectDropMiss?.({
            fromNode: d.fromNode,
            fromSide: d.fromSide,
            worldX: world.x,
            worldY: world.y,
            screenX: e.clientX,
            screenY: e.clientY,
          });
        }
      }
      if (d.kind === "reconnect") {
        // Endpoint dragged from an existing edge. Land on another node →
        // rewrite that end of the edge; release over empty canvas → break
        // the connection entirely (matches Obsidian's drag-arrow-off-to-
        // delete affordance).
        const target = d.snapToNode && d.snapToSide
          ? { node: d.snapToNode, side: d.snapToSide }
          : (() => {
              const hit = hitNodeAt(e.clientX, e.clientY);
              if (!hit) return null;
              const world = toWorld(e.clientX, e.clientY);
              return { node: hit.id, side: closestSide(hit, world.x, world.y) };
            })();
        if (target) {
          ctx.updateEdgeEndpoint(d.edgeId, d.end, target.node, target.side);
        } else {
          ctx.removeEdge(d.edgeId);
        }
      }
      if (d.kind === "marquee") {
        const minX = Math.min(d.startWorldX, d.worldX);
        const minY = Math.min(d.startWorldY, d.worldY);
        const maxX = Math.max(d.startWorldX, d.worldX);
        const maxY = Math.max(d.startWorldY, d.worldY);
        // Touch-to-select: any overlap with the marquee counts, matching
        // Obsidian's selection behavior.
        const hits = doc.nodes.filter(
          (n) =>
            n.x + n.width >= minX &&
            n.x <= maxX &&
            n.y + n.height >= minY &&
            n.y <= maxY,
        );
        const ids = hits.map((n) => n.id);
        setSelected((prev) => {
          if (d.additive) {
            const next = new Set(prev);
            for (const id of ids) next.add(id);
            return next;
          }
          return new Set(ids);
        });
      }
      dragRef.current = null;
      bumpDrag();
      onDragEnd?.();
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [
    addEdge,
    bumpDrag,
    doc.nodes,
    dragRef,
    gridSize,
    hitNodeAt,
    onDragEnd,
    onConnectDropMiss,
    setDoc,
    setSelected,
    setView,
    toWorld,
    viewScale,
  ]);
}
