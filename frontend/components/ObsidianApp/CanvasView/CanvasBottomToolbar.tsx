"use client";

import { FileText, Image as ImageIcon, StickyNote } from "lucide-react";

// Insert-media tiles. Click → spawn a fresh card at viewport center.
// Drag → spawn at drop point on the canvas. Both routes are wired in
// CanvasView; this toolbar just dispatches the user gesture.
const tile =
  "w-9 h-9 flex items-center justify-center rounded-md text-obs-textMuted hover:text-obs-textNormal hover:bg-white/[0.06] cursor-pointer";

type Props = {
  onAddTextCard: () => void;
  onAddFileCard: () => void;
  onAddImageCard: () => void;
  onDragStart?: (kind: "text" | "file" | "image", e: React.DragEvent) => void;
};

// Bottom-center floating tray. Three card-creation tiles that match the
// reference: a plain text card, a file/note card, and an image card.
// Click to spawn at viewport center; drag onto the canvas to drop at the
// cursor position.
export function CanvasBottomToolbar({
  onAddTextCard,
  onAddFileCard,
  onAddImageCard,
  onDragStart,
}: Props) {
  return (
    <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1 bg-obs-bgAlt/95 border border-black/40 rounded-md px-1.5 py-1.5 shadow-lg">
      <button
        className={tile}
        aria-label="Add card"
        title="Add card"
        onClick={onAddTextCard}
        draggable={!!onDragStart}
        onDragStart={onDragStart ? (e) => onDragStart("text", e) : undefined}
      >
        <StickyNote className="w-4 h-4" strokeWidth={1.5} />
      </button>
      <button
        className={tile}
        aria-label="Add note"
        title="Add note"
        onClick={onAddFileCard}
        draggable={!!onDragStart}
        onDragStart={onDragStart ? (e) => onDragStart("file", e) : undefined}
      >
        <FileText className="w-4 h-4" strokeWidth={1.5} />
      </button>
      <button
        className={tile}
        aria-label="Add image"
        title="Add image"
        onClick={onAddImageCard}
        draggable={!!onDragStart}
        onDragStart={onDragStart ? (e) => onDragStart("image", e) : undefined}
      >
        <ImageIcon className="w-4 h-4" strokeWidth={1.5} />
      </button>
    </div>
  );
}
