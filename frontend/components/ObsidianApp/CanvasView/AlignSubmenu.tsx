"use client";

import {
  AlignCenter,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignHorizontalJustifyCenter,
  AlignHorizontalSpaceAround,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  AlignVerticalJustifyCenter,
  AlignVerticalSpaceAround,
  Grid2x2,
  Rows3,
  Columns3,
} from "lucide-react";

export type AlignAction =
  | "align-left"
  | "align-center"
  | "align-right"
  | "align-top"
  | "align-middle"
  | "align-bottom"
  | "arrange-row"
  | "arrange-column"
  | "arrange-grid"
  | "distribute-h"
  | "distribute-v"
  | "justify-h"
  | "justify-v";

type Props = {
  onPick: (action: AlignAction) => void;
};

type Row = { id: AlignAction; label: string; Icon: React.ComponentType<{ className?: string; strokeWidth?: number }> };

// Three logical groups, separated visually. Mirrors the reference exactly:
// horizontal alignment, vertical alignment, arrange/distribute/justify.
const GROUPS: Row[][] = [
  [
    { id: "align-left", label: "Align left", Icon: AlignLeft },
    { id: "align-center", label: "Align center", Icon: AlignCenter },
    { id: "align-right", label: "Align right", Icon: AlignRight },
  ],
  [
    { id: "align-top", label: "Align top", Icon: AlignStartHorizontal },
    { id: "align-middle", label: "Align middle", Icon: AlignCenter },
    { id: "align-bottom", label: "Align bottom", Icon: AlignEndHorizontal },
  ],
  [
    { id: "arrange-row", label: "Arrange in a row", Icon: Columns3 },
    { id: "arrange-column", label: "Arrange in a column", Icon: Rows3 },
    { id: "arrange-grid", label: "Arrange in a grid", Icon: Grid2x2 },
  ],
  [
    { id: "distribute-h", label: "Distribute horizontal spacing", Icon: AlignHorizontalDistributeCenter },
    { id: "distribute-v", label: "Distribute vertical spacing", Icon: AlignVerticalDistributeCenter },
  ],
  [
    { id: "justify-h", label: "Justify horizontally", Icon: AlignHorizontalJustifyCenter },
    { id: "justify-v", label: "Justify vertically", Icon: AlignVerticalJustifyCenter },
  ],
];

// Submenu that opens next to the group mini-toolbar's Align button.
// Keeps every layout action in one place — the parent decides what each
// action does (geometric resolve over the group's children).
export function AlignSubmenu({ onPick }: Props) {
  return (
    <div
      className="absolute top-0 left-full ml-2 w-[260px] bg-obs-bgAlt border border-black/40 rounded-md shadow-lg py-1 z-50"
      onMouseDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {GROUPS.map((group, gi) => (
        <div key={gi}>
          {gi > 0 ? <div className="my-1 border-t border-white/[0.06]" /> : null}
          {group.map(({ id, label, Icon }) => (
            <button
              key={id}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-[13px] text-obs-textNormal hover:bg-white/[0.04]"
              onClick={() => onPick(id)}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
              <span className="text-left">{label}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

// Reserved icon imports we don't end up using directly — keeps tree-shaking
// honest while telegraphing intent if these are needed later.
export {
  AlignStartVertical as _AlignStartVertical,
  AlignEndVertical as _AlignEndVertical,
  AlignHorizontalSpaceAround as _AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround as _AlignVerticalSpaceAround,
};
