"use client";

import { useEffect, type RefObject } from "react";
import type { CanvasView as ViewTransform } from "./types";

type Args = {
  wrapRef: RefObject<HTMLDivElement | null>;
  setView: React.Dispatch<React.SetStateAction<ViewTransform>>;
  minZoom: number;
  maxZoom: number;
};

// Native, non-passive wheel handler — React's synthetic onWheel is passive
// since React 17 which prevents preventDefault() from suppressing the
// browser's own page zoom on Cmd/Ctrl+wheel.
//
// Gesture set matches Obsidian Canvas:
//   - Cmd/Ctrl + wheel  → zoom toward cursor
//   - Shift + wheel     → pan horizontally
//   - Plain wheel       → 2D pan (deltaX + deltaY)
export function useCanvasWheel({ wrapRef, setView, minZoom, maxZoom }: Args): void {
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      if (e.metaKey || e.ctrlKey) {
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        setView((v) => {
          const next = Math.max(minZoom, Math.min(maxZoom, v.scale * factor));
          const k = next / v.scale;
          return {
            scale: next,
            tx: cx - (cx - v.tx) * k,
            ty: cy - (cy - v.ty) * k,
          };
        });
        return;
      }
      if (e.shiftKey) {
        setView((v) => ({ ...v, tx: v.tx - e.deltaY }));
        return;
      }
      setView((v) => ({ ...v, tx: v.tx - e.deltaX, ty: v.ty - e.deltaY }));
    };
    el.addEventListener("wheel", handler, { passive: false });
    return () => el.removeEventListener("wheel", handler);
    // wrapRef ref-object identity is stable; only the dependencies that
    // affect the closure (setView + clamps) need to retrigger.
  }, [wrapRef, setView, minZoom, maxZoom]);
}
