"use client";

// Singleton host for the hover-preview popover. Mounts ONCE at app root
// (via <HoverPreviewProvider>) and owns the currently-active preview state.
// Per-trigger code uses `usePreviewTrigger()` to attach hover handlers to a
// DOM element; that hook calls `useHoverPreview().show(...)` / `.hide()`
// indirectly via a 350 ms debounce so flying the mouse over text doesn't
// constantly trigger.
//
// Only one preview is visible at a time — `show()` replaces whatever was
// previously open. Mouseleave from BOTH the trigger and the card hides
// the preview (with a small grace window so the cursor can travel into the
// card without dismissal).

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { HoverPreviewCard } from "./HoverPreviewCard";

interface PreviewRequest {
  /** Resolved vault item id (when known up-front). */
  itemId: number | null;
  /** Wikilink target name (used to render "Unresolved" when itemId is null). */
  targetName: string | null;
  /** Anchor rect from the trigger element. */
  anchorRect: { top: number; bottom: number; left: number; right: number };
  /** Stable key — when two adjacent triggers fire show() in quick succession,
   *  we replace rather than dismiss-and-re-show. */
  key: string;
}

interface HoverPreviewContextValue {
  /** Show a preview anchored at `anchorRect`. Replaces any prior preview. */
  show: (request: PreviewRequest) => void;
  /** Schedule a hide. Cancellable via cancelHide() so the user can travel
   *  the cursor into the card before it dismisses. */
  hide: () => void;
  /** Cancel a scheduled hide. Card calls this on mouseenter. */
  cancelHide: () => void;
}

const HoverPreviewContext = createContext<HoverPreviewContextValue | null>(null);

const HIDE_GRACE_MS = 120;

export function HoverPreviewProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<PreviewRequest | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelHide = useCallback(() => {
    if (hideTimerRef.current != null) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const hide = useCallback(() => {
    cancelHide();
    hideTimerRef.current = setTimeout(() => {
      setActive(null);
      hideTimerRef.current = null;
    }, HIDE_GRACE_MS);
  }, [cancelHide]);

  const show = useCallback(
    (request: PreviewRequest) => {
      cancelHide();
      setActive(request);
    },
    [cancelHide],
  );

  const value = useMemo<HoverPreviewContextValue>(
    () => ({ show, hide, cancelHide }),
    [show, hide, cancelHide],
  );

  return (
    <HoverPreviewContext.Provider value={value}>
      {children}
      {active && typeof document !== "undefined"
        ? createPortal(
            <HoverPreviewCard
              key={active.key}
              itemId={active.itemId}
              targetName={active.targetName}
              anchorRect={active.anchorRect}
              onMouseEnter={cancelHide}
              onMouseLeave={hide}
            />,
            document.body,
          )
        : null}
    </HoverPreviewContext.Provider>
  );
}

export function useHoverPreview(): HoverPreviewContextValue {
  const ctx = useContext(HoverPreviewContext);
  if (!ctx) {
    throw new Error("useHoverPreview must be used inside <HoverPreviewProvider>");
  }
  return ctx;
}
