"use client";

import { useCallback } from "react";
import { nodesBounds } from "./geometry";
import type { CanvasNode, CanvasView as ViewTransform } from "./types";

type Args = {
  size: { w: number; h: number };
  setView: React.Dispatch<React.SetStateAction<ViewTransform>>;
  nodes: readonly CanvasNode[];
  minZoom: number;
  maxZoom: number;
};

export type CanvasZoomAPI = {
  zoomBy: (factor: number) => void;
  fitToView: () => void;
  zoomToNode: (id: string) => void;
};

// Camera helpers used by the toolbars + the per-node mini-toolbar. Pulled
// out of CanvasView so the surface area stays manageable; all three share
// the same screen-space margin convention so the framing feels uniform.
export function useCanvasZoom({
  size,
  setView,
  nodes,
  minZoom,
  maxZoom,
}: Args): CanvasZoomAPI {
  const zoomBy = useCallback(
    (factor: number) => {
      setView((v) => {
        const next = Math.max(minZoom, Math.min(maxZoom, v.scale * factor));
        const k = next / v.scale;
        return {
          scale: next,
          tx: size.w / 2 - (size.w / 2 - v.tx) * k,
          ty: size.h / 2 - (size.h / 2 - v.ty) * k,
        };
      });
    },
    [setView, size.w, size.h, minZoom, maxZoom],
  );

  const fitToView = useCallback(() => {
    const bounds = nodesBounds(nodes);
    if (!bounds) {
      setView({ tx: 0, ty: 0, scale: 1 });
      return;
    }
    const margin = 80;
    const bw = bounds.maxX - bounds.minX;
    const bh = bounds.maxY - bounds.minY;
    const sx = (size.w - margin * 2) / Math.max(bw, 1);
    const sy = (size.h - margin * 2) / Math.max(bh, 1);
    const scale = Math.max(minZoom, Math.min(maxZoom, Math.min(sx, sy, 1)));
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    setView({
      scale,
      tx: size.w / 2 - cx * scale,
      ty: size.h / 2 - cy * scale,
    });
  }, [nodes, setView, size.w, size.h, minZoom, maxZoom]);

  // "Zoom to selection" semantically means "bring the selected item into view"
  // — Obsidian centers the node without changing the camera scale. Changing
  // zoom is jarring when there are overlapping cards (other notes appear to
  // sweep into / out of view as the scale shifts). Keep the current zoom
  // level and pan so the target node's center lands at viewport center.
  const zoomToNode = useCallback(
    (id: string) => {
      const node = nodes.find((n) => n.id === id);
      if (!node) return;
      const cx = node.x + node.width / 2;
      const cy = node.y + node.height / 2;
      setView((v) => ({
        scale: v.scale,
        tx: size.w / 2 - cx * v.scale,
        ty: size.h / 2 - cy * v.scale,
      }));
    },
    [nodes, setView, size.w, size.h],
  );

  return { zoomBy, fitToView, zoomToNode };
}
