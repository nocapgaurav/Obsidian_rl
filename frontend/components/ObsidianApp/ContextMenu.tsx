"use client";

import type { LucideIcon } from "lucide-react";
import type { ComponentType, SVGProps } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronRight } from "lucide-react";

// Accepts both lucide-react's `LucideIcon` (forwardRef + $$typeof) and our
// plain-function SVG components from `@/components/icons/AppIcons`.
export type ContextMenuIcon =
  | LucideIcon
  | ComponentType<SVGProps<SVGSVGElement> & { strokeWidth?: number }>;

export type ContextMenuItem =
  | {
      kind: "item";
      label: string;
      icon?: ContextMenuIcon;
      onSelect?: () => void;
      danger?: boolean;
      disabled?: boolean;
      submenu?: ContextMenuItem[];
      shortcut?: string;
      checked?: boolean;
    }
  | { kind: "separator" };

type Props = {
  open: boolean;
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
  width?: number;
  /** When true, leading icons are stripped (no glyph and no placeholder
   *  column). FileList's file/folder right-click menus use this to match
   *  Obsidian, which renders those menus icon-free. */
  hideIcons?: boolean;
};

type SubState = {
  index: number;
  items: ContextMenuItem[];
  x: number;
  y: number;
};

/**
 * Right-click context menu positioned at viewport coordinates. Edge-aware and
 * supports one level of nested submenus (e.g. "Copy path" → vault / system root).
 * Pattern adapted from rl_components/excel/components/spreadsheet/ContextMenu.
 */
export function ContextMenu({ open, x, y, items, onClose, width = 220, hideIcons = false }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  const [sub, setSub] = useState<SubState | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const newX =
      x + rect.width > window.innerWidth ? Math.max(8, window.innerWidth - rect.width - 8) : x;
    const newY =
      y + rect.height > window.innerHeight
        ? Math.max(8, window.innerHeight - rect.height - 8)
        : y;
    setPos({ x: newX, y: newY });
  }, [open, x, y]);

  useEffect(() => {
    if (!open) setSub(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const openSubFor = (idx: number, item: ContextMenuItem, anchor: HTMLElement) => {
    if (item.kind !== "item" || !item.submenu || item.disabled) {
      setSub(null);
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const SUBMENU_WIDTH = 200;
    // Row height estimate after the row padding tightening. The submenu's
    // container is `max-h-[calc(100vh-16px)] overflow-y-auto`, so an
    // under-estimate just means the bottom edge gets shifted up — it never
    // overflows the viewport.
    const SUBMENU_ROW_PX = 22;
    const estimatedHeight = item.submenu.length * SUBMENU_ROW_PX + 16;
    // Flip horizontally if overflowing the right edge.
    const x =
      rect.right + 2 + SUBMENU_WIDTH > window.innerWidth
        ? Math.max(8, rect.left - SUBMENU_WIDTH - 2)
        : rect.right + 2;
    // Shift vertically if overflowing the bottom edge.
    const y =
      rect.top + estimatedHeight > window.innerHeight
        ? Math.max(8, window.innerHeight - estimatedHeight - 8)
        : rect.top;
    setSub({ index: idx, items: item.submenu, x, y });
  };

  return (
    <div
      className="fixed inset-0 z-50"
      onMouseDown={(e) => {
        const target = e.target as Node;
        const insideMain = ref.current?.contains(target) ?? false;
        const insideSub = subRef.current?.contains(target) ?? false;
        if (insideMain || insideSub) {
          // Swallow mousedown's default action (focus shift + selection
          // collapse) so the editor's contentEditable keeps focus and its
          // ProseMirror selection survives. Without this, clicking Cut/
          // Copy clears the editor selection before the handler runs and
          // `live.getSelection()` returns "" — Cut/Copy silently no-op
          // even though hasSelection said they should fire. Click events
          // still propagate, so the Row's onClick handler runs normally.
          e.preventDefault();
          return;
        }
        // Outside click → close the menu.
        onClose();
      }}
      onContextMenu={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div
        ref={ref}
        className="absolute bg-obs-bgAlt border border-black/40 rounded-md shadow-lg py-1 text-[12px] max-h-[calc(100vh-16px)] overflow-y-auto"
        style={{ left: pos.x, top: pos.y, width }}
      >
        {items.map((item, idx) => (
          <Row
            key={idx}
            idx={idx}
            item={item}
            highlighted={sub?.index === idx}
            hideIcons={hideIcons}
            onHover={(el) => openSubFor(idx, item, el)}
            onClick={() => {
              if (item.kind !== "item" || item.disabled) return;
              if (item.submenu) return; // keep submenu open
              item.onSelect?.();
              onClose();
            }}
          />
        ))}
      </div>

      {sub ? (
        <div
          ref={subRef}
          className="absolute bg-obs-bgAlt border border-black/40 rounded-md shadow-lg py-1 text-[12px] w-[200px] max-h-[calc(100vh-16px)] overflow-y-auto"
          style={{ left: sub.x, top: sub.y }}
        >
          {sub.items.map((item, idx) => (
            <Row
              key={idx}
              idx={idx}
              item={item}
              highlighted={false}
              hideIcons={hideIcons}
              onHover={() => {}}
              onClick={() => {
                if (item.kind !== "item" || item.disabled) return;
                item.onSelect?.();
                onClose();
              }}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Row({
  item,
  highlighted,
  hideIcons,
  onHover,
  onClick,
}: {
  idx: number;
  item: ContextMenuItem;
  highlighted: boolean;
  hideIcons?: boolean;
  onHover: (el: HTMLElement) => void;
  onClick: () => void;
}) {
  if (item.kind === "separator") {
    return <div className="my-0.5 border-t border-white/[0.06]" />;
  }
  const Icon = item.icon;
  return (
    <button
      disabled={item.disabled}
      onMouseEnter={(e) => onHover(e.currentTarget)}
      onClick={onClick}
      className={`w-full flex items-center gap-1.5 px-2.5 py-[3px] text-left ${
        item.disabled
          ? "text-obs-textFaint cursor-not-allowed"
          : item.danger
          ? "text-obs-red hover:bg-white/[0.04]"
          : "text-obs-textNormal hover:bg-white/[0.04]"
      } ${highlighted ? "bg-white/[0.04]" : ""}`}
    >
      {hideIcons ? null : Icon ? (
        <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
      ) : (
        <span className="w-3.5 h-3.5 shrink-0" />
      )}
      <span className="flex-1 truncate">{item.label}</span>
      {item.shortcut ? (
        <span className="text-[11px] text-obs-textFaint ml-2 shrink-0">{item.shortcut}</span>
      ) : null}
      {item.checked ? (
        <Check className="w-3.5 h-3.5 shrink-0 text-obs-textNormal" strokeWidth={2} />
      ) : null}
      {item.submenu ? (
        <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
      ) : null}
    </button>
  );
}
