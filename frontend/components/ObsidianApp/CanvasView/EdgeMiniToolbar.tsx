"use client";

import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Minus,
  Palette,
  ScanSearch,
  SquarePen,
  SquareX,
  Trash2,
} from "lucide-react";
import { useState } from "react";

import { useClickOutside } from "@/hooks/useClickOutside";

import { resolveColor } from "./types";

export type EdgeDirection = "nondirectional" | "unidirectional" | "bidirectional";

type Props = {
  onRemove: () => void;
  onSetColor: (color: string | undefined) => void;
  onZoomTo: () => void;
  /** Current direction of the edge — drives the ✓ in the direction
   *  submenu. */
  direction: EdgeDirection;
  /** Pick a new direction. The caller updates `fromEnd` / `toEnd`
   *  accordingly (none/none, none/arrow, arrow/arrow). */
  onSetDirection: (direction: EdgeDirection) => void;
  onEdit: () => void;
  /** When the edge already has a label, an extra "remove label" button
   *  is shown. Omit (or pass `undefined`) and the button disappears. */
  onRemoveLabel?: () => void;
};

const PRESET_COLORS = ["1", "2", "3", "4", "5", "6"];

const iconBtn =
  "w-7 h-7 flex items-center justify-center rounded text-obs-textMuted hover:text-obs-textNormal hover:bg-white/[0.067]";

// Floating mini-toolbar above the selected edge. Mirrors NodeMiniToolbar's
// layout but with edge-specific actions: Remove, Color, Zoom, flip arrow
// direction, Edit label.
export function EdgeMiniToolbar({
  onRemove,
  onSetColor,
  onZoomTo,
  direction,
  onSetDirection,
  onEdit,
  onRemoveLabel,
}: Props) {
  const [popover, setPopover] = useState<"none" | "color" | "direction">("none");
  const wrapRef = useClickOutside<HTMLDivElement>(popover !== "none", () =>
    setPopover("none"),
  );

  return (
    <div
      ref={wrapRef}
      // Toolbar interactions must not bubble to the canvas surface —
      // otherwise the click would start a pan / marquee drag.
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="relative flex items-center gap-0.5 bg-obs-bgAlt border border-black/40 rounded-md px-1 py-1 shadow-lg whitespace-nowrap">
        <button
          className={iconBtn}
          aria-label="Remove"
          title="Remove"
          onClick={onRemove}
        >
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
          onClick={onZoomTo}
        >
          <ScanSearch className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          className={iconBtn}
          aria-label="Arrow direction"
          title="Arrow direction"
          onClick={() =>
            setPopover((p) => (p === "direction" ? "none" : "direction"))
          }
        >
          {direction === "nondirectional" ? (
            <Minus className="w-4 h-4" strokeWidth={1.5} />
          ) : direction === "bidirectional" ? (
            <ArrowLeftRight className="w-4 h-4" strokeWidth={1.5} />
          ) : (
            <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
          )}
        </button>
        {/* Remove-label button — only renders when this edge actually
            carries a label. Clears the label but keeps the edge itself,
            so the user can drop the chip without nuking the connection. */}
        {onRemoveLabel ? (
          <button
            className={iconBtn}
            aria-label="Remove label"
            title="Remove label"
            onClick={onRemoveLabel}
          >
            <SquareX className="w-4 h-4" strokeWidth={1.5} />
          </button>
        ) : null}
        <button
          className={`${iconBtn} opacity-50 cursor-not-allowed`}
          aria-label="Edit label"
          aria-disabled
          title="Edit label"
          disabled
        >
          <SquarePen className="w-4 h-4" strokeWidth={1.5} />
        </button>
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

      {popover === "direction" ? (
        <div className="absolute top-full mt-1 left-1/2 -translate-x-1/2 min-w-[210px] bg-obs-bgAlt border border-black/40 rounded-md py-1.5 shadow-lg text-[13px] text-obs-textNormal">
          {(
            [
              { id: "nondirectional", label: "Nondirectional", icon: Minus },
              { id: "unidirectional", label: "Unidirectional", icon: ArrowRight },
              { id: "bidirectional", label: "Bidirectional", icon: ArrowLeftRight },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-white/[0.067] text-left"
              onClick={() => {
                onSetDirection(id);
                setPopover("none");
              }}
            >
              <Icon className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span className="flex-1">{label}</span>
              {direction === id ? (
                <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
