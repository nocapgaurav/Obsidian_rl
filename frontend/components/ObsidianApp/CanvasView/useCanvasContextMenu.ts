"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ContextMenuItem } from "../ContextMenu";
import { buildCanvasContextMenu, buildMultiSelectMenu } from "./canvasMenus";
import type { PickerMode } from "./CanvasVaultPicker";
import type { CanvasNode, CanvasView as ViewTransform } from "./types";
import type { CanvasSettings } from "./CanvasSettingsMenu";

type Args = {
  doc: { nodes: CanvasNode[] };
  view: ViewTransform;
  size: { w: number; h: number };
  settings: CanvasSettings;
  setSettings: (next: CanvasSettings) => void;
  toWorld: (sx: number, sy: number) => { x: number; y: number };
  addTextCard: (wx: number, wy: number, focus: boolean) => string;
  addGroup: (wx: number, wy: number) => string;
  onUndo: () => void;
  canUndo: boolean;
  /** Live multi-select state. When a right-click lands on a node already
   *  inside this set (size >= 2), the menu switches to the multi-select
   *  variant — matches Obsidian's behavior. */
  selected: Set<string>;
  zoomToSelection: () => void;
  groupSelection: () => void;
  // The picker is opened in spawn-intent from this hook. The richer
  // `groupBackground` purpose lives outside this surface — context-menu
  // entries only ever spawn new cards.
  setPicker: (
    p:
      | {
          purpose: "spawn";
          mode: PickerMode;
          dropAt: { x: number; y: number } | null;
        }
      | null,
  ) => void;
  zoomToNode: (id: string) => void;
  setEditingId: React.Dispatch<React.SetStateAction<string | null>>;
  setSelected: React.Dispatch<React.SetStateAction<Set<string>>>;
  setSelectedEdge: React.Dispatch<React.SetStateAction<string | null>>;
  deleteSelection: () => void;
  /** Direct, id-based removal — bypasses the `selected` closure that
   *  `deleteSelection` reads from. Safe to call from menu actions that
   *  set selection in the same tick. */
  deleteNodeIds: (ids: ReadonlySet<string>) => void;
  /** Opens the convert-to-file dialog for a text node. */
  startConvertToFile: (id: string) => void;
};

export type CtxMenuPayload = {
  x: number;
  y: number;
  nodeId: string | null;
  /** Selection snapshot taken at right-click time. Used by the multi-
   *  select branch so Delete / Zoom / Create group always act on the
   *  exact set the user saw highlighted when they opened the menu,
   *  even if the underlying `selected` state shifts between open and
   *  click. Empty Set for the no-selection background case. */
  snapshot: ReadonlySet<string>;
};

export type CanvasContextMenuState = {
  ctxMenu: CtxMenuPayload | null;
  ctxMenuItems: ContextMenuItem[] | null;
  openBackgroundMenu: (e: React.MouseEvent) => void;
  openNodeMenu: (e: React.MouseEvent, nodeId: string) => void;
  close: () => void;
};

// Owns the right-click menu state and the item list for whatever target
// the user clicked (background vs. specific node). Bundling this together
// keeps CanvasView focused on direct surface rendering.
export function useCanvasContextMenu(args: Args): CanvasContextMenuState {
  const [ctxMenu, setCtxMenu] = useState<CtxMenuPayload | null>(null);

  // Mirror the live selection in a ref so the event handlers below read
  // the absolutely-latest value even if React hasn't yet rendered the
  // updated `args` snapshot (e.g. right-click immediately after a marquee
  // mouseup). Without this we were occasionally seeing the background
  // menu instead of the multi-select menu because args.selected was the
  // previous-render value.
  const selectedRef = useRef<Set<string>>(args.selected);
  useEffect(() => {
    selectedRef.current = args.selected;
  }, [args.selected]);

  const openBackgroundMenu = useCallback(
    (e: React.MouseEvent) => {
      // The previous `e.target !== e.currentTarget` guard was over-strict:
      // children inside the world-transformed wrapper (the absolute layer,
      // the SVG edges layer, the toolbar background area) would bubble the
      // contextmenu up to the canvas root with `target` set to the child,
      // and the right-click silently fell through with no menu shown. We
      // now trust the per-node handler to call `stopPropagation` for clicks
      // it owns, and treat anything that reaches here as a background
      // click. (`defaultPrevented` is the early-out for the rare case
      // where a different ancestor already handled it.)
      if (e.defaultPrevented) return;
      e.preventDefault();
      // If a multi-selection is active, the background right-click should
      // act on that selection (matches Obsidian — right-clicking anywhere
      // inside the marquee bounds keeps the group and shows the multi-
      // select menu). Read from the ref so we're guaranteed to see the
      // latest selection even if React hasn't flushed the rerender yet.
      // ctxMenuItems then picks `buildMultiSelectMenu` via the `__multi__`
      // marker.
      const live = selectedRef.current;
      if (live.size >= 2) {
        setCtxMenu({
          x: e.clientX,
          y: e.clientY,
          nodeId: "__multi__",
          snapshot: new Set(live),
        });
        return;
      }
      args.setSelected(new Set());
      args.setSelectedEdge(null);
      setCtxMenu({
        x: e.clientX,
        y: e.clientY,
        nodeId: null,
        snapshot: new Set(),
      });
    },
    [args],
  );

  const openNodeMenu = useCallback(
    (e: React.MouseEvent, nodeId: string) => {
      e.preventDefault();
      e.stopPropagation();
      // If the right-clicked node is already part of a multi-selection,
      // keep the whole selection intact and switch the menu into multi-
      // select mode. Right-clicking outside the selection (or on a single
      // node) collapses back to selecting only that node. Same ref-read
      // pattern as openBackgroundMenu so a stale args.selected can't fool
      // the multi-hit check.
      const live = selectedRef.current;
      const multiHit = live.has(nodeId) && live.size >= 2;
      if (!multiHit) {
        args.setSelected(new Set([nodeId]));
      }
      args.setSelectedEdge(null);
      setCtxMenu({
        x: e.clientX,
        y: e.clientY,
        nodeId,
        snapshot: multiHit ? new Set(live) : new Set([nodeId]),
      });
    },
    [args],
  );

  const ctxMenuItems = useMemo<ContextMenuItem[] | null>(() => {
    if (!ctxMenu) return null;
    // Multi-select takes priority over the per-node + background menus.
    // Two paths land here:
    //   1. Right-click on a node that's part of a 2+ selection.
    //   2. Right-click on background while a 2+ selection is active
    //      (openBackgroundMenu sets nodeId to the "__multi__" marker).
    // Snapshot-based multi-select detection: anything captured at right-
    // click time with size>=2 lights up the multi-select menu, regardless
    // of what `args.selected` says now. This decouples the menu from any
    // mid-flight selection mutations and guarantees Delete sees the same
    // set the user saw highlighted.
    const snapshot = ctxMenu.snapshot;
    if (snapshot.size >= 2) {
      const ids = new Set(snapshot);
      return buildMultiSelectMenu({
        onZoomToSelection: args.zoomToSelection,
        onCreateGroup: args.groupSelection,
        // Pin to the captured ids so we don't rely on state staying
        // consistent between menu-open and item-click.
        onDelete: () => args.deleteNodeIds(ids),
        readOnly: args.settings.readOnly,
      });
    }
    const node = ctxMenu.nodeId
      ? args.doc.nodes.find((n) => n.id === ctxMenu.nodeId) ?? null
      : null;
    const dropWorld = () =>
      ctxMenu
        ? args.toWorld(ctxMenu.x, ctxMenu.y)
        : {
            x: (args.size.w / 2 - args.view.tx) / args.view.scale,
            y: (args.size.h / 2 - args.view.ty) / args.view.scale,
          };
    const removeById = (id: string) => {
      // Use the id-based removal directly so we don't depend on the
      // `selected` state being already updated within this tick.
      args.deleteNodeIds(new Set([id]));
    };
    return buildCanvasContextMenu({
      node,
      settings: args.settings,
      onToggleSetting: (key) =>
        args.setSettings({ ...args.settings, [key]: !args.settings[key] }),
      spawnTextAtCursor: () => {
        const w = dropWorld();
        args.addTextCard(w.x, w.y, false);
      },
      openNotePicker: () =>
        args.setPicker({ purpose: "spawn", mode: "note", dropAt: dropWorld() }),
      openMediaPicker: () =>
        args.setPicker({ purpose: "spawn", mode: "media", dropAt: dropWorld() }),
      spawnGroupAtCursor: () => {
        const w = dropWorld();
        args.addGroup(w.x, w.y);
      },
      onUndo: args.onUndo,
      canUndo: args.canUndo,
      zoomToNode: args.zoomToNode,
      startEditing: args.setEditingId,
      swapFile: (id) => {
        const n = args.doc.nodes.find((x) => x.id === id);
        if (!n) return;
        args.setPicker({
          purpose: "spawn",
          mode: "note",
          dropAt: { x: n.x + n.width / 2, y: n.y + n.height / 2 },
        });
      },
      convertToFile: args.startConvertToFile,
      removeNode: removeById,
      revealInNavigation: (path) => {
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("obs:reveal-in-files", { detail: { path } }),
          );
        }
      },
      copyPath: (path) => {
        if (typeof navigator !== "undefined") {
          void navigator.clipboard?.writeText(path);
        }
      },
    });
  }, [ctxMenu, args]);

  return {
    ctxMenu,
    ctxMenuItems,
    openBackgroundMenu,
    openNodeMenu,
    close: () => setCtxMenu(null),
  };
}
