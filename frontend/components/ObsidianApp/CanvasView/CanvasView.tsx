"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import useSWR from "swr";
import { fetcher, mutationFetcher } from "@/lib/fetcher";
import { usePersistedState } from "@/hooks/usePersistedState";
import { ContextMenu, type ContextMenuItem } from "../ContextMenu";
import { CanvasBottomToolbar } from "./CanvasBottomToolbar";
import { useConvertToFile } from "./useConvertToFile";
import { CanvasEdgesLayer } from "./CanvasEdgesLayer";
import { CanvasRightToolbar } from "./CanvasRightToolbar";
import { CanvasEmptyHint } from "./CanvasEmptyHint";
import { CanvasSettingsMenu } from "./CanvasSettingsMenu";
import { CanvasVaultPicker, type PickerMode } from "./CanvasVaultPicker";
import { NodeCard } from "./NodeCard";
import { MultiSelectToolbar } from "./MultiSelectToolbar";
import { EdgeMiniToolbar } from "./EdgeMiniToolbar";
import { EdgeLabelInput } from "./EdgeLabelInput";
import type { AlignAction } from "./AlignSubmenu";
import { buildCanvasContextMenu } from "./canvasMenus";
import { useCanvasSettings } from "./useCanvasSettings";
import { useCanvasDrag, type DragState } from "./useCanvasDrag";
import { useCanvasHistory } from "./useCanvasHistory";
import { useCanvasKeyboard } from "./useCanvasKeyboard";
import { useCanvasContextMenu } from "./useCanvasContextMenu";
import { useCanvasPersistence } from "./useCanvasPersistence";
import { useCanvasSpawners } from "./useCanvasSpawners";
import { useCanvasWheel } from "./useCanvasWheel";
import { useCanvasZoom } from "./useCanvasZoom";
import { arrowhead, edgePath, sideAnchor } from "./geometry";
import {
  EMPTY_DOC,
  newId,
  parseCanvas,
  resolveColor,
  serializeCanvas,
  type CanvasDoc,
  type CanvasEdge,
  type CanvasNode,
  type CanvasView as ViewTransform,
  type CardSide,
} from "./types";
type ItemDetail = {
  id: number;
  path: string;
  name: string;
  kind: string;
  content: string | null;
};

type Props = {
  itemId: number;
};

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 3;
const GRID_BASE = 24;

export function CanvasView({ itemId }: Props) {
  const { data: detail } = useSWR<ItemDetail>(
    `/api/vault/items/${itemId}`,
    fetcher,
  );
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  // Pan/zoom persists per-canvas — refresh restores the same viewport on
  // the same file. Keyed by item id so each canvas remembers its own view.
  const [view, setView] = usePersistedState<ViewTransform>(
    `canvas:view:${itemId}`,
    { tx: 0, ty: 0, scale: 1 },
  );

  // Live doc state. `lastSavedRef` mirrors the last server-acknowledged JSON
  // so the auto-save effect knows when it needs to PATCH.
  const [doc, setDoc] = useState<CanvasDoc>(EMPTY_DOC);
  const lastSavedRef = useRef<string>("");
  const loadedItemIdRef = useRef<number | null>(null);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  // Constructed after `editingId` so the keyboard handler can defer Cmd+Z
  // to the textarea while a text card is in edit mode — otherwise the
  // canvas snapshot undo races the browser's native textarea undo.
  const history = useCanvasHistory(EMPTY_DOC, setDoc, editingId !== null);
  // Edge currently in label-edit mode (double-click on the edge body or
  // the "Edit label" button in EdgeMiniToolbar both flip this). Only one
  // edge is editable at a time; clicking elsewhere commits + clears.
  const [editingEdgeId, setEditingEdgeId] = useState<string | null>(null);
  // Keep `editingEdgeId` in lockstep with `selectedEdge`. Without this, a
  // background click clears selection (which unmounts the editor input
  // without firing its onBlur), but `editingEdgeId` lingers — and the
  // label-chip render hides any chip whose id matches `editingEdgeId`, so
  // the label visually disappears even though it's still in the data.
  // Reapplying on next select brought it back, which is the "flicker"
  // the user was seeing.
  useEffect(() => {
    if (editingEdgeId && editingEdgeId !== selectedEdge) {
      setEditingEdgeId(null);
    }
  }, [editingEdgeId, selectedEdge]);

  // Space-to-pan: while the spacebar is held the wrapper enters pan mode and
  // any left-mouse drag pans the view instead of placing/selecting. Obsidian
  // uses the same affordance.
  const [spaceHeld, setSpaceHeld] = useState(false);

  // When set, a vault-picker modal is open.
  //
  // - `purpose: "spawn"` is the default — spawn a new file card at `dropAt`
  //   (or viewport center). `dropAt` is in world coordinates.
  // - `purpose: "groupBackground"` opens the media picker from a group's
  //   "Set background" action and writes the picked item's path into the
  //   target group's `background` field instead of creating a new node.
  //
  // The split exists so the same picker UI serves both flows without one
  // intent silently masquerading as the other.
  type PickerState =
    | {
        purpose: "spawn";
        mode: PickerMode;
        dropAt: { x: number; y: number } | null;
        /** When set, the picker was opened from the connect-drop menu —
         *  after spawning the file card, attach a new edge from this
         *  source so the dangling drag the user just released turns into
         *  a real connection. */
        connectFrom?: { node: string; side: CardSide };
      }
    | { purpose: "groupBackground"; mode: "media"; groupId: string };
  const [picker, setPicker] = useState<PickerState | null>(null);

  // Canvas-level settings (snap to grid / snap to objects / read-only),
  // persisted in localStorage so the choice survives reloads and applies
  // across tabs. The gear button on the right rail toggles the popover.
  const [settings, setSettings] = useCanvasSettings();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsBtnRef = useRef<HTMLButtonElement | null>(null);

  const dragRef = useRef<DragState | null>(null);
  // Drag state lives in a ref; bumpDrag forces a render when needed.
  const [, bumpDrag] = useReducer((c: number) => (c + 1) % 1_000_000, 0);

  // Route every structural edit through the undo stack. history.push is
  // deferred via queueMicrotask so React's StrictMode double-invocation of
  // the setDoc updater doesn't push the same step twice.
  const updateDoc = useCallback(
    (next: CanvasDoc | ((prev: CanvasDoc) => CanvasDoc)) => {
      setDoc((prev) => {
        const resolved = typeof next === "function" ? next(prev) : next;
        if (resolved !== prev) queueMicrotask(() => history.push(resolved));
        return resolved;
      });
    },
    [history],
  );

  // Sync doc from server detail. Brand-new item → adopt as start; same item
  // with external changes → adopt only if local state is clean so unsaved
  // edits aren't silently clobbered. Also bail entirely while a drag is in
  // flight: any server-driven adoption during a drag would snap the moving
  // node back to its server position, causing the "things disappear /
  // jump" behavior users see if SWR happens to revalidate mid-gesture.
  useEffect(() => {
    if (!detail) return;
    if (dragRef.current) return;
    const incoming = detail.content ?? "";
    if (detail.id !== loadedItemIdRef.current) {
      loadedItemIdRef.current = detail.id;
      const parsed = parseCanvas(incoming);
      setDoc(parsed);
      history.reset(parsed);
      lastSavedRef.current = incoming;
      setSelected(new Set());
      setSelectedEdge(null);
      setEditingId(null);
      return;
    }
    if (incoming === lastSavedRef.current) return;
    const localSerialized = serializeCanvas(doc);
    if (localSerialized !== lastSavedRef.current) return;
    const parsed = parseCanvas(incoming);
    setDoc(parsed);
    history.reset(parsed);
    lastSavedRef.current = incoming;
    // history excluded from deps — recreating the hook would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, doc]);

  const { saving } = useCanvasPersistence({ itemId, doc, loadedItemIdRef, lastSavedRef });

  // Broadcast the currently-selected file-card's path so the FileList
  // sidebar can mirror the canvas selection (highlight the same file
  // row that's outlined on the canvas). Fires with `null` when no file
  // card is selected — that clears any prior canvas-driven highlight
  // and lets the regular `activeItemId` highlight resume.
  useEffect(() => {
    if (typeof window === "undefined") return;
    let selectedFilePath: string | null = null;
    if (selected.size === 1) {
      const onlyId = [...selected][0]!;
      const node = doc.nodes.find((n) => n.id === onlyId);
      if (node && node.type === "file" && node.file) {
        selectedFilePath = node.file;
      }
    }
    window.dispatchEvent(
      new CustomEvent("obs:canvas-select", {
        detail: { path: selectedFilePath },
      }),
    );
    // Clear on unmount so the sidebar doesn't keep a stale canvas
    // highlight after the user navigates away from the canvas.
    return () => {
      window.dispatchEvent(
        new CustomEvent("obs:canvas-select", { detail: { path: null } }),
      );
    };
  }, [selected, doc.nodes]);

  // Resize observer.
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect;
      setSize({ w: Math.max(200, rect.width), h: Math.max(200, rect.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Screen → world transform. Used by every pointer handler.
  const toWorld = useCallback(
    (sx: number, sy: number) => {
      const rect = wrapRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (sx - rect.left - view.tx) / view.scale,
        y: (sy - rect.top - view.ty) / view.scale,
      };
    },
    [view],
  );

  useCanvasWheel({ wrapRef, setView, minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM });

  // Mutations -----------------------------------------------------------------

  const { addTextCard, addFileCard, addGroup } = useCanvasSpawners({
    updateDoc,
    setSelected,
    setSelectedEdge,
    setEditingId,
  });

  const updateNode = useCallback(
    (id: string, patch: Partial<CanvasNode>) => {
      updateDoc((d) => ({
        ...d,
        nodes: d.nodes.map((n) => (n.id === id ? ({ ...n, ...patch } as CanvasNode) : n)),
      }));
    },
    [updateDoc],
  );

  // Edge mutation helpers — used by the EdgeMiniToolbar (Remove / Color /
  // Flip arrow / Edit label) and by the inline label input.
  const updateEdge = useCallback(
    (id: string, patch: Partial<CanvasEdge>) => {
      updateDoc((d) => ({
        ...d,
        edges: d.edges.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      }));
    },
    [updateDoc],
  );
  const removeEdge = useCallback(
    (id: string) => {
      updateDoc((d) => ({ ...d, edges: d.edges.filter((e) => e.id !== id) }));
      setSelectedEdge(null);
      setEditingEdgeId(null);
    },
    [updateDoc],
  );
  // Set the edge's arrow direction. Maps the three Obsidian options
  // (Nondirectional / Unidirectional / Bidirectional) to fromEnd/toEnd:
  //   - Nondirectional: both none → plain line, no arrowheads
  //   - Unidirectional: from=none, to=arrow → single arrow at the target
  //   - Bidirectional: both arrow → arrowheads on each end
  const setEdgeDirection = useCallback(
    (id: string, direction: "nondirectional" | "unidirectional" | "bidirectional") => {
      updateDoc((d) => ({
        ...d,
        edges: d.edges.map((e) => {
          if (e.id !== id) return e;
          if (direction === "nondirectional") {
            return { ...e, fromEnd: "none", toEnd: "none" };
          }
          if (direction === "bidirectional") {
            return { ...e, fromEnd: "arrow", toEnd: "arrow" };
          }
          return { ...e, fromEnd: "none", toEnd: "arrow" };
        }),
      }));
    },
    [updateDoc],
  );

  // Id-based removal that doesn't depend on the `selected` closure — safe
  // to call from a menu action that just bumped selection in the same tick.
  const deleteNodeIds = useCallback(
    (ids: ReadonlySet<string>) => {
      if (ids.size === 0) return;
      updateDoc((d) => ({
        nodes: d.nodes.filter((n) => !ids.has(n.id)),
        edges: d.edges.filter((e) => !ids.has(e.fromNode) && !ids.has(e.toNode)),
      }));
      setSelected(new Set());
      setSelectedEdge(null);
    },
    [updateDoc],
  );

  const deleteSelection = useCallback(() => {
    if (selected.size > 0) return deleteNodeIds(selected);
    if (selectedEdge) {
      updateDoc((d) => ({ ...d, edges: d.edges.filter((e) => e.id !== selectedEdge) }));
      setSelectedEdge(null);
    }
  }, [selected, selectedEdge, deleteNodeIds, updateDoc]);

  // No de-duplication: per JSONCanvas spec, multiple edges between the
  // same pair are valid. Layer them with different sides/labels as needed.
  const addEdge = useCallback(
    (fromNode: string, fromSide: CardSide, toNode: string, toSide: CardSide) => {
      if (fromNode === toNode) return;
      const edge: CanvasEdge = {
        id: newId(),
        fromNode,
        toNode,
        fromSide,
        toSide,
        toEnd: "arrow",
      };
      updateDoc((d) => ({ ...d, edges: [...d.edges, edge] }));
    },
    [updateDoc],
  );

  const { zoomBy, fitToView, zoomToNode } = useCanvasZoom({
    size,
    setView,
    nodes: doc.nodes,
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
  });

  // Pointer handlers ----------------------------------------------------------

  const onBackgroundMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if (editingId) setEditingId(null);
    const additive = e.shiftKey;
    if (!additive) {
      setSelected(new Set());
      setSelectedEdge(null);
    }
    // Default background drag is a marquee select — matches Obsidian. Pan is
    // gated on the Space modifier (the "Space + Drag to pan" hint), or Alt
    // for users used to the previous binding. Read-only mode skips marquee
    // (the surface stays non-interactive) and falls through to pan so the
    // user can still scroll around.
    const wantPan = spaceHeld || e.altKey;
    if (wantPan || settings.readOnly) {
      dragRef.current = {
        kind: "pan",
        startX: e.clientX,
        startY: e.clientY,
        tx: view.tx,
        ty: view.ty,
      };
    } else {
      const world = toWorld(e.clientX, e.clientY);
      dragRef.current = {
        kind: "marquee",
        startWorldX: world.x,
        startWorldY: world.y,
        worldX: world.x,
        worldY: world.y,
        additive,
      };
    }
    bumpDrag();
  };

  const onBackgroundDoubleClick = (e: React.MouseEvent) => {
    if (settings.readOnly) return;
    const world = toWorld(e.clientX, e.clientY);
    addTextCard(world.x, world.y, true);
  };

  const onNodeMouseDown = (e: React.MouseEvent, id: string) => {
    if (settings.readOnly) return;
    if (e.button !== 0) return;
    if (editingId && editingId !== id) setEditingId(null);
    // Space-held overrides node selection — clicking on a node while space
    // is pressed should pan the camera, matching the "Space + Drag to pan"
    // hint surfaced in CanvasEmptyHint. Without this gate the node drag
    // intercepts the mousedown and the pan affordance silently fails.
    if (spaceHeld) {
      e.stopPropagation();
      dragRef.current = {
        kind: "pan",
        startX: e.clientX,
        startY: e.clientY,
        tx: view.tx,
        ty: view.ty,
      };
      bumpDrag();
      return;
    }
    e.stopPropagation();
    let nextSelected = selected;
    if (e.shiftKey) {
      nextSelected = new Set(selected);
      if (nextSelected.has(id)) nextSelected.delete(id);
      else nextSelected.add(id);
    } else {
      // Plain click — collapse to just this node. Previously we kept the
      // existing multi-selection alive when the clicked id was already
      // part of it (so dragging a multi-selection wouldn't drop the
      // others), but that left users with overlapping cards stuck in
      // multi-select state and applying "Zoom to selection" on what felt
      // like one card actually targeted the whole bounding box. Always
      // collapsing keeps the focused card the only thing selected — use
      // shift to add others if you want a multi-selection.
      nextSelected = new Set([id]);
    }
    setSelected(nextSelected);
    setSelectedEdge(null);

    const world = toWorld(e.clientX, e.clientY);
    const ids = Array.from(nextSelected);
    const offsets: Record<string, { dx: number; dy: number }> = {};
    for (const nid of ids) {
      const n = doc.nodes.find((x) => x.id === nid);
      if (!n) continue;
      offsets[nid] = { dx: n.x - world.x, dy: n.y - world.y };
    }
    dragRef.current = {
      kind: "node",
      ids,
      offsets,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
    bumpDrag();
  };

  const onAnchorMouseDown = (
    e: React.MouseEvent,
    nodeId: string,
    side: CardSide,
  ) => {
    if (e.button !== 0) return;
    if (settings.readOnly) return;
    e.stopPropagation();
    const world = toWorld(e.clientX, e.clientY);
    dragRef.current = {
      kind: "connect",
      fromNode: nodeId,
      fromSide: side,
      x: world.x,
      y: world.y,
      snapToNode: null,
      snapToSide: null,
    };
    bumpDrag();
  };

  const onResizeMouseDown = (
    e: React.MouseEvent,
    nodeId: string,
    direction: "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se" = "se",
  ) => {
    if (e.button !== 0) return;
    if (settings.readOnly) return;
    e.stopPropagation();
    const node = doc.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    dragRef.current = {
      kind: "resize",
      nodeId,
      direction,
      startX: e.clientX,
      startY: e.clientY,
      startNodeX: node.x,
      startNodeY: node.y,
      startW: node.width,
      startH: node.height,
    };
    bumpDrag();
  };

  // Grabbing a handle on the multi-select bounding box: snapshot every
  // selected node's geometry + the pre-drag content bounds so the
  // resize-selection drag handler can scale each node proportionally
  // without reading the doc mid-gesture (which would drift across
  // mousemove frames).
  const onSelectionResizeMouseDown = (
    e: React.MouseEvent,
    direction: "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se",
  ) => {
    if (e.button !== 0) return;
    if (settings.readOnly) return;
    e.stopPropagation();
    const picks = doc.nodes.filter((n) => selected.has(n.id));
    if (picks.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const snapshots: Record<
      string,
      { x: number; y: number; w: number; h: number }
    > = {};
    for (const n of picks) {
      snapshots[n.id] = { x: n.x, y: n.y, w: n.width, h: n.height };
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x + n.width > maxX) maxX = n.x + n.width;
      if (n.y + n.height > maxY) maxY = n.y + n.height;
    }
    dragRef.current = {
      kind: "resize-selection",
      direction,
      startX: e.clientX,
      startY: e.clientY,
      boundsX: minX,
      boundsY: minY,
      boundsW: maxX - minX,
      boundsH: maxY - minY,
      snapshots,
    };
    bumpDrag();
  };

  const hitNodeAt = useCallback(
    (sx: number, sy: number): CanvasNode | null => {
      const world = toWorld(sx, sy);
      // Connect-drag tolerance: treat any point within 12 screen pixels
      // of a node's edge as "inside". Without it, releases that land
      // 1-2 px outside the bbox silently fail and the user has to retry
      // the connection. The tolerance is divided by zoom so it stays a
      // consistent buffer in screen space at any scale.
      const t = 12 / view.scale;
      // Iterate in reverse so the visually-topmost (last-rendered) card
      // wins on overlap. Two passes so a regular card always takes
      // precedence over a group it sits inside — but if the pointer is
      // only over a group, the group is still a valid drop target
      // (every node type is connectable per the JSONCanvas spec).
      const isInside = (n: CanvasNode) =>
        world.x >= n.x - t &&
        world.x <= n.x + n.width + t &&
        world.y >= n.y - t &&
        world.y <= n.y + n.height + t;
      for (let i = doc.nodes.length - 1; i >= 0; i--) {
        const n = doc.nodes[i];
        if (n.type === "group") continue;
        if (isInside(n)) return n;
      }
      for (let i = doc.nodes.length - 1; i >= 0; i--) {
        const n = doc.nodes[i];
        if (n.type !== "group") continue;
        if (isInside(n)) return n;
      }
      return null;
    },
    [doc.nodes, toWorld, view.scale],
  );

  // Pending state for the "connect drag released mid-canvas" menu. When
  // set, a small popup at `screenX`/`screenY` lets the user spawn a card
  // (or pick a vault note) and auto-connect the dangling edge to it.
  // Click-outside / Escape clears it without creating anything.
  const [pendingConnectDrop, setPendingConnectDrop] = useState<{
    fromNode: string;
    fromSide: CardSide;
    worldX: number;
    worldY: number;
    screenX: number;
    screenY: number;
  } | null>(null);

  useCanvasDrag({
    dragRef,
    toWorld,
    hitNodeAt,
    setView,
    setDoc: updateDoc,
    setSelected,
    addEdge,
    updateEdgeEndpoint: (id, end, newNode, newSide) => {
      updateDoc((d) => ({
        ...d,
        edges: d.edges.map((e) =>
          e.id === id
            ? end === "to"
              ? { ...e, toNode: newNode, toSide: newSide }
              : { ...e, fromNode: newNode, fromSide: newSide }
            : e,
        ),
      }));
    },
    removeEdge: (id) => {
      updateDoc((d) => ({ ...d, edges: d.edges.filter((e) => e.id !== id) }));
      setSelectedEdge(null);
    },
    bumpDrag,
    doc,
    viewScale: view.scale,
    onDragEnd: history.flush,
    onConnectDropMiss: setPendingConnectDrop,
    gridSize: settings.snapToGrid ? GRID_BASE : 0,
  });

  useCanvasKeyboard({
    editingId,
    hasSelection: selected.size > 0 || selectedEdge !== null,
    onDelete: deleteSelection,
    onEscape: () => {
      setSelected(new Set());
      setSelectedEdge(null);
    },
    onSpaceChange: setSpaceHeld,
  });

  // Bottom-toolbar handlers spawn at the viewport center so single-clicks
  // are predictable. Drag onto canvas (HTML5 dnd) drops at the cursor.
  //
  // Spawn cards in selected-but-not-editing mode so the user can drag the
  // fresh card around immediately. Once a textarea is focused, mousedown
  // on it doesn't bubble out to start a node drag — so leaving cards in
  // selection mode keeps drag-to-position working out of the box. The
  // user can still double-click the card to enter edit mode whenever
  // they're ready to type.
  //
  // For "file" and "image" tiles, a picker modal lets the user choose a
  // vault item first; the file node is created with the chosen path on
  // confirmation.
  const spawnAtCenter = useCallback(
    (kind: "text" | "file" | "image") => {
      if (kind === "text") {
        const wx = (size.w / 2 - view.tx) / view.scale;
        const wy = (size.h / 2 - view.ty) / view.scale;
        addTextCard(wx, wy, false);
        return;
      }
      setPicker({
        purpose: "spawn",
        mode: kind === "file" ? "note" : "media",
        dropAt: null,
      });
    },
    [addTextCard, size.h, size.w, view.scale, view.tx, view.ty],
  );

  const onToolbarDragStart = (
    kind: "text" | "file" | "image",
    e: React.DragEvent,
  ) => {
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData("application/x-canvas-spawn", kind);
  };

  const onDropSpawn = (e: React.DragEvent) => {
    // Sidebar drag (FileList → canvas) is intentionally disabled per spec —
    // the only way to add a file card to the canvas is the bottom toolbar's
    // tiles or the "+" / context-menu actions. Vault-item payloads are
    // ignored at drop time AND `onDragOver` below stops preventDefault'ing
    // them so the canvas doesn't read as a valid drop target.
    const kind = e.dataTransfer.getData("application/x-canvas-spawn");
    if (kind !== "text" && kind !== "file" && kind !== "image") return;
    e.preventDefault();
    const world = toWorld(e.clientX, e.clientY);
    if (kind === "text") {
      // See spawnAtCenter comment: dropped cards stay in select mode so
      // they can be dragged again immediately.
      addTextCard(world.x, world.y, false);
      return;
    }
    // File / image drop: open the picker anchored to the drop coordinate.
    // After the user picks an item, the file node lands exactly where the
    // tile was released.
    setPicker({
      purpose: "spawn",
      mode: kind === "file" ? "note" : "media",
      dropAt: world,
    });
  };

  // Derived render data -------------------------------------------------------
  const edgeRenders = useMemo(() => {
    const byId = new Map(doc.nodes.map((n) => [n.id, n]));
    return doc.edges.flatMap((e) => {
      const from = byId.get(e.fromNode);
      const to = byId.get(e.toNode);
      if (!from || !to) return [];
      const fromSide = e.fromSide ?? "right";
      const toSide = e.toSide ?? "left";
      const a = sideAnchor(from, fromSide);
      const b = sideAnchor(to, toSide);
      // Mid-point of the cubic bezier (t=0.5) — lands the label on the
      // actual visual middle of the curve, not the straight-line midpoint
      // between anchors. Matches the same offset `edgePath` applies for
      // its control points, so the input + saved label always sit ON the
      // line regardless of how curvy it is.
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const reach = Math.max(40, Math.min(160, dist * 0.4));
      const offset = (
        p: { x: number; y: number },
        side: CardSide,
      ): { x: number; y: number } => {
        switch (side) {
          case "top": return { x: p.x, y: p.y - reach };
          case "bottom": return { x: p.x, y: p.y + reach };
          case "left": return { x: p.x - reach, y: p.y };
          case "right": return { x: p.x + reach, y: p.y };
        }
      };
      const c1 = offset(a, fromSide);
      const c2 = offset(b, toSide);
      const midX = 0.125 * a.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * b.x;
      const midY = 0.125 * a.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * b.y;
      return [
        {
          id: e.id,
          path: edgePath(a, fromSide, b, toSide),
          fromHead: e.fromEnd === "arrow" ? arrowhead(a, fromSide) : null,
          toHead: e.toEnd === "none" ? null : arrowhead(b, toSide),
          color: resolveColor(e.color),
          label: e.label,
          labelPos: { x: midX, y: midY },
          fromAnchor: a,
          toAnchor: b,
        },
      ];
    });
  }, [doc.edges, doc.nodes]);

  // Convert-to-file flow lives in its own hook (state + dialog + handler) so
  // CanvasView stays under the 800-line ceiling. `dialog` is rendered below
  // alongside the other modals.
  const { startConvertToFile, dialog: convertToFileDialog } = useConvertToFile({
    doc,
    updateNode,
  });

  // Bounding box around every selected node, in world coordinates. Drives
  // the multi-select overlay rectangle + the floating toolbar (which sits
  // just above this box). Returns `null` for 0 or 1 selected nodes — those
  // cases fall through to NodeCard's own per-card outline + mini-toolbar.
  const SELECTION_PAD = 16;
  const selectionBounds = useMemo<
    { x: number; y: number; w: number; h: number } | null
  >(() => {
    if (selected.size < 2) return null;
    const picks = doc.nodes.filter((n) => selected.has(n.id));
    if (picks.length === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of picks) {
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x + n.width > maxX) maxX = n.x + n.width;
      if (n.y + n.height > maxY) maxY = n.y + n.height;
    }
    return {
      x: minX - SELECTION_PAD,
      y: minY - SELECTION_PAD,
      w: maxX - minX + SELECTION_PAD * 2,
      h: maxY - minY + SELECTION_PAD * 2,
    };
  }, [doc.nodes, selected]);

  // Multi-select toolbar actions. `colorSelection` updates every selected
  // node in a single doc patch so undo treats the change as one step.
  const colorSelection = useCallback(
    (color: string | undefined) => {
      if (selected.size === 0) return;
      updateDoc((d) => ({
        ...d,
        nodes: d.nodes.map((n) =>
          selected.has(n.id) ? ({ ...n, color } as CanvasNode) : n,
        ),
      }));
    },
    [selected, updateDoc],
  );

  // "Zoom to selection" — even in multi-select state, only center on the
  // TOPMOST (z-order = last in nodes array) selected node and collapse the
  // selection to just that one. Users with stacked / overlapping cards
  // kept ending up with the whole stack selected; this guarantees the
  // action treats the visible top card as the only thing being focused.
  // Scale is preserved so other cards in the stack stay visually pinned.
  const zoomToSelection = useCallback(() => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const top = [...doc.nodes].reverse().find((n) => selected.has(n.id));
    if (!top) return;
    const cx = top.x + top.width / 2;
    const cy = top.y + top.height / 2;
    setView((v) => ({
      scale: v.scale,
      tx: rect.width / 2 - cx * v.scale,
      ty: rect.height / 2 - cy * v.scale,
    }));
    setSelected(new Set([top.id]));
  }, [doc.nodes, selected, setView, setSelected]);

  // Wrap every selected node in a freshly-spawned group node. The group is
  // sized to enclose the selection (with the same padding the overlay uses)
  // and the selection collapses to just the new group so the user can
  // immediately drag it as a unit.
  const groupSelection = useCallback(() => {
    if (!selectionBounds || selected.size < 2) return;
    const id = addGroup(selectionBounds.x, selectionBounds.y);
    updateDoc((d) => ({
      ...d,
      nodes: d.nodes.map((n) =>
        n.id === id
          ? ({ ...n, width: selectionBounds.w, height: selectionBounds.h } as CanvasNode)
          : n,
      ),
    }));
    setSelected(new Set([id]));
  }, [addGroup, selectionBounds, selected.size, setSelected, updateDoc]);

  // Apply an alignment action across every selected node. Each branch
  // computes one geometric target (a coordinate, gap, or layout origin)
  // from the current selection bounds, then patches the doc in a single
  // step so undo treats the whole action atomically.
  const alignSelection = useCallback(
    (action: AlignAction) => {
      if (!selectionBounds || selected.size < 2) return;
      const picks = doc.nodes.filter((n) => selected.has(n.id));
      if (picks.length === 0) return;
      const moves = new Map<string, { x: number; y: number }>();
      switch (action) {
        case "align-left": {
          const left = Math.min(...picks.map((n) => n.x));
          for (const n of picks) moves.set(n.id, { x: left, y: n.y });
          break;
        }
        case "align-right": {
          const right = Math.max(...picks.map((n) => n.x + n.width));
          for (const n of picks) moves.set(n.id, { x: right - n.width, y: n.y });
          break;
        }
        case "align-center": {
          const center =
            (Math.min(...picks.map((n) => n.x)) +
              Math.max(...picks.map((n) => n.x + n.width))) /
            2;
          for (const n of picks)
            moves.set(n.id, { x: center - n.width / 2, y: n.y });
          break;
        }
        case "align-top": {
          const top = Math.min(...picks.map((n) => n.y));
          for (const n of picks) moves.set(n.id, { x: n.x, y: top });
          break;
        }
        case "align-bottom": {
          const bottom = Math.max(...picks.map((n) => n.y + n.height));
          for (const n of picks)
            moves.set(n.id, { x: n.x, y: bottom - n.height });
          break;
        }
        case "align-middle": {
          const middle =
            (Math.min(...picks.map((n) => n.y)) +
              Math.max(...picks.map((n) => n.y + n.height))) /
            2;
          for (const n of picks)
            moves.set(n.id, { x: n.x, y: middle - n.height / 2 });
          break;
        }
        default:
          // arrange-row/column/grid + distribute/justify are visual stubs for
          // now — surfacing the items keeps menu parity with Obsidian while
          // we land the per-axis layout math separately.
          return;
      }
      if (moves.size === 0) return;
      updateDoc((d) => ({
        ...d,
        nodes: d.nodes.map((n) => {
          const m = moves.get(n.id);
          return m ? ({ ...n, x: m.x, y: m.y } as CanvasNode) : n;
        }),
      }));
    },
    [doc.nodes, selected, selectionBounds, updateDoc],
  );

  const {
    ctxMenu,
    ctxMenuItems,
    openBackgroundMenu: onBackgroundContextMenu,
    openNodeMenu: openNodeContextMenu,
    close: closeCtxMenu,
  } = useCanvasContextMenu({
    doc,
    view,
    size,
    settings,
    setSettings,
    toWorld,
    addTextCard,
    addGroup,
    setPicker,
    zoomToNode,
    setEditingId,
    setSelected,
    setSelectedEdge,
    deleteSelection,
    deleteNodeIds,
    onUndo: () => {
      const next = history.undo();
      if (next) setDoc(next);
    },
    canUndo: history.canUndo,
    startConvertToFile,
    selected,
    zoomToSelection,
    groupSelection,
  });

  // Background grid follows the world transform.
  const gridStep = GRID_BASE * view.scale;
  const gridPos = `${view.tx % gridStep}px ${view.ty % gridStep}px`;
  const drag = dragRef.current;
  // Cursor priority: active drag wins, then Space-held shows the grab hand
  // (affordance for "release-to-pan"), then the default is a crosshair so
  // the user knows a click-drag will marquee-select. Mirrors Obsidian's
  // canvas cursor states.
  const cursor =
    drag?.kind === "pan" ? "grabbing"
    : drag?.kind === "marquee" ? "crosshair"
    : spaceHeld ? "grab" : "crosshair";

  return (
    <div
      ref={wrapRef}
      tabIndex={0}
      className="h-full w-full relative overflow-hidden bg-obs-bg outline-none select-none"
      style={{
        cursor,
        backgroundImage:
          "radial-gradient(circle, rgba(255,255,255,0.08) 1px, transparent 1px)",
        backgroundSize: `${gridStep}px ${gridStep}px`,
        backgroundPosition: gridPos,
      }}
      onMouseDown={onBackgroundMouseDown}
      onDoubleClick={onBackgroundDoubleClick}
      onContextMenu={onBackgroundContextMenu}
      onDragEnter={(e) => {
        // Clear any existing selection / marquee the moment a recognised
        // drag enters the canvas. Otherwise an outline that was sitting
        // around from a previous interaction (e.g. a still-selected card
        // and its mini-toolbar) reads like "drop preview", which it
        // isn't. By the time the user releases, the canvas should be
        // visually idle except for the actual file/spawn card.
        const types = e.dataTransfer.types;
        if (
          types.includes("application/x-canvas-spawn") ||
          types.includes("application/x-vault-item")
        ) {
          if (selected.size > 0) setSelected(new Set());
          if (selectedEdge !== null) setSelectedEdge(null);
          if (dragRef.current?.kind === "marquee") {
            dragRef.current = null;
            bumpDrag();
          }
        }
      }}
      onDragOver={(e) => {
        const types = e.dataTransfer.types;
        if (
          types.includes("application/x-canvas-spawn") ||
          types.includes("application/x-vault-item")
        ) {
          e.preventDefault();
          // FileList sets `effectAllowed = "move"` on vault-item drags; the
          // canvas always references the file rather than relocating it,
          // so surface the copy cursor either way.
          e.dataTransfer.dropEffect = "copy";
        }
      }}
      onDrop={onDropSpawn}
    >
      {/* World-transformed content. One transform wraps both the SVG edges
          layer and the HTML cards layer so they pan/zoom together. */}
      <div
        className="absolute top-0 left-0 origin-top-left"
        style={{
          transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})`,
          width: 0,
          height: 0,
        }}
      >
        <CanvasEdgesLayer
          edges={edgeRenders}
          scale={view.scale}
          selectedEdge={selectedEdge}
          onEdgeSelect={(id) => {
            setSelectedEdge(id);
            setSelected(new Set());
            setEditingEdgeId(null);
          }}
          onEdgeDoubleClick={(id) => {
            setSelectedEdge(id);
            setSelected(new Set());
            setEditingEdgeId(id);
          }}
          onEndpointMouseDown={(ev, id, end) => {
            // Grab the FIXED-end anchor on the opposite side so the
            // reconnect ghost knows where the line stays anchored. The
            // dragged end follows the cursor and snaps to the next
            // hit-tested target node on mouseup.
            const edge = doc.edges.find((x) => x.id === id);
            if (!edge) return;
            const fixedNodeId = end === "to" ? edge.fromNode : edge.toNode;
            const fixedSide =
              end === "to"
                ? edge.fromSide ?? "right"
                : edge.toSide ?? "left";
            const fixedNode = doc.nodes.find((n) => n.id === fixedNodeId);
            if (!fixedNode) return;
            const fixedAnchor = sideAnchor(fixedNode, fixedSide);
            const world = toWorld(ev.clientX, ev.clientY);
            dragRef.current = {
              kind: "reconnect",
              edgeId: id,
              end,
              fixedAnchor,
              fixedSide,
              x: world.x,
              y: world.y,
              snapToNode: null,
              snapToSide: null,
            };
            bumpDrag();
          }}
          reconnectDrag={
            drag?.kind === "reconnect"
              ? {
                  edgeId: drag.edgeId,
                  fixedAnchor: drag.fixedAnchor,
                  fixedSide: drag.fixedSide,
                  x: drag.x,
                  y: drag.y,
                  snapToSide: drag.snapToSide,
                }
              : null
          }
          connectDrag={
            drag?.kind === "connect"
              ? {
                  fromNode: drag.fromNode,
                  fromSide: drag.fromSide,
                  x: drag.x,
                  y: drag.y,
                  snapToSide: drag.snapToSide,
                }
              : pendingConnectDrop
                ? // Keep the ghost edge visible while the "Add card /
                  // Add note from vault" menu is open — the live drag is
                  // gone (mouseup cleared it), but the user is still
                  // committing to *where* to connect, so the dangling
                  // line should stay anchored from the source node to
                  // the drop point until they pick (or dismiss). Matches
                  // Obsidian's reference behaviour.
                  {
                    fromNode: pendingConnectDrop.fromNode,
                    fromSide: pendingConnectDrop.fromSide,
                    x: pendingConnectDrop.worldX,
                    y: pendingConnectDrop.worldY,
                    snapToSide: null,
                  }
                : null
          }
          nodes={doc.nodes}
        />

        {doc.nodes.map((n) => {
          // Mini-toolbar appears on any single non-link selection in
          // editable mode — the previous gate hid it the moment a text
          // card flipped into edit mode, which lost the per-card
          // affordances (Remove / Color / Zoom / Edit) right when the
          // user needed them most. Keep it visible during edit too.
          const showMiniToolbar =
            selected.size === 1 &&
            selected.has(n.id) &&
            n.type !== "link" &&
            !settings.readOnly;
          return (
            <NodeCard
              key={n.id}
              node={n}
              selected={selected.has(n.id)}
              editing={editingId === n.id}
              showMiniToolbar={showMiniToolbar}
              onMouseDownNode={(e) => onNodeMouseDown(e, n.id)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                // Text + group nodes both have inline editable copy
                // (text body / group label) — double-click anywhere on
                // the card flips it into rename / edit mode.
                if (n.type === "text" || n.type === "group") {
                  setEditingId(n.id);
                }
              }}
              onContextMenu={(e) => openNodeContextMenu(e, n.id)}
              onAnchorMouseDown={(e, side) => onAnchorMouseDown(e, n.id, side)}
              onResizeMouseDown={(e, dir) => onResizeMouseDown(e, n.id, dir)}
              onTextChange={(v) => updateNode(n.id, (n.type === "group" ? { label: v } : { text: v }) as Partial<CanvasNode>)}
              onEditBlur={() => setEditingId((cur) => (cur === n.id ? null : cur))}
              onRemove={() => deleteNodeIds(new Set([n.id]))}
              onSetColor={(color) =>
                updateNode(n.id, { color } as Partial<CanvasNode>)
              }
              onZoomTo={() => zoomToNode(n.id)}
              onEnterEdit={() => {
                // Text + group nodes have inline editable copy. File-kind
                // markdown nodes flip the embed into source-edit mode (see
                // FileBody — `editing` swaps the rendered markdown for a
                // textarea). `.base` cards are filtered out at the toolbar
                // level (no onEdit passed) so we never enter edit mode for
                // a non-markdown embed.
                setEditingId(n.id);
              }}
              // Align submenu kept off until layout actions (align / arrange
              // / distribute) over the group's children are implemented —
              // showing a reachable menu that does nothing was the previous
              // state. Pass `undefined` to hide the affordance entirely.
              onAlign={undefined}
              onSetBackground={
                n.type === "group"
                  ? () =>
                      setPicker({
                        purpose: "groupBackground",
                        mode: "media",
                        groupId: n.id,
                      })
                  : undefined
              }
            />
          );
        })}

        {/* Multi-select bounding box. Lives INSIDE the world-transformed
            div so the rectangle pans / zooms with the camera; the toolbar
            below it lives outside this layer because it needs a constant
            screen-space size.
            The box itself has `pointer-events: none` so dragging in the
            empty interior still pans/marquees normally; only the resize
            handles re-enable pointer events so the user can grab them. */}
        {selectionBounds ? (
          <div
            className="absolute pointer-events-none rounded-md border-2 border-obs-accent"
            style={{
              left: selectionBounds.x,
              top: selectionBounds.y,
              width: selectionBounds.w,
              height: selectionBounds.h,
            }}
          >
            {!settings.readOnly ? (
              <>
                {/* Eight resize handles — four corners + four edges.
                    Sized in world coords; divide by view.scale so they
                    stay roughly 10px on screen no matter the zoom. */}
                {([
                  { dir: "nw", cls: "left-0 top-0 -translate-x-1/2 -translate-y-1/2", cursor: "nwse-resize" },
                  { dir: "ne", cls: "right-0 top-0 translate-x-1/2 -translate-y-1/2", cursor: "nesw-resize" },
                  { dir: "sw", cls: "left-0 bottom-0 -translate-x-1/2 translate-y-1/2", cursor: "nesw-resize" },
                  { dir: "se", cls: "right-0 bottom-0 translate-x-1/2 translate-y-1/2", cursor: "nwse-resize" },
                  { dir: "n", cls: "left-1/2 top-0 -translate-x-1/2 -translate-y-1/2", cursor: "ns-resize" },
                  { dir: "s", cls: "left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2", cursor: "ns-resize" },
                  { dir: "w", cls: "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2", cursor: "ew-resize" },
                  { dir: "e", cls: "right-0 top-1/2 translate-x-1/2 -translate-y-1/2", cursor: "ew-resize" },
                ] as const).map(({ dir, cls, cursor }) => (
                  <div
                    key={dir}
                    className={`absolute pointer-events-auto rounded-sm bg-obs-accent border border-white/40 ${cls}`}
                    style={{
                      width: 10 / view.scale,
                      height: 10 / view.scale,
                      cursor,
                    }}
                    onMouseDown={(e) =>
                      onSelectionResizeMouseDown(
                        e,
                        dir as
                          | "n"
                          | "s"
                          | "e"
                          | "w"
                          | "nw"
                          | "ne"
                          | "sw"
                          | "se",
                      )
                    }
                  />
                ))}
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Per-edge persisted labels — rendered as HTML divs (not SVG text)
          so they carry a background + border and read as boxed chips
          sitting on the link. Skipped for the edge currently in
          label-edit mode (the editor input replaces it). */}
      {edgeRenders.map((er) => {
        if (!er.label) return null;
        if (editingEdgeId === er.id) return null;
        const sx = er.labelPos.x * view.scale + view.tx;
        const sy = er.labelPos.y * view.scale + view.ty;
        return (
          <div
            key={`edge-label-${er.id}`}
            // Normal state: dark canvas-matching background, no border —
            // the chip just masks the line behind the text so the label
            // reads cleanly. The border only appears in edit mode (the
            // EdgeLabelInput renders it). Single click selects the edge
            // (so the toolbar / endpoint handles appear); double click
            // jumps straight into label-edit mode — matches the same
            // double-click affordance on the edge body itself.
            className="absolute z-[5] select-none bg-obs-bg rounded px-2 py-0.5 text-[12px] text-obs-textNormal whitespace-pre-line text-center leading-tight cursor-pointer"
            style={{
              left: sx,
              top: sy,
              transform: "translate(-50%, -50%)",
            }}
            onMouseDown={(e) => {
              e.stopPropagation();
              setSelectedEdge(er.id);
              setSelected(new Set());
              setEditingEdgeId(null);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setSelectedEdge(er.id);
              setSelected(new Set());
              setEditingEdgeId(er.id);
            }}
          >
            {er.label}
          </div>
        );
      })}

      {/* Per-edge floating toolbar + inline label input. The toolbar
          sits beside the edge midpoint (offset up-right so it doesn't
          overlap the link or the label itself). The inline input replaces
          the label chip at the midpoint when the user double-clicks the
          edge or hits the Edit-label button. */}
      {selectedEdge && !settings.readOnly
        ? (() => {
            const er = edgeRenders.find((e) => e.id === selectedEdge);
            if (!er) return null;
            const screenX = er.labelPos.x * view.scale + view.tx;
            const screenY = er.labelPos.y * view.scale + view.ty;
            if (editingEdgeId === selectedEdge) {
              const edge = doc.edges.find((e) => e.id === selectedEdge);
              return (
                <div
                  // Centered exactly on the edge midpoint — the same point
                  // the persisted SVG label later renders at, so when the
                  // input commits to a label the visual position doesn't
                  // shift. Inline-styled: no hard border, subtle backdrop
                  // so it reads as text sitting ON the link rather than a
                  // floating popover.
                  className="absolute z-10"
                  style={{
                    left: screenX,
                    top: screenY,
                    transform: "translate(-50%, -50%)",
                  }}
                  onMouseDown={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                >
                  <EdgeLabelInput
                    initial={edge?.label ?? ""}
                    onCommit={(value) => {
                      if (value) {
                        updateEdge(selectedEdge, { label: value });
                      } else if (edge?.label) {
                        // Explicit empty commit (cleared text + Enter,
                        // or blurred-after-clear) drops the label.
                        // Same effect as the toolbar's "Remove label"
                        // button — gives the user a keyboard path to
                        // remove a label without reaching for the X.
                        updateEdge(selectedEdge, { label: undefined });
                      }
                      setEditingEdgeId(null);
                    }}
                    onCancel={() => setEditingEdgeId(null)}
                  />
                </div>
              );
            }
            // Toolbar sits beside the link — offset 48px to the right
            // and 12px up from the midpoint so it doesn't overlap the
            // edge body or the label chip below it.
            return (
              <div
                className="absolute z-10"
                style={{
                  left: screenX + 48,
                  top: screenY - 12,
                  transform: "translateY(-100%)",
                }}
              >
                <EdgeMiniToolbar
                  onRemove={() => removeEdge(selectedEdge)}
                  onSetColor={(color) => updateEdge(selectedEdge, { color })}
                  onZoomTo={() => {
                    const rect = wrapRef.current?.getBoundingClientRect();
                    if (!rect) return;
                    setView((v) => ({
                      scale: v.scale,
                      tx: rect.width / 2 - er.labelPos.x * v.scale,
                      ty: rect.height / 2 - er.labelPos.y * v.scale,
                    }));
                  }}
                  direction={(() => {
                    // Derive the menu state from the persisted edge ends.
                    // Same defaults CanvasEdgesLayer uses to render (no
                    // explicit ends → unidirectional arrow at target).
                    const edge = doc.edges.find((e) => e.id === selectedEdge);
                    const fromArrow = (edge?.fromEnd ?? "none") === "arrow";
                    const toArrow = (edge?.toEnd ?? "arrow") === "arrow";
                    if (fromArrow && toArrow) return "bidirectional";
                    if (!fromArrow && !toArrow) return "nondirectional";
                    return "unidirectional";
                  })()}
                  onSetDirection={(direction) =>
                    setEdgeDirection(selectedEdge, direction)
                  }
                  onEdit={() => setEditingEdgeId(selectedEdge)}
                  onRemoveLabel={
                    er.label
                      ? () => updateEdge(selectedEdge, { label: undefined })
                      : undefined
                  }
                />
              </div>
            );
          })()
        : null}

      {/* Multi-select floating toolbar — screen-space, sits ~44px above the
          top edge of the bounding box. Pointer-events stay enabled inside
          so its buttons remain clickable. */}
      {selectionBounds && !settings.readOnly
        ? (() => {
            const centerScreenX =
              (selectionBounds.x + selectionBounds.w / 2) * view.scale + view.tx;
            const topScreenY = selectionBounds.y * view.scale + view.ty;
            return (
              <div
                className="absolute z-10"
                style={{
                  left: centerScreenX,
                  top: topScreenY - 44,
                  transform: "translateX(-50%)",
                }}
              >
                <MultiSelectToolbar
                  onRemove={deleteSelection}
                  onSetColor={colorSelection}
                  onZoomToSelection={zoomToSelection}
                  onCreateGroup={groupSelection}
                  onAlign={alignSelection}
                />
              </div>
            );
          })()
        : null}

      {/* Marquee overlay — screen-space on top of the world layer. */}
      {drag?.kind === "marquee"
        ? (() => {
            const rect = wrapRef.current?.getBoundingClientRect();
            if (!rect) return null;
            const startScreen = {
              x: drag.startWorldX * view.scale + view.tx,
              y: drag.startWorldY * view.scale + view.ty,
            };
            const endScreen = {
              x: drag.worldX * view.scale + view.tx,
              y: drag.worldY * view.scale + view.ty,
            };
            const left = Math.min(startScreen.x, endScreen.x);
            const top = Math.min(startScreen.y, endScreen.y);
            const width = Math.abs(endScreen.x - startScreen.x);
            const height = Math.abs(endScreen.y - startScreen.y);
            return (
              <div
                // Obsidian's marquee uses a solid accent (purple) outline +
                // a noticeably tinted fill. The previous obs-accent/10 fill
                // washed out against the dark canvas, so the box looked flat
                // gray; bump to /25 with a fully-opaque border to match.
                className="absolute pointer-events-none rounded-sm border border-obs-accent bg-obs-accent/25"
                style={{ left, top, width, height }}
              />
            );
          })()
        : null}

      <CanvasRightToolbar
        ref={settingsBtnRef}
        canUndo={history.canUndo}
        canRedo={history.canRedo}
        onSettings={() => setSettingsOpen((v) => !v)}
        onZoomIn={() => zoomBy(1.2)}
        onZoomOut={() => zoomBy(1 / 1.2)}
        onResetZoom={() => setView({ tx: 0, ty: 0, scale: 1 })}
        onFit={fitToView}
        onUndo={() => {
          const next = history.undo();
          if (next) setDoc(next);
        }}
        onRedo={() => {
          const next = history.redo();
          if (next) setDoc(next);
        }}
      />

      {settingsOpen ? (
        <CanvasSettingsMenu
          settings={settings}
          onChange={setSettings}
          onClose={() => setSettingsOpen(false)}
          // Park the popover just below the gear button. The right rail
          // is at top-3/right-3 + ~12px gear button width; nudging the
          // popover ~48px from the right edge lines it up nicely.
          anchor={{ top: 48, right: 48 }}
        />
      ) : null}

      {/* Bottom-center spawn tray hides entirely in read-only mode — its
          only purpose is creating new nodes, which is exactly what
          read-only forbids. */}
      {!settings.readOnly ? (
        <CanvasBottomToolbar
          onAddTextCard={() => spawnAtCenter("text")}
          onAddFileCard={() => spawnAtCenter("file")}
          onAddImageCard={() => spawnAtCenter("image")}
          onDragStart={onToolbarDragStart}
        />
      ) : null}

      {picker ? (
        <CanvasVaultPicker
          mode={picker.mode}
          onClose={() => setPicker(null)}
          onPick={(item) => {
            if (picker.purpose === "groupBackground") {
              updateNode(picker.groupId, {
                background: item.path,
              } as Partial<CanvasNode>);
              setPicker(null);
              return;
            }
            const drop =
              picker.dropAt ?? {
                x: (size.w / 2 - view.tx) / view.scale,
                y: (size.h / 2 - view.ty) / view.scale,
              };
            const newId = addFileCard(drop.x, drop.y, item.path);
            // Connect-drop flow: hook the just-spawned card to the source
            // node so the dangling edge the user dragged out becomes a
            // real connection.
            if (picker.connectFrom) {
              addEdge(picker.connectFrom.node, picker.connectFrom.side, newId, "left");
            }
          }}
        />
      ) : null}

      {ctxMenu && ctxMenuItems ? (
        <ContextMenu
          open
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxMenuItems}
          onClose={closeCtxMenu}
        />
      ) : null}

      {/* Connect-drop menu — appears when the user starts dragging a new
          edge from a node anchor and releases over empty canvas instead of
          another node. Lets them spawn a target inline (Add card / Add
          note from vault) so the dangling edge can attach to something.
          Click outside / Escape clears the pending drop without creating
          anything (matches the reference). */}
      {pendingConnectDrop ? (
        <ContextMenu
          open
          x={pendingConnectDrop.screenX}
          y={pendingConnectDrop.screenY}
          items={[
            {
              kind: "item",
              label: "Add card",
              onSelect: () => {
                const drop = pendingConnectDrop;
                const newId = addTextCard(drop.worldX, drop.worldY, false);
                addEdge(drop.fromNode, drop.fromSide, newId, "left");
                setPendingConnectDrop(null);
              },
            },
            {
              kind: "item",
              label: "Add note from vault",
              onSelect: () => {
                const drop = pendingConnectDrop;
                setPicker({
                  purpose: "spawn",
                  mode: "note",
                  dropAt: { x: drop.worldX, y: drop.worldY },
                  connectFrom: { node: drop.fromNode, side: drop.fromSide },
                });
                setPendingConnectDrop(null);
              },
            },
          ]}
          onClose={() => setPendingConnectDrop(null)}
        />
      ) : null}

      {convertToFileDialog}

      {doc.nodes.length === 0 ? (
        // Wrap the hint in the same pan/zoom transform that drives the
        // canvas content so the pill scrolls with the dotted background
        // when the user pans (Space + drag) or zooms (⌘ + scroll). Without
        // this the pill was screen-anchored to the viewport center while
        // the background moved underneath it, which read like a bug.
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})`,
            transformOrigin: "top left",
          }}
        >
          <CanvasEmptyHint />
        </div>
      ) : null}

      {/* Status pill — mirrors the EditorPane status bar's dirty/saving
          feedback so the canvas and markdown surfaces feel like one app. */}
      <div className="absolute bottom-3 left-3 text-[11px] text-obs-textFaint">
        {saving
          ? "Saving…"
          : serializeCanvas(doc) === lastSavedRef.current
            ? "Saved"
            : "Unsaved"}
      </div>
    </div>
  );
}
