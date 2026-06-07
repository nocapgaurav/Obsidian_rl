"use client";

import { useCallback } from "react";

// Shell-level commands ride the `obs:command` bus used by the tab context
// menu. Splits, bookmark-tabs, etc. dispatched from the graph view's More
// menu reach the workspace via this hook.
export function useGraphCommands() {
  const fireCommand = useCallback((commandId: string) => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(
      new CustomEvent("obs:command", { detail: { commandId } }),
    );
  }, []);
  return { fireCommand };
}
