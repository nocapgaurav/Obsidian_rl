"use client";

import { Check } from "lucide-react";
import { useClickOutside } from "@/hooks/useClickOutside";

export type CanvasSettings = {
  snapToGrid: boolean;
  snapToObjects: boolean;
  readOnly: boolean;
};

type Props = {
  settings: CanvasSettings;
  onChange: (next: CanvasSettings) => void;
  onClose: () => void;
  /** Where to anchor the popover. Rendered as absolute-positioned within
   *  the canvas wrap; coordinates are screen-space relative to the wrap. */
  anchor: { top: number; right: number };
};

const row =
  "flex items-center gap-2 px-3 py-1.5 text-[13px] text-obs-textNormal hover:bg-white/[0.04] cursor-pointer select-none";

// Small dropdown that lists the three canvas-level toggles (matches the
// reference: Snap to grid / Snap to objects / Read-only). Mirrors the
// styling of the project's existing inline menus.
export function CanvasSettingsMenu({ settings, onChange, onClose, anchor }: Props) {
  const wrapRef = useClickOutside<HTMLDivElement>(true, onClose);

  const toggle = (key: keyof CanvasSettings) => {
    onChange({ ...settings, [key]: !settings[key] });
  };

  return (
    <div
      ref={wrapRef}
      className="absolute z-40 w-[200px] bg-obs-bgAlt border border-black/40 rounded-md shadow-lg py-1"
      style={{ top: anchor.top, right: anchor.right }}
      onMouseDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <button
        className={row}
        aria-pressed={settings.snapToGrid}
        onClick={() => toggle("snapToGrid")}
      >
        <Check
          className={`w-3.5 h-3.5 shrink-0 ${
            settings.snapToGrid ? "opacity-100" : "opacity-0"
          }`}
          strokeWidth={2}
        />
        <span>Snap to grid</span>
      </button>
      <button
        className={row}
        aria-pressed={settings.snapToObjects}
        onClick={() => toggle("snapToObjects")}
      >
        <Check
          className={`w-3.5 h-3.5 shrink-0 ${
            settings.snapToObjects ? "opacity-100" : "opacity-0"
          }`}
          strokeWidth={2}
        />
        <span>Snap to objects</span>
      </button>
      <button
        className={row}
        aria-pressed={settings.readOnly}
        onClick={() => toggle("readOnly")}
      >
        <Check
          className={`w-3.5 h-3.5 shrink-0 ${
            settings.readOnly ? "opacity-100" : "opacity-0"
          }`}
          strokeWidth={2}
        />
        <span>Read-only</span>
      </button>
    </div>
  );
}
