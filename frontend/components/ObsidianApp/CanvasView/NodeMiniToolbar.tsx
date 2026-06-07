"use client";

import {
  AlignStartHorizontal,
  Image as ImageIcon,
  Palette,
  ScanSearch,
  SquarePen,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { useClickOutside } from "@/hooks/useClickOutside";
import { AlignSubmenu, type AlignAction } from "./AlignSubmenu";
import { resolveColor } from "./types";

export type MiniToolbarKind = "text" | "file" | "group";

type Props = {
  kind: MiniToolbarKind;
  onRemove: () => void;
  onSetColor: (color: string | undefined) => void;
  onZoomTo: () => void;
  /** Text: enter edit mode. Group: edit label. File: not shown. */
  onEdit?: () => void;
  /** Group-only callbacks. */
  onAlign?: (action: AlignAction) => void;
  onSetBackground?: () => void;
};

const PRESET_COLORS = ["1", "2", "3", "4", "5", "6"];

const iconBtn =
  "w-7 h-7 flex items-center justify-center rounded text-obs-textMuted hover:text-obs-textNormal hover:bg-white/[0.067]";

// Floating mini-toolbar above the selected card. Icon set varies by kind:
//   - text:  Remove · Set color · Zoom · Edit
//   - file:  Remove · Set color · Zoom
//   - group: Remove · Set color · Zoom · Align · Edit label · Set background
export function NodeMiniToolbar({
  kind,
  onRemove,
  onSetColor,
  onZoomTo,
  onEdit,
  onAlign,
  onSetBackground,
}: Props) {
  const [popover, setPopover] = useState<"none" | "color" | "align">("none");
  // Closes whichever popover is open on outside click.
  const wrapRef = useClickOutside<HTMLDivElement>(popover !== "none", () =>
    setPopover("none"),
  );

  const isGroup = kind === "group";
  const editTitle = isGroup ? "Edit label" : "Edit";
  // Show Edit only when the parent supplied an `onEdit` handler. That
  // gates the affordance per node-kind without this component needing
  // to know which file embeds are editable — NodeCard withholds onEdit
  // for `.base` and other non-source-editable embeds.
  const showEditButton =
    !!onEdit && (kind === "text" || kind === "group" || kind === "file");
  // File-kind nodes (vault-dragged notes) display the Edit button too so
  // the toolbar matches the original Obsidian shape, but editing the
  // referenced note inline from the canvas isn't implemented yet — the
  // button stays visible but disabled to mark intent.
  const editDisabled = kind === "file";

  return (
    <div
      ref={wrapRef}
      className="absolute left-1/2 -top-11 -translate-x-1/2"
      // Toolbar interactions must not bubble to the card wrapper — otherwise
      // every button click would also start a node drag.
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
          onClick={onZoomTo}
        >
          <ScanSearch className="w-4 h-4" strokeWidth={1.5} />
        </button>

        {isGroup ? (
          <button
            className={iconBtn}
            aria-label="Align"
            title="Align"
            onClick={() => setPopover((p) => (p === "align" ? "none" : "align"))}
          >
            <AlignStartHorizontal className="w-4 h-4" strokeWidth={1.5} />
          </button>
        ) : null}

        {showEditButton ? (
          <button
            className={iconBtn}
            aria-label={editTitle}
            title={editTitle}
            onClick={onEdit}
          >
            <SquarePen className="w-4 h-4" strokeWidth={1.5} />
          </button>
        ) : null}

        {isGroup ? (
          <button
            className={iconBtn}
            aria-label="Set background"
            title="Set background"
            onClick={onSetBackground}
          >
            <ImageIcon className="w-4 h-4" strokeWidth={1.5} />
          </button>
        ) : null}

        {popover === "align" && onAlign ? (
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
