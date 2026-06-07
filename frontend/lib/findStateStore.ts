"use client";

// Per-tab find/replace state. Stored at module level (keyed by tab id)
// so it survives every EditorPane unmount (switching to graph view and
// back, etc.) while still being independent per tab — opening the find
// bar in tab A doesn't bleed into tab B. The bar persists within a tab
// across note switches and graph-view round-trips; only an explicit X
// or Escape closes it.

import { useSyncExternalStore } from "react";

export type FindMode = "closed" | "find" | "replace";

export type FindState = {
  findMode: FindMode;
  findQuery: string;
  replaceQuery: string;
};

const DEFAULT: FindState = {
  findMode: "closed",
  findQuery: "",
  replaceQuery: "",
};

const stateByTab = new Map<number, FindState>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function getFor(tabId: number | null): FindState {
  if (tabId == null) return DEFAULT;
  return stateByTab.get(tabId) ?? DEFAULT;
}

export function useFindStore(tabId: number | null): FindState {
  // Snapshot is stable per `tabId` for the same underlying state map —
  // useSyncExternalStore reads the current value and re-runs only when
  // `emit()` is called.
  return useSyncExternalStore(
    subscribe,
    () => getFor(tabId),
    () => getFor(tabId),
  );
}

function update(tabId: number | null, patch: Partial<FindState>): void {
  if (tabId == null) return;
  const prev = stateByTab.get(tabId) ?? DEFAULT;
  const next = { ...prev, ...patch };
  if (
    next.findMode === prev.findMode &&
    next.findQuery === prev.findQuery &&
    next.replaceQuery === prev.replaceQuery
  ) {
    return;
  }
  stateByTab.set(tabId, next);
  emit();
}

export function setFindMode(
  tabId: number | null,
  next: FindMode | ((prev: FindMode) => FindMode),
): void {
  if (tabId == null) return;
  const prev = stateByTab.get(tabId) ?? DEFAULT;
  const resolved =
    typeof next === "function"
      ? (next as (p: FindMode) => FindMode)(prev.findMode)
      : next;
  update(tabId, { findMode: resolved });
}

export function setFindQuery(
  tabId: number | null,
  next: string | ((prev: string) => string),
): void {
  if (tabId == null) return;
  const prev = stateByTab.get(tabId) ?? DEFAULT;
  const resolved =
    typeof next === "function"
      ? (next as (p: string) => string)(prev.findQuery)
      : next;
  update(tabId, { findQuery: resolved });
}

export function setReplaceQuery(
  tabId: number | null,
  next: string | ((prev: string) => string),
): void {
  if (tabId == null) return;
  const prev = stateByTab.get(tabId) ?? DEFAULT;
  const resolved =
    typeof next === "function"
      ? (next as (p: string) => string)(prev.replaceQuery)
      : next;
  update(tabId, { replaceQuery: resolved });
}
