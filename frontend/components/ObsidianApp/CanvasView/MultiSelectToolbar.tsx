"use client";

import {
  AlignStartHorizontal,
  BoxSelect,
  Palette,
  ScanSearch,
  Trash2,
} from "lucide-react";
import { useState } from "react";

import { useClickOutside } from "@/hooks/useClickOutside";

import { AlignSubmenu, type AlignAction } from "./AlignSubmenu";
import { resolveColor } from "./types";

interface Props {
  onRemove: () => void;
  onSetColor: (color: string | undefined) => void;
  onZoomToSelection: () => void;
  onCreateGroup: () => void;
  onAlign: (action: AlignAction) => void;
}

const PRESET_COLORS = ["1", "2", "3", "4", "5", "6"];

const iconBtn =
  "w-7 h-7 flex items-center justify-center rounded text-obs-textMuted hover:text-obs-textNormal hover:bg-white/[0.067]";

// Floating multi-select toolbar — sits above the selection bounding box and
// applies actions to every selected node at once. Icon set mirrors Obsidian:
// Remove · Color · Zoom · Create group · Align.
export function MultiSelectToolbar({
  onRemove,
  onSetColor,
  onZoomToSelection,
  onCreateGroup,
  onAlign,
}: Props) {
  const [popover, setPopover] = useState<"none" | "color" | "align">("none");
  const wrapRef = useClickOutside<HTMLDivElement>(popover !== "none", () =>
    setPopover("none"),
  );

  return (
    <div
      ref={wrapRef}
      // Mousedown on the toolbar must not propagate to the canvas surface,
      // otherwise the click would start a pan / marquee drag.
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="relative flex items-center gap-0.5 bg-obs-bgAlt border border-black/40 rounded-md px-1 py-1 shadow-lg whitespace-nowrap">
        <button className={iconBtn} aria-label="Remove" title="Remove" onClick={onRemove}>
          <Trash2 className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          className={iconBtn}
          aria-label="Set color"
          title="Set color"
          onClick={() => setPopover((p) => (p === "color" ? "none" : "color"))}
        >
          <Palette className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          className={iconBtn}
          aria-label="Zoom to selection"
          title="Zoom to selection"
          onClick={onZoomToSelection}
        >
          <ScanSearch className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          className={iconBtn}
          aria-label="Create group"
          title="Create group"
          onClick={onCreateGroup}
        >
          <BoxSelect className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          className={iconBtn}
          aria-label="Align"
          title="Align"
          onClick={() => setPopover((p) => (p === "align" ? "none" : "align"))}
        >
          <AlignStartHorizontal className="w-4 h-4" strokeWidth={1.5} />
        </button>

        {popover === "align" ? (
          <AlignSubmenu
            onPick={(action) => {
              onAlign(action);
              setPopover("none");
            }}
          />
        ) : null}
      </div>

      {popover === "color" ? (
        <div className="absolute top-full left-1/2 -translate-x-1/2 mt-1 flex items-center gap-1.5 bg-obs-bgAlt border border-black/40 rounded-md px-2 py-1.5 shadow-lg">
          <button
            className="w-5 h-5 rounded-full border border-white/30 bg-transparent text-obs-textFaint text-[10px] flex items-center justify-center hover:bg-white/[0.05]"
            aria-label="Clear color"
            title="Clear color"
            onClick={() => {
              onSetColor(undefined);
              setPopover("none");
            }}
          >
            ⌀
          </button>
          {PRESET_COLORS.map((c) => (
            <button
              key={c}
              className="w-5 h-5 rounded-full border border-white/30 hover:scale-110 transition-transform"
              style={{ backgroundColor: resolveColor(c) ?? "transparent" }}
              aria-label={`Color ${c}`}
              title={`Color ${c}`}
              onClick={() => {
                onSetColor(c);
                setPopover("none");
              }}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
