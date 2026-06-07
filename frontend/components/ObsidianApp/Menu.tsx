"use client";

import type { LucideIcon } from "lucide-react";
import { Check, ChevronRight } from "lucide-react";
import type { ComponentType, CSSProperties, SVGProps } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useClickOutside } from "@/hooks/useClickOutside";

// Walk up from the trigger looking for the closest ancestor that clips
// overflow — that's the split-pane / leaf the trigger lives in. Used to
// keep the dropdown contained inside its own pane so it doesn't overlap
// the next split below or extend past the workspace bottom. Returns null
// when no such ancestor exists (single-leaf title-bar case).
//
// Ancestors shorter than `MIN_CLIP_HEIGHT` are skipped: e.g. the
// WorkspaceStatusBar is only 28 px tall AND uses `overflow-hidden` (to
// truncate the file name), but no realistic menu fits in 28 px — clamping
// to it would push the dropdown off-screen and the click would look like
// a no-op. Skipping it lets the next larger clip ancestor (or the
// viewport fallback) take over.
const MIN_CLIP_HEIGHT = 80;
function findClippingAncestor(el: HTMLElement | null): HTMLElement | null {
  let cur: HTMLElement | null = el;
  while (cur && cur !== document.body) {
    const style = window.getComputedStyle(cur);
    if (style.overflow === "hidden" || style.overflowY === "hidden") {
      if (cur.getBoundingClientRect().height >= MIN_CLIP_HEIGHT) {
        return cur;
      }
    }
    cur = cur.parentElement;
  }
  return null;
}

// Accepts both lucide-react's `LucideIcon` (forwardRef + $$typeof) and our
// plain-function SVG components from `@/components/icons/AppIcons`.
export type MenuIcon =
  | LucideIcon
  | ComponentType<SVGProps<SVGSVGElement> & { strokeWidth?: number }>;

export type MenuItem =
  | {
      kind: "item";
      label: string;
      icon?: MenuIcon;
      onSelect?: () => void;
      checked?: boolean;
      danger?: boolean;
      hasSubmenu?: boolean;
      disabled?: boolean;
    }
  | { kind: "separator" };

type Props = {
  open: boolean;
  onClose: () => void;
  items: MenuItem[];
  /** Tailwind position classes for the floating panel relative to the anchor's `relative` container. */
  position?: string;
  width?: number;
};

/**
 * Generic floating dropdown menu. Pattern adapted from
 * rl_components/chat/components/directories/sort-dropdown.tsx, but built without
 * Radix since this project doesn't depend on it. Candidate to upstream.
 *
 * Renders through a `document.body` portal with `position: fixed`, so the
 * dropdown escapes any ancestor `overflow-hidden` (LeafContent uses it to
 * clip the editor viewport — without portaling, the tab-overflow menu was
 * being cropped at the leaf's bottom edge when a split pane was active).
 * The position is computed from the anchor's bounding rect and auto-flips
 * upward when there isn't room below. Bug 162.
 */
export function Menu({
  open,
  onClose,
  items,
  position = "right-0 top-full mt-1",
  width = 240,
}: Props) {
  const ref = useClickOutside<HTMLDivElement>(open, onClose);
  // Anchor stub rendered inline so we know where the chevron is. Its
  // parentElement is the `relative` wrapper the caller put around the
  // trigger button — same anchor the previous `absolute` placement used.
  const anchorRef = useRef<HTMLSpanElement>(null);
  // Callers that pass a custom `position` (e.g. status-bar mode picker
  // which already opens upward via `bottom-full`) keep the legacy inline
  // absolute rendering — they're anchored to small, fixed containers
  // without any clipping ancestor in play.
  const usesDefaultDown = position === "right-0 top-full mt-1";
  const [coords, setCoords] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    if (!usesDefaultDown) return;
    const anchor = anchorRef.current?.parentElement;
    const menu = ref.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const menuHeight = menu?.offsetHeight ?? 0;
    // Constrain to the leaf the trigger lives in (the closest ancestor
    // with `overflow: hidden` — LeafContent uses it as its clipping
    // edge). Without this clamp the dropdown would extend past the
    // bottom of its own split pane and overlap the next pane's chrome
    // when the workspace is split. Falls back to the viewport when no
    // clipping ancestor exists (e.g. title bar in single-leaf mode).
    const clipBoundary = findClippingAncestor(anchor)?.getBoundingClientRect();
    const topBound = clipBoundary ? clipBoundary.top : 0;
    const bottomBound = clipBoundary ? clipBoundary.bottom : window.innerHeight;
    const spaceBelow = bottomBound - rect.bottom;
    const spaceAbove = rect.top - topBound;
    // Right-align under the trigger by default (matches the old
    // `right-0 top-full` Tailwind anchor). Flip up when there isn't
    // room below AND there's strictly more room above; otherwise stay
    // below and let `maxHeight` clamp the menu inside its pane.
    const right = Math.max(8, window.innerWidth - rect.right);
    if (menuHeight > spaceBelow && spaceAbove > spaceBelow) {
      setCoords({
        position: "fixed",
        right,
        bottom: window.innerHeight - rect.top + 4,
        // -8 leaves a small breathing margin inside the pane.
        maxHeight: Math.max(80, spaceAbove - 8),
        width,
      });
    } else {
      setCoords({
        position: "fixed",
        right,
        top: rect.bottom + 4,
        maxHeight: Math.max(80, spaceBelow - 8),
        width,
      });
    }
  }, [open, items.length, usesDefaultDown, ref, width]);

  if (!open) {
    return null;
  }

  // When no row in the menu carries an icon, drop the leading icon column
  // entirely so labels sit flush against the menu's left padding. Keeps the
  // icon-column alignment when at least one row has an icon.
  const anyIcons = items.some((it) => it.kind === "item" && !!it.icon);

  const menuChildren = items.map((item, idx) => {
    if (item.kind === "separator") {
      return <div key={`sep-${idx}`} className="my-1 border-t border-white/[0.06]" />;
    }
    const Icon = item.icon;
    return (
      <button
        key={`${item.label}-${idx}`}
        disabled={item.disabled}
        onClick={() => {
          if (item.disabled) return;
          item.onSelect?.();
          onClose();
        }}
        className={`w-full flex items-center gap-2 px-3 py-1.5 text-left ${
          item.disabled
            ? "text-obs-textFaint cursor-not-allowed"
            : item.danger
            ? "text-obs-red hover:bg-white/[0.04]"
            : "text-obs-textNormal hover:bg-white/[0.04]"
        }`}
      >
        {anyIcons ? (
          Icon ? (
            <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
          ) : (
            <span className="w-3.5 h-3.5 shrink-0" />
          )
        ) : null}
        <span className="flex-1 truncate">{item.label}</span>
        {item.checked ? (
          <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
        ) : item.hasSubmenu ? (
          <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
        ) : null}
      </button>
    );
  });

  // `max-h-[80vh] overflow-y-auto` keeps the dropdown inside the viewport
  // as an ultimate fallback when even the larger of the two sides is
  // smaller than the menu's natural height.
  const menuClass =
    "z-30 rounded-md bg-obs-bgAlt border border-black/40 shadow-lg py-1 text-[12.5px] max-h-[80vh] overflow-y-auto";

  if (!usesDefaultDown) {
    // Legacy inline placement — used by callers that explicitly anchor
    // upward / sideways within a small, non-clipped container.
    return (
      <div
        ref={ref}
        className={`absolute ${position} ${menuClass}`}
        style={{ width }}
      >
        {menuChildren}
      </div>
    );
  }

  // First render before useLayoutEffect runs we don't yet have coords;
  // render the menu fully invisible so we can measure it without a flash.
  const portalStyle: CSSProperties = coords ?? {
    position: "fixed",
    top: -9999,
    left: -9999,
    width,
    visibility: "hidden",
  };

  // The portal anchor stub stays in the original tree so `parentElement`
  // gives us the trigger's `relative` wrapper for measurement.
  return (
    <>
      <span ref={anchorRef} className="hidden" aria-hidden />
      {typeof document !== "undefined"
        ? createPortal(
            <div ref={ref} className={menuClass} style={portalStyle}>
              {menuChildren}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
