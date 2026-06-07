"use client";

import {
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  Settings,
  Undo2,
  Redo2,
} from "lucide-react";
import { forwardRef } from "react";

const rail =
  "w-7 h-7 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.067] disabled:opacity-30 disabled:cursor-not-allowed";

type Props = {
  onSettings?: () => void;
  onZoomIn: () => void;
  onResetZoom: () => void;
  onFit: () => void;
  onZoomOut: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
};

// Vertical floating control rail on the right edge. The settings button
// at the top opens the canvas settings popover (Snap to grid / Snap to
// objects / Read-only). The Help button from the reference is intentionally
// omitted — canvas help docs aren't wired and the empty popover would just
// be noise. Forwarded ref lets the parent measure the settings button to
// position the popover next to it.
export const CanvasRightToolbar = forwardRef<HTMLButtonElement, Props>(
  function CanvasRightToolbar(
    {
      onSettings,
      onZoomIn,
      onResetZoom,
      onFit,
      onZoomOut,
      onUndo,
      onRedo,
      canUndo,
      canRedo,
    },
    settingsRef,
  ) {
    return (
      <div className="absolute top-3 right-3 flex flex-col items-center gap-0.5 bg-obs-bgAlt/95 border border-black/40 rounded-md px-1 py-1 shadow-lg">
        <button
          ref={settingsRef}
          className={rail}
          aria-label="Canvas settings"
          title="Canvas settings"
          onClick={onSettings}
        >
          <Settings className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <div className="w-5 h-px bg-white/10 my-1" />
        <button className={rail} aria-label="Zoom in" title="Zoom in" onClick={onZoomIn}>
          <Plus className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          className={rail}
          aria-label="Reset zoom"
          title="Reset zoom"
          onClick={onResetZoom}
        >
          <RotateCcw className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button className={rail} aria-label="Fit to view" title="Fit to view" onClick={onFit}>
          <Maximize2 className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button className={rail} aria-label="Zoom out" title="Zoom out" onClick={onZoomOut}>
          <Minus className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <div className="w-5 h-px bg-white/10 my-1" />
        <button className={rail} aria-label="Undo" title="Undo" onClick={onUndo} disabled={!canUndo}>
          <Undo2 className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button className={rail} aria-label="Redo" title="Redo" onClick={onRedo} disabled={!canRedo}>
          <Redo2 className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>
    );
  },
);
