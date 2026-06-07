/**
 * Settings nav icon mapping.
 *
 * Icon names in this file correspond 1:1 to the icons Obsidian's own
 * obsidian.asar sets on each Settings tab. The mapping was extracted by
 * unpacking the asar and grepping app.js for the tab definitions:
 *
 *   General           → t.id="about",              t.icon="circle-user"
 *   Editor            → t.id="editor",             t.icon="pen-line"
 *   Files and links   → t.id="file",               t.icon="folder-cog"
 *   Appearance        → t.id="appearance",         t.icon="palette"
 *   Hotkeys           → t.id="hotkeys",            t.icon="command"
 *   Keychain          → t.id="keychain",           t.icon="key-round"
 *   Core plugins      → t.id="plugins",            t.icon="toy-brick"
 *   Community plugins → t.id="community-plugins",  t.icon="puzzle"
 *
 * Core plugin row icons reflect each plugin's setting-tab icon.
 */

import type { ComponentType } from "react";
import {
  BacklinksIcon,
  Calendar,
  CircleUser,
  Command,
  FilePenLine,
  FileSearch,
  Files,
  FolderCog,
  History,
  type IconProps,
  KeyRound,
  LayoutGrid,
  Palette,
  PenLine,
  Puzzle,
  RefreshCw,
  ScanEye,
  Terminal,
  ToyBrick,
} from "@/components/icons/AppIcons";

import type { NavSection } from "./Types";

export type NavIcon = ComponentType<IconProps>;

export interface IconedItem {
  key: string;
  label: string;
  Icon: NavIcon;
}

export const OPTIONS_ITEMS: IconedItem[] = [
  { key: "general", label: "General", Icon: CircleUser },
  { key: "editor", label: "Editor", Icon: PenLine },
  { key: "files-and-links", label: "Files and links", Icon: FolderCog },
  { key: "appearance", label: "Appearance", Icon: Palette },
  { key: "hotkeys", label: "Hotkeys", Icon: Command },
  { key: "keychain", label: "Keychain", Icon: KeyRound },
  { key: "core-plugins", label: "Core plugins", Icon: ToyBrick },
  { key: "community-plugins", label: "Community plugins", Icon: Puzzle },
];

export const CORE_PLUGIN_ITEMS: IconedItem[] = [
  { key: "plugin-backlinks", label: "Backlinks", Icon: BacklinksIcon },
  { key: "plugin-canvas", label: "Canvas", Icon: LayoutGrid },
  { key: "plugin-command-palette", label: "Command palette", Icon: Terminal },
  { key: "plugin-daily-notes", label: "Daily notes", Icon: Calendar },
  { key: "plugin-file-recovery", label: "File recovery", Icon: History },
  { key: "plugin-note-composer", label: "Note composer", Icon: FilePenLine },
  { key: "plugin-page-preview", label: "Page preview", Icon: ScanEye },
  { key: "plugin-quick-switcher", label: "Quick switcher", Icon: FileSearch },
  { key: "plugin-sync", label: "Sync", Icon: RefreshCw },
  { key: "plugin-templates", label: "Templates", Icon: Files },
];

export const NAV_SECTIONS: NavSection[] = [
  {
    id: "options",
    title: "Options",
    items: OPTIONS_ITEMS.map(({ key, label }) => ({ key, label })),
  },
  {
    id: "core-plugins",
    title: "Core plugins",
    items: CORE_PLUGIN_ITEMS.map(({ key, label }) => ({ key, label })),
  },
];

export function labelFor(key: string): string {
  const all: IconedItem[] = [...OPTIONS_ITEMS, ...CORE_PLUGIN_ITEMS];
  return all.find((item) => item.key === key)?.label ?? key;
}
