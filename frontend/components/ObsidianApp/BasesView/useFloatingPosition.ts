"use client";

// Shared positioning hook for filter-popover sub-dropdowns. Computes
// viewport-fixed coordinates anchored to a trigger element so the
// floating list can escape its parent's `overflow: auto` (which would
// otherwise clip it — the FilterPopover has scroll for tall content
// and was clipping every nested dropdown that anchored with
// `position: absolute`).
//
// Behaviour:
//   • Anchors to the trigger's bottom edge by default.
//   • Auto-flips to anchor above the trigger when there's not enough
//     room below (`spaceBelow < listHeight && spaceAbove > spaceBelow`).
//   • Horizontally clamps to keep the dropdown inside the viewport.
//   • Width: explicit `width` arg wins, else matches the trigger.
//   • Re-runs on `resize` and on any ancestor scroll (capture phase).

import { useEffect, useLayoutEffect, useRef, useState } from "react";

// Scroll lock: while a popover is open, prevent the page (and any ancestor
// scroller) from scrolling. Scrolling INSIDE the popover (its own overflow
// region for long lists) still works because we allow events whose target
// is inside `containerRef`. The Bases toolbar lives inside the editor's
// scrollable pane; without this lock, scrolling the pane would either
// leave the popover stranded at stale viewport coords or force a close.
// Blocking outer scroll keeps the popover anchored until the user
// explicitly dismisses it.
export function useScrollLock(
  active: boolean,
  containerRef: React.RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!active) return;
    function isInsideAllowed(target: EventTarget | null): boolean {
      const node = containerRef.current;
      if (!node) return false;
      return target instanceof Node && node.contains(target);
    }
    function preventOuter(e: Event) {
      if (isInsideAllowed(e.target)) return;
      // `passive: false` registration below is what makes this preventable.
      if (e.cancelable) e.preventDefault();
    }
    function preventKeyScroll(e: KeyboardEvent) {
      if (isInsideAllowed(e.target)) return;
      const SCROLL_KEYS = new Set([
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "PageUp",
        "PageDown",
        "Home",
        "End",
        " ",
        "Spacebar",
      ]);
      if (SCROLL_KEYS.has(e.key)) e.preventDefault();
    }
    const wheelOpts: AddEventListenerOptions = { passive: false, capture: true };
    const touchOpts: AddEventListenerOptions = { passive: false, capture: true };
    const keyOpts: AddEventListenerOptions = { capture: true };
    window.addEventListener("wheel", preventOuter, wheelOpts);
    window.addEventListener("touchmove", preventOuter, touchOpts);
    window.addEventListener("keydown", preventKeyScroll, keyOpts);
    return () => {
      window.removeEventListener("wheel", preventOuter, wheelOpts);
      window.removeEventListener("touchmove", preventOuter, touchOpts);
      window.removeEventListener("keydown", preventKeyScroll, keyOpts);
    };
  }, [active, containerRef]);
}

// Resolve fixed-position coords for a popover anchored to a trigger rect.
// Auto-flips above the trigger when there isn't enough room below.
// Returns the chosen `top`, the clamped `left`, the available height for
// the chosen side, and which side was picked.
export interface PopoverPlacement {
  top: number;
  left: number;
  maxHeight: number;
  placeAbove: boolean;
}
export function computePopoverPlacement(
  anchor: { left: number; top: number; bottom: number },
  width: number,
  options?: { gap?: number; pad?: number; estimatedHeight?: number },
): PopoverPlacement {
  const GAP = options?.gap ?? 4;
  const PAD = options?.pad ?? 8;
  const estimatedHeight = options?.estimatedHeight ?? 300;
  const W = typeof window !== "undefined" ? window.innerWidth : 1200;
  const H = typeof window !== "undefined" ? window.innerHeight : 800;
  const spaceBelow = H - anchor.bottom - GAP - PAD;
  const spaceAbove = anchor.top - GAP - PAD;
  // Flip above only when below is too tight AND above has more headroom.
  const placeAbove = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
  const maxLeft = W - width - PAD;
  const left = Math.max(PAD, Math.min(anchor.left, maxLeft));
  const usable = placeAbove ? spaceAbove : spaceBelow;
  const top = placeAbove
    ? Math.max(PAD, anchor.top - Math.min(estimatedHeight, usable) - GAP)
    : anchor.bottom + GAP;
  return { top, left, maxHeight: Math.max(120, usable), placeAbove };
}

interface FloatingCoords {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  placeAbove: boolean;
}

export function useFloatingPosition(
  triggerRef: React.RefObject<HTMLElement | null>,
  open: boolean,
  options?: { width?: number; gap?: number; pad?: number },
) {
  const listRef = useRef<HTMLUListElement | null>(null);
  const [coords, setCoords] = useState<FloatingCoords | null>(null);
  const explicitWidth = options?.width;
  const GAP = options?.gap ?? 4;
  const PAD = options?.pad ?? 8;

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    const trigger = triggerRef.current;
    if (!trigger) return;
    const reposition = () => {
      const tRect = trigger.getBoundingClientRect();
      const list = listRef.current;
      const listHeight = list?.offsetHeight ?? 260;
      const width = explicitWidth ?? list?.offsetWidth ?? tRect.width;
      const viewportH = window.innerHeight;
      const viewportW = window.innerWidth;
      const spaceBelow = viewportH - tRect.bottom - GAP - PAD;
      const spaceAbove = tRect.top - GAP - PAD;
      // Prefer the side with MORE room. With this rule, an input that
      // sits near the bottom of the FilterPopover (e.g. the value field
      // in a "This view" nested-group clause) flips above instead of
      // getting clipped to the few pixels of `spaceBelow` left between
      // the trigger and the viewport edge. Tie → below.
      const placeAbove = spaceAbove > spaceBelow;
      // Clamp the popup height to the space actually available on the
      // chosen side. NO artificial floor — otherwise the list overflows
      // the viewport when room is tight and gets visually clipped
      // (which is why the bug "fixed" itself when the user resized the
      // window: a bigger viewport just made the floor stop overflowing).
      const available = placeAbove ? spaceAbove : spaceBelow;
      const maxHeight = Math.max(60, Math.min(available, 280));
      const idealLeft = tRect.left;
      const maxLeft = viewportW - width - PAD;
      const left = Math.max(PAD, Math.min(idealLeft, maxLeft));
      const top = placeAbove
        ? Math.max(PAD, tRect.top - Math.min(listHeight, maxHeight) - GAP)
        : tRect.bottom + GAP;
      setCoords({ top, left, width, maxHeight, placeAbove });
    };
    reposition();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open, triggerRef, explicitWidth, GAP, PAD]);

  return { listRef, coords };
}
