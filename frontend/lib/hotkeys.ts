/**
 * Hotkeys catalog + key-binding helpers.
 *
 * Each command has a stable `id`. The 20 priority commands ship a
 * `defaultBinding` — `useGlobalHotkeys` listens for those and fires the
 * `obs:command` window event with the matched `id`. Everything else
 * renders in the Settings tab as "Blank" with no listener attached.
 */

export interface KeyBinding {
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  key: string;
}

export interface HotkeyDef {
  id: string;
  name: string;
  defaultBinding?: KeyBinding;
  /** When true, this command has no consumer in the codebase yet — binding
   *  it in Settings would be a silent no-op. The Hotkeys settings page
   *  renders these in a disabled "coming soon" state so users don't burn
   *  shortcuts on commands that do nothing. Flip to `false` (or delete the
   *  flag) the same commit that wires up the command's case handler. */
  notImplemented?: boolean;
}

const k = (key: string, mods: Omit<KeyBinding, "key"> = {}): KeyBinding => ({
  ...mods,
  key,
});

/** The top 20 — every entry here is wired through the global keyboard hook. */
export const PRIORITY_HOTKEYS: HotkeyDef[] = [
  { id: "command-palette:open", name: "Command palette: Open command palette", defaultBinding: k("p", { ctrl: true }) },
  { id: "switcher:open", name: "Quick switcher: Open quick switcher", defaultBinding: k("o", { ctrl: true }) },
  { id: "file:create-new-file", name: "Create new note", defaultBinding: k("n", { ctrl: true }) },
  { id: "global-search:open", name: "Search: Search in all files", defaultBinding: k("f", { ctrl: true, shift: true }) },
  { id: "editor:open-search", name: "Search current file", defaultBinding: k("f", { ctrl: true }) },
  { id: "markdown:toggle-preview", name: "Toggle edit/preview mode", defaultBinding: k("e", { ctrl: true }) },
  { id: "app:open-settings", name: "Open settings", defaultBinding: k(",", { ctrl: true }) },
  { id: "workspace:new-tab", name: "New tab", defaultBinding: k("t", { ctrl: true }) },
  { id: "workspace:close", name: "Close current tab", defaultBinding: k("w", { ctrl: true }) },
  { id: "workspace:undo-close-pane", name: "Reopen last closed tab", defaultBinding: k("t", { ctrl: true, shift: true }) },
  { id: "workspace:next-tab", name: "Cycle through tabs", defaultBinding: k("Tab", { ctrl: true }) },
  { id: "app:go-back", name: "Go back", defaultBinding: k("ArrowLeft", { ctrl: true, alt: true }) },
  { id: "app:go-forward", name: "Go forward", defaultBinding: k("ArrowRight", { ctrl: true, alt: true }) },
  { id: "app:toggle-left-sidebar", name: "Toggle left sidebar", defaultBinding: k("l", { ctrl: true, alt: true }) },
  { id: "app:toggle-right-sidebar", name: "Toggle right sidebar", defaultBinding: k("r", { ctrl: true, alt: true }) },
  { id: "editor:insert-link", name: "Insert internal link", defaultBinding: k("k", { ctrl: true }) },
  { id: "editor:toggle-bold", name: "Toggle bold", defaultBinding: k("b", { ctrl: true }) },
  { id: "editor:toggle-italics", name: "Toggle italics", defaultBinding: k("i", { ctrl: true }) },
  // Graph view doesn't have an implementation yet — flagged so Settings
  // renders it in a disabled "coming soon" state instead of letting users
  // bind a no-op shortcut.
  { id: "graph:open-local", name: "Open graph view", notImplemented: true },
  { id: "daily-notes:open-today", name: "Daily notes: Open today's daily note", defaultBinding: k("d", { ctrl: true, shift: true }) },
  { id: "editor:undo", name: "Editor: Undo", defaultBinding: k("z", { ctrl: true }) },
  { id: "editor:redo", name: "Editor: Redo", defaultBinding: k("z", { ctrl: true, shift: true }) },
];

/**
 * Command ids whose default binding (typically Ctrl+Z / Ctrl+Shift+Z) is also
 * the OS-level native shortcut inside form controls. The global hotkey hook
 * should NOT preventDefault these when focus is in a non-editor input — the
 * browser's native undo/redo is more useful there than our editor command.
 */
export const INPUT_RESPECTING_COMMANDS: ReadonlySet<string> = new Set([
  "editor:undo",
  "editor:redo",
  "editor:toggle-bold",
  "editor:toggle-italics",
  "editor:insert-link",
  "editor:open-search",
]);

/** Display-only entries that round out the list. Bindings stay blank.
 *  `notImplemented: true` flags commands whose `obs:command` payload has no
 *  consumer in the codebase yet — the Hotkeys settings page renders those
 *  rows in a disabled state so users don't waste a shortcut on a no-op. */
const SECONDARY_HOTKEYS: HotkeyDef[] = [
  { id: "alias:add", name: "Add alias", notImplemented: true },
  { id: "editor:add-cursor-above", name: "Add cursor above", notImplemented: true },
  { id: "editor:add-cursor-below", name: "Add cursor below", notImplemented: true },
  { id: "editor:add-embed", name: "Add embed", notImplemented: true },
  { id: "metadata:add", name: "Add file property", notImplemented: true },
  { id: "editor:add-internal-link", name: "Add internal link", notImplemented: true },
  { id: "editor:add-tag", name: "Add tag", notImplemented: true },
  { id: "backlinks:open", name: "Backlinks: Open backlinks for the current note" },
  { id: "backlinks:show", name: "Backlinks: Show backlinks", notImplemented: true },
  { id: "backlinks:toggle", name: "Backlinks: Toggle backlinks in document", notImplemented: true },
  { id: "bookmarks:open", name: "Bookmarks: Show bookmarks" },
  { id: "bookmarks:add", name: "Bookmarks: Bookmark current note", notImplemented: true },
  { id: "canvas:new", name: "Canvas: New canvas", notImplemented: true },
  { id: "canvas:export-as-image", name: "Canvas: Export as image", notImplemented: true },
  { id: "editor:context-menu", name: "Editor: Open context menu", notImplemented: true },
  // Select-all works via the browser's native Ctrl+A in any focused text
  // field — no global binding needed. The context menu entry fires this id
  // for clicked invocations. Left enabled in the catalog.
  { id: "editor:select-all", name: "Editor: Select all" },
  { id: "editor:toggle-checklist", name: "Editor: Toggle checklist status" },
  { id: "editor:toggle-comments", name: "Editor: Toggle comment", notImplemented: true },
  { id: "editor:toggle-fold", name: "Editor: Toggle fold on the current line", notImplemented: true },
  { id: "editor:toggle-highlight", name: "Editor: Toggle highlight" },
  { id: "editor:toggle-inline-math", name: "Editor: Toggle inline math", notImplemented: true },
  { id: "editor:toggle-numbered-list", name: "Editor: Toggle numbered list" },
  { id: "editor:toggle-strikethrough", name: "Editor: Toggle strikethrough" },
  { id: "file-recovery:open", name: "File recovery: Open snapshots", notImplemented: true },
  { id: "files:duplicate", name: "Files: Duplicate current file", notImplemented: true },
  { id: "files:move", name: "Files: Move current file to another folder", notImplemented: true },
  { id: "files:reveal-in-system", name: "Files: Show in system explorer", notImplemented: true },
  { id: "graph:open", name: "Graph view: Open graph view", notImplemented: true },
  { id: "note-composer:merge", name: "Note composer: Merge current file with another file", notImplemented: true },
  { id: "note-composer:split", name: "Note composer: Extract current selection", notImplemented: true },
  { id: "outline:open", name: "Outline: Show outline" },
  { id: "page-preview:open", name: "Page preview: Open preview", notImplemented: true },
  { id: "properties:add", name: "Properties: Add file property", notImplemented: true },
  { id: "properties:show", name: "Properties: Show file properties", notImplemented: true },
  { id: "publish:open", name: "Publish: Open Publish settings", notImplemented: true },
  { id: "random-note:open", name: "Random note: Open random note" },
  { id: "sync:open-history", name: "Sync: View sync history", notImplemented: true },
  { id: "tags:open", name: "Tags view: Show tags" },
  { id: "templates:insert", name: "Templates: Insert template" },
  { id: "web-viewer:open", name: "Web viewer: Open external link", notImplemented: true },
  { id: "word-count:show", name: "Word count: Show word count", notImplemented: true },
  { id: "workspace:split-vertical", name: "Split right" },
  { id: "workspace:split-horizontal", name: "Split down" },
];

export const ALL_HOTKEYS: HotkeyDef[] = [...PRIORITY_HOTKEYS, ...SECONDARY_HOTKEYS].sort(
  (a, b) => a.name.localeCompare(b.name),
);

const normalize = (k: string): string => (k.length === 1 ? k.toLowerCase() : k);

export function bindingMatches(b: KeyBinding, e: KeyboardEvent): boolean {
  const wantCtrl = b.ctrl ?? false;
  const haveCtrl = e.ctrlKey || e.metaKey;
  if (wantCtrl !== haveCtrl) return false;
  if ((b.shift ?? false) !== e.shiftKey) return false;
  if ((b.alt ?? false) !== e.altKey) return false;
  return normalize(e.key) === normalize(b.key);
}

export function displayBinding(b: KeyBinding): string {
  const parts: string[] = [];
  if (b.ctrl) parts.push("Ctrl");
  if (b.alt) parts.push("Alt");
  if (b.shift) parts.push("Shift");
  parts.push(b.key.length === 1 ? b.key.toUpperCase() : b.key);
  return parts.join(" + ");
}
