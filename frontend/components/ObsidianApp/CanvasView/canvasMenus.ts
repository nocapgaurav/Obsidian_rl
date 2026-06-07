// Builders for the canvas right-click context menus. Pure functions that
// take the runtime state + callbacks they need and return `ContextMenuItem[]`
// in the shape the project's shared <ContextMenu /> primitive expects.
//
// `buildCanvasContextMenu` is the top-level dispatcher: it picks the right
// builder based on whether the menu opened over the background or a
// specific node, so the calling component only needs to wire one call.
//
// Three menus live here:
//   - background: right-clicking empty canvas (spawners + paste + canvas settings)
//   - text node: right-clicking a text card
//   - file node: right-clicking a file / canvas / base embed card
//
// Each builder is intentionally a flat-data factory so callers can wrap or
// re-use items without re-typing the structure.

import type { ContextMenuItem } from "../ContextMenu";
import type { CanvasNode } from "./types";

// Everything the dispatcher needs to build the right menu for the current
// right-click target. Keeping it in one shape lets CanvasView call a
// single function instead of carrying around a mid-component switch.
export type CanvasMenuDeps = {
  node: CanvasNode | null;
  settings: CanvasSettingsLike;
  onToggleSetting: (key: keyof CanvasSettingsLike) => void;
  // Background actions
  spawnTextAtCursor: () => void;
  openNotePicker: () => void;
  openMediaPicker: () => void;
  spawnGroupAtCursor: () => void;
  onUndo: () => void;
  canUndo: boolean;
  // Per-node actions
  zoomToNode: (id: string) => void;
  startEditing: (id: string) => void;
  /** Open the note picker — used by file nodes' "Swap file..." action. */
  swapFile: (id: string) => void;
  /** Open the "Convert to file..." dialog for a text node. */
  convertToFile: (id: string) => void;
  removeNode: (id: string) => void;
  revealInNavigation: (path: string) => void;
  copyPath: (path: string) => void;
};

export function buildCanvasContextMenu(deps: CanvasMenuDeps): ContextMenuItem[] {
  const { node, settings, onToggleSetting } = deps;

  if (!node) {
    return buildBackgroundMenu({
      onAddCard: deps.spawnTextAtCursor,
      onAddNoteFromVault: deps.openNotePicker,
      onAddMediaFromVault: deps.openMediaPicker,
      onCreateGroup: deps.spawnGroupAtCursor,
      onUndo: deps.onUndo,
      canUndo: deps.canUndo,
      onPaste: () => undefined,
      canPaste: false,
      settings,
      onToggleSetting,
    });
  }

  if (node.type === "text") {
    return buildTextNodeMenu({
      onZoomToSelection: () => deps.zoomToNode(node.id),
      onEdit: () => deps.startEditing(node.id),
      onConvertToFile: () => deps.convertToFile(node.id),
      onRemove: () => deps.removeNode(node.id),
      readOnly: settings.readOnly,
    });
  }

  if (node.type === "file") {
    return buildFileNodeMenu({
      node,
      onZoomToSelection: () => deps.zoomToNode(node.id),
      onSwapFile: () => deps.swapFile(node.id),
      onRevealInNavigation: () =>
        node.file ? deps.revealInNavigation(node.file) : undefined,
      onRemove: () => deps.removeNode(node.id),
      onCopyPath: () => (node.file ? deps.copyPath(node.file) : undefined),
      readOnly: settings.readOnly,
    });
  }

  // Group / link — minimal menu (zoom + remove). Other actions don't
  // apply at this stage.
  return [
    { kind: "item", label: "Zoom to selection", onSelect: () => deps.zoomToNode(node.id) },
    { kind: "separator" },
    {
      kind: "item",
      label: "Remove",
      danger: true,
      disabled: settings.readOnly,
      onSelect: () => deps.removeNode(node.id),
    },
  ];
}

export type CanvasSettingsLike = {
  snapToGrid: boolean;
  snapToObjects: boolean;
  readOnly: boolean;
};

type BackgroundDeps = {
  onAddCard: () => void;
  onAddNoteFromVault: () => void;
  onAddMediaFromVault: () => void;
  onCreateGroup: () => void;
  onUndo: () => void;
  canUndo: boolean;
  onPaste: () => void;
  canPaste: boolean;
  settings: CanvasSettingsLike;
  onToggleSetting: (key: keyof CanvasSettingsLike) => void;
};

export function buildBackgroundMenu(deps: BackgroundDeps): ContextMenuItem[] {
  const { settings, onToggleSetting } = deps;
  const items: ContextMenuItem[] = [
    { kind: "item", label: "Add card", onSelect: deps.onAddCard },
    { kind: "item", label: "Add note from vault", onSelect: deps.onAddNoteFromVault },
    { kind: "item", label: "Add media from vault", onSelect: deps.onAddMediaFromVault },
    // Disabled stub — adding arbitrary web pages as canvas nodes isn't
    // wired yet; the menu keeps parity with the reference without
    // promising behaviour we don't deliver.
    { kind: "item", label: "Add web page", disabled: true },
    { kind: "item", label: "Create group", onSelect: deps.onCreateGroup },
  ];
  // Undo only appears when there's something to undo (matches reference,
  // which hides the item on a freshly-opened canvas).
  if (deps.canUndo) {
    items.push(
      { kind: "separator" },
      { kind: "item", label: "Undo", onSelect: deps.onUndo },
    );
  }
  items.push(
    { kind: "separator" },
    { kind: "item", label: "Paste", onSelect: deps.onPaste, disabled: !deps.canPaste },
    { kind: "separator" },
    {
      kind: "item",
      label: "Snap to grid",
      checked: settings.snapToGrid,
      onSelect: () => onToggleSetting("snapToGrid"),
    },
    {
      kind: "item",
      label: "Snap to objects",
      checked: settings.snapToObjects,
      onSelect: () => onToggleSetting("snapToObjects"),
    },
    {
      kind: "item",
      label: "Read-only",
      checked: settings.readOnly,
      onSelect: () => onToggleSetting("readOnly"),
    },
  );
  return items;
}

type TextNodeDeps = {
  onZoomToSelection: () => void;
  onEdit: () => void;
  onConvertToFile: () => void;
  onRemove: () => void;
  readOnly: boolean;
};

export function buildTextNodeMenu(deps: TextNodeDeps): ContextMenuItem[] {
  return [
    { kind: "item", label: "Zoom to selection", onSelect: deps.onZoomToSelection },
    {
      kind: "item",
      label: "Edit",
      onSelect: deps.onEdit,
      disabled: deps.readOnly,
    },
    {
      kind: "item",
      label: "Convert to file...",
      onSelect: deps.onConvertToFile,
      disabled: deps.readOnly,
    },
    { kind: "separator" },
    {
      kind: "item",
      label: "Remove",
      onSelect: deps.onRemove,
      danger: true,
      disabled: deps.readOnly,
    },
  ];
}

type FileNodeDeps = {
  node: CanvasNode & { type: "file" };
  onZoomToSelection: () => void;
  onSwapFile: () => void;
  onRevealInNavigation: () => void;
  onRemove: () => void;
  onCopyPath: () => void;
  readOnly: boolean;
};

// File-node menu also serves canvas / base embeds — they're all `file`
// nodes per the JSONCanvas spec, differing only in the referenced kind.
export function buildFileNodeMenu(deps: FileNodeDeps): ContextMenuItem[] {
  return [
    { kind: "item", label: "Zoom to selection", onSelect: deps.onZoomToSelection },
    {
      kind: "item",
      label: "Swap file...",
      onSelect: deps.onSwapFile,
      disabled: deps.readOnly,
    },
    { kind: "separator" },
    // Desktop-only operations live here. Disabled until the desktop shell
    // wires them up — keeps menu parity with the reference without
    // promising behaviour we can't deliver in the web build.
    { kind: "item", label: "Open in new window", disabled: true },
    { kind: "separator" },
    // Rename / Move / Bookmark have no working handlers yet at the canvas
    // layer (the file-list shell owns those flows). Surfaced for menu parity
    // with the reference, but kept disabled until the canvas wires real
    // delegates — otherwise clicking them is a silent no-op.
    { kind: "item", label: "Rename...", disabled: true },
    { kind: "item", label: "Move file to...", disabled: true },
    { kind: "item", label: "Bookmark...", disabled: true },
    { kind: "separator" },
    { kind: "item", label: "Open in default app", disabled: true },
    { kind: "item", label: "Reveal in Finder", disabled: true },
    { kind: "item", label: "Reveal file in navigation", onSelect: deps.onRevealInNavigation },
    { kind: "separator" },
    {
      kind: "item",
      label: "Remove",
      onSelect: deps.onRemove,
      danger: true,
      disabled: deps.readOnly,
    },
    { kind: "separator" },
    { kind: "item", label: "Copy path", onSelect: deps.onCopyPath },
  ];
}

// Multi-selection right-click menu. Fires when the user right-clicks while
// 2+ nodes are selected (e.g. after a marquee-select). Cut / Copy / Paste
// are placeholders until clipboard support lands at the canvas layer —
// Obsidian shows them for menu parity, so we surface them disabled too.
type MultiSelectDeps = {
  onZoomToSelection: () => void;
  onCreateGroup: () => void;
  onDelete: () => void;
  readOnly: boolean;
};

export function buildMultiSelectMenu(deps: MultiSelectDeps): ContextMenuItem[] {
  return [
    { kind: "item", label: "Zoom to selection", onSelect: deps.onZoomToSelection },
    {
      kind: "item",
      label: "Create group",
      onSelect: deps.onCreateGroup,
      disabled: deps.readOnly,
    },
    { kind: "separator" },
    { kind: "item", label: "Cut", disabled: true },
    { kind: "item", label: "Copy", disabled: true },
    { kind: "item", label: "Paste", disabled: true },
    { kind: "separator" },
    {
      kind: "item",
      label: "Delete",
      onSelect: deps.onDelete,
      danger: true,
      disabled: deps.readOnly,
    },
  ];
}
