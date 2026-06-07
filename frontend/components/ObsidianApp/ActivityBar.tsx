"use client";

import { type ComponentType, useEffect, useState } from "react";
import {
  Calendar,
  Check,
  FileSearch,
  Files,
  GitFork,
  type IconProps,
  LayoutGrid,
  LayoutList,
  PanelLeft,
  Terminal,
} from "@/components/icons/AppIcons";

type AppIcon = ComponentType<IconProps>;



export type RibbonAction =
  | "switcher"
  | "graph"
  | "canvas"
  | "daily"
  | "template"
  | "command"
  | "base";

type RibbonItem = { key: RibbonAction; label: string; Icon: AppIcon };

const RIBBON_ITEMS: RibbonItem[] = [
  { key: "switcher", label: "Open quick switcher", Icon: FileSearch },
  { key: "graph", label: "Open graph view", Icon: GitFork },
  { key: "canvas", label: "Create new canvas", Icon: LayoutGrid },
  { key: "daily", label: "Open today's daily note", Icon: Calendar },
  { key: "template", label: "Insert template", Icon: Files },
  { key: "command", label: "Open command palette", Icon: Terminal },
  { key: "base", label: "Create new base", Icon: LayoutList },
];

type Props = {
  visible: Record<RibbonAction, boolean>;
  leftCollapsed: boolean;
  onAction: (action: RibbonAction) => void;
  onToggleVisible: (action: RibbonAction) => void;
  onHide: () => void;
  onToggleLeft: () => void;
};

export function ActivityBar({ visible, leftCollapsed, onAction, onToggleVisible, onHide, onToggleLeft }: Props) {
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!ctxMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCtxMenu(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [ctxMenu]);

  return (
    <>
      <div
        className="w-[48px] flex flex-col items-center pt-2 gap-0.5 bg-obs-bgSecondary border-r border-black/30"
        onContextMenu={(e) => {
          e.preventDefault();
          setCtxMenu({ x: e.clientX, y: e.clientY });
        }}
      >
       
         
        {RIBBON_ITEMS.filter((item) => visible[item.key]).map(({ key, label, Icon }) => (
          <button
            key={key}
            aria-label={label}
            title={label}
            onClick={() => onAction(key)}
            className="w-8 h-8 flex items-center justify-center rounded text-obs-textMuted hover:text-obs-textNormal hover:bg-white/[0.067]"
          >
            <Icon className="w-[18px] h-[18px]" strokeWidth={1.5} />
          </button>
        ))}
      </div>

      {ctxMenu ? (
        <div
          className="fixed inset-0 z-50"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setCtxMenu(null);
          }}
        >
          <div
            className="absolute bg-obs-bgAlt border border-black/40 rounded-md shadow-lg py-1 text-[12.5px] w-[240px] max-h-[70vh] overflow-auto"
            style={{
              left: Math.max(8, Math.min(ctxMenu.x, window.innerWidth - 248)),
              top: Math.max(8, Math.min(ctxMenu.y, window.innerHeight - 8)),
              transform:
                ctxMenu.y > window.innerHeight * 0.7
                  ? "translateY(-100%)"
                  : undefined,
            }}
          >
            {RIBBON_ITEMS.map(({ key, label, Icon }) => (
              <button
                key={key}
                onClick={() => {
                  onToggleVisible(key);
                  setCtxMenu(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-obs-textNormal hover:bg-white/[0.04]"
              >
                <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                <span className="flex-1 truncate">{label}</span>
                {visible[key] ? (
                  <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                ) : null}
              </button>
            ))}
            <div className="my-1 border-t border-white/[0.06]" />
            <button
              onClick={() => {
                onHide();
                setCtxMenu(null);
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-obs-textNormal hover:bg-white/[0.04]"
            >
              <PanelLeft className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
              <span className="flex-1 truncate">Hide ribbon</span>
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
