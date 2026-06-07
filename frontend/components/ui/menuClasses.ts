// Shared Obsidian-themed class strings for both DropdownMenu (button trigger)
// and ContextMenu (right-click trigger). Keep these in sync if you tweak look.

export const menuSurfaceClasses: string =
  "z-50 min-w-[200px] overflow-hidden rounded-md border border-black/50 bg-[#2a2a2a] p-1 text-obs-textNormal shadow-[0_10px_30px_rgba(0,0,0,0.5)]";

// Density matches Obsidian: ~24 px row height with 13 px font, tight 3 px
// vertical padding so groups feel compact rather than airy. Disabled rows
// drop opacity, suppress focus highlighting, and switch the cursor to ⊘
// (`not-allowed`). `pointer-events-none` is intentionally NOT used here —
// it would block hover, which prevents the not-allowed cursor from applying.
// Radix still ignores selection / keyboard activation because the item
// carries the `data-disabled` attribute when its `disabled` prop is set.
export const menuItemClasses: string =
  "relative flex select-none items-center rounded-[4px] px-2.5 py-[3px] text-[13px] outline-none transition-colors cursor-default focus:bg-[#2962d4] focus:text-white data-[highlighted]:bg-[#2962d4] data-[highlighted]:text-white data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[disabled]:focus:bg-transparent data-[disabled]:focus:text-current data-[disabled]:data-[highlighted]:bg-transparent data-[disabled]:data-[highlighted]:text-current";

export const menuSubTriggerOpenClasses: string =
  "data-[state=open]:bg-[#2962d4] data-[state=open]:text-white";

export const menuSeparatorClasses: string = "-mx-1 my-1 h-px bg-white/10";
