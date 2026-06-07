"use client";

// Per-tab view-mode + editing-mode store.
//
// EditorPane previously held these as local `useState`. That meant the tab
// right-click menu (TabContextMenu) couldn't know whether the focused tab
// was in Reading view or Source mode, so it couldn't render the "✓" tick
// on those menu items. Lifting the state into a provider shared with both
// the editor's three-dot menu AND the tab right-click menu keeps the two
// surfaces in lock-step (toggle in one, tick flips on both).
//
// Per-tab keying: the same Note opened in two tabs can be in different
// modes, so we key by tab id rather than item id.

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type ViewMode = "editing" | "reading";
export type EditingMode = "live" | "source";

interface TabModeEntry {
  viewMode: ViewMode;
  editingMode: EditingMode;
}

interface EditorTabModeContextValue {
  /** Read a tab's modes. Returns `null` if the tab has never been
   *  initialised — callers should fall back to their defaults. */
  getMode: (tabId: number | null) => TabModeEntry | null;
  /** Replace a tab's modes (any unspecified field is left untouched). */
  setMode: (tabId: number, patch: Partial<TabModeEntry>) => void;
  /** Drop a tab's entry (call on tab close to keep the map lean). */
  clearMode: (tabId: number) => void;
}

const EditorTabModeContext = createContext<EditorTabModeContextValue | null>(null);

export function EditorTabModeProvider({ children }: { children: ReactNode }) {
  const [modes, setModes] = useState<Record<number, TabModeEntry>>({});

  const getMode = useCallback(
    (tabId: number | null): TabModeEntry | null => {
      if (tabId == null) return null;
      return modes[tabId] ?? null;
    },
    [modes],
  );

  const setMode = useCallback((tabId: number, patch: Partial<TabModeEntry>) => {
    setModes((prev) => {
      const current = prev[tabId] ?? { viewMode: "editing" as ViewMode, editingMode: "live" as EditingMode };
      const next = { ...current, ...patch };
      if (next.viewMode === current.viewMode && next.editingMode === current.editingMode) {
        return prev;
      }
      return { ...prev, [tabId]: next };
    });
  }, []);

  const clearMode = useCallback((tabId: number) => {
    setModes((prev) => {
      if (!(tabId in prev)) return prev;
      const next = { ...prev };
      delete next[tabId];
      return next;
    });
  }, []);

  const value = useMemo<EditorTabModeContextValue>(
    () => ({ getMode, setMode, clearMode }),
    [getMode, setMode, clearMode],
  );

  return (
    <EditorTabModeContext.Provider value={value}>
      {children}
    </EditorTabModeContext.Provider>
  );
}

/**
 * Read-only view of a tab's modes, with caller-supplied defaults applied
 * when the tab hasn't been initialised yet. Used by TabContextMenu to
 * render the ✓ tick on Reading view / Source mode without owning the
 * state itself.
 */
export function useEditorTabMode(
  tabId: number | null,
  defaults: TabModeEntry,
): TabModeEntry {
  const ctx = useContext(EditorTabModeContext);
  if (!ctx) {
    throw new Error(
      "useEditorTabMode must be used inside <EditorTabModeProvider>",
    );
  }
  return ctx.getMode(tabId) ?? defaults;
}

/**
 * Read + write controller for the focused EditorPane. Exposes the same
 * `[value, setter]` shape as a `useState` pair so the call site reads
 * naturally; EditorPane uses one of these per mode field.
 */
export function useEditorTabModeController(
  tabId: number | null,
  initialDefaults: TabModeEntry,
): {
  viewMode: ViewMode;
  setViewMode: (next: ViewMode | ((prev: ViewMode) => ViewMode)) => void;
  editingMode: EditingMode;
  setEditingMode: (
    next: EditingMode | ((prev: EditingMode) => EditingMode),
  ) => void;
} {
  const ctx = useContext(EditorTabModeContext);
  if (!ctx) {
    throw new Error(
      "useEditorTabModeController must be used inside <EditorTabModeProvider>",
    );
  }
  const entry = (tabId != null ? ctx.getMode(tabId) : null) ?? initialDefaults;

  const setViewMode = useCallback(
    (next: ViewMode | ((prev: ViewMode) => ViewMode)) => {
      if (tabId == null) return;
      const resolved =
        typeof next === "function"
          ? (next as (prev: ViewMode) => ViewMode)(entry.viewMode)
          : next;
      ctx.setMode(tabId, { viewMode: resolved });
    },
    [ctx, tabId, entry.viewMode],
  );

  const setEditingMode = useCallback(
    (next: EditingMode | ((prev: EditingMode) => EditingMode)) => {
      if (tabId == null) return;
      const resolved =
        typeof next === "function"
          ? (next as (prev: EditingMode) => EditingMode)(entry.editingMode)
          : next;
      ctx.setMode(tabId, { editingMode: resolved });
    },
    [ctx, tabId, entry.editingMode],
  );

  return {
    viewMode: entry.viewMode,
    setViewMode,
    editingMode: entry.editingMode,
    setEditingMode,
  };
}
