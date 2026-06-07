"use client";

import { useEffect, useRef } from "react";

/**
 * Attach a callback that fires when the user mousedowns outside the returned ref's element.
 * Adapted from rl_components/chat/components/directories/sort-dropdown.tsx (inline pattern).
 *
 * Listens in the capture phase so descendant handlers that call
 * `event.stopPropagation()` (canvas nodes, mini-toolbars, etc.) don't
 * swallow the event before the document hears about it. Without capture
 * the dropdown stays open when the user clicks on any element whose own
 * mousedown handler stops bubbling.
 *
 * Optional `excludeRef` — clicks landing inside the excluded element are
 * NOT treated as outside. Use this for a toggle button that sits next to
 * the dropdown: without it, capture-phase mousedown on the trigger fires
 * onOutside (closing the dropdown), then the trigger's click reopens it,
 * so the dropdown never actually closes (QA round 2 bug 20).
 */
export function useClickOutside<T extends HTMLElement>(
  active: boolean,
  onOutside: () => void,
  excludeRef?: React.RefObject<HTMLElement | null>,
) {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    if (!active) return;
    const handler = (event: MouseEvent) => {
      const target = event.target as Node;
      if (ref.current && ref.current.contains(target)) return;
      if (excludeRef?.current && excludeRef.current.contains(target)) return;
      onOutside();
    };
    document.addEventListener("mousedown", handler, true);
    return () => document.removeEventListener("mousedown", handler, true);
  }, [active, onOutside, excludeRef]);

  return ref;
}
