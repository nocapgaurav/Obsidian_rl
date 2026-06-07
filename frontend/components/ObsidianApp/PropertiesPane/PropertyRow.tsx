import {
  AlignJustify,
  Calendar,
  CalendarClock,
  CheckSquare,
  ClipboardPaste,
  Copy,
  Hash,
  List,
  Scissors,
  Square,
  Tags,
  Trash2,
  Type,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/utils";
import type { Property, PropertyType } from "@/lib/types/properties";

import { ContextMenu, type ContextMenuItem } from "../ContextMenu";
import { usePreviewTrigger } from "../HoverPreview";
import { dispatchWikilinkClick } from "../Wikilink/wikilinkClick";
import { EditableValue } from "./EditableValue";

function openLinkOrDispatch(
  name: string,
  modifiers: { ctrl?: boolean; meta?: boolean; shift?: boolean },
  options: {
    /** Property type drives the mode: `tags` → search-on-miss; everything
     *  else → open-or-create (matching body wikilinks). */
    propertyKind?: "tags" | "other";
    override?: (name: string) => void;
  } = {},
): void {
  if (options.override) {
    options.override(name);
    return;
  }
  const mode =
    options.propertyKind === "tags" ? "search-on-miss" : "open-or-create";
  dispatchWikilinkClick(
    name,
    !!modifiers.ctrl || !!modifiers.meta || !!modifiers.shift,
    mode,
  );
}

const ICONS: Record<PropertyType, LucideIcon> = {
  text: Type,
  list: List,
  number: Hash,
  checkbox: CheckSquare,
  date: Calendar,
  datetime: CalendarClock,
  tags: Tags,
};

// `[[Some Note]]` (with optional `|Alias`) is how Obsidian stores cross-note
// references inside YAML — detected to render as link chips in read mode.
const WIKILINK_RE = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/;

function parseWikilink(value: unknown): { name: string; alias: string | null } | null {
  if (typeof value !== "string") return null;
  const m = value.match(WIKILINK_RE);
  if (!m) return null;
  return { name: m[1].trim(), alias: m[2]?.trim() ?? null };
}

function formatDate(value: unknown, withTime: boolean): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const fmtDay = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  const fmtTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (value instanceof Date) {
    return withTime ? `${fmtDay(value)} ${fmtTime(value)}` : fmtDay(value);
  }
  if (typeof value !== "string") return String(value);
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return withTime ? `${fmtDay(d)} ${fmtTime(d)}` : fmtDay(d);
}

interface PropertyValueProps {
  property: Property;
  onOpenLink?: (name: string) => void;
}

// Single read-only chip inside a list/tags property. Extracted as its own
// component so it can host `usePreviewTrigger` (a hook can't be called
// inside the `.map` callback above).
function PropertyValueChip({
  item,
  kind,
  onOpenLink,
}: {
  item: unknown;
  kind: "list" | "tags";
  onOpenLink?: (name: string) => void;
}) {
  const wikilink = parseWikilink(item);
  const target = wikilink ? wikilink.name : String(item);
  const label = wikilink ? (wikilink.alias ?? wikilink.name) : String(item);
  const propertyKind: "tags" | "other" = kind === "tags" ? "tags" : "other";
  const previewProps = usePreviewTrigger({
    context: "properties_view",
    targetName: target,
    // Tags aren't note targets in Obsidian — they go to a tag search. Skip
    // the preview popover for that kind.
    enabled: kind !== "tags",
  });
  return (
    <button
      type="button"
      onClick={(e) =>
        openLinkOrDispatch(
          target,
          { ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey },
          { propertyKind, override: onOpenLink },
        )
      }
      onAuxClick={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          openLinkOrDispatch(
            target,
            { ctrl: true },
            { propertyKind, override: onOpenLink },
          );
        }
      }}
      {...previewProps}
      aria-label={`Open ${target}`}
      className={cn(
        wikilink
          ? "text-[color:var(--obs-accent,#8b5cf6)] hover:underline"
          : "inline-flex items-center",
      )}
    >
      {wikilink ? label : <Badge variant={kind === "tags" ? "tag" : "neutral"}>{label}</Badge>}
    </button>
  );
}

// Read-only renderer — used when no commit handler is provided (e.g. when the
// note detail hasn't loaded yet, or for previews).
function PropertyValue({ property, onOpenLink }: PropertyValueProps) {
  const { type, value } = property;
  // Hover-preview for the scalar-wikilink branch below. Computed up-front
  // because hooks can't live inside the `if (link)` branch. `enabled` is
  // false everywhere except the wikilink case so this is a no-op otherwise.
  const scalarWikilink = type === "text" ? parseWikilink(value) : null;
  const scalarPreviewProps = usePreviewTrigger({
    context: "properties_view",
    targetName: scalarWikilink?.name ?? null,
    enabled: !!scalarWikilink,
  });

  if (type === "tags") {
    const items = Array.isArray(value) ? value : [value];
    return (
      <div className="flex flex-wrap gap-1">
        {items.map((t, i) => (
          <PropertyValueChip
            key={`${String(t)}-${i}`}
            item={t}
            kind="tags"
            onOpenLink={onOpenLink}
          />
        ))}
      </div>
    );
  }

  if (type === "list") {
    const items = (value as unknown[]) ?? [];
    return (
      <div className="flex flex-wrap gap-1">
        {items.map((item, i) => (
          <PropertyValueChip
            key={`${String(item)}-${i}`}
            item={item}
            kind="list"
            onOpenLink={onOpenLink}
          />
        ))}
      </div>
    );
  }

  if (type === "checkbox") {
    const Icon = value ? CheckSquare : Square;
    return <Icon className="h-4 w-4" />;
  }

  if (type === "date") return <span>{formatDate(value, false)}</span>;
  if (type === "datetime") return <span>{formatDate(value, true)}</span>;
  if (type === "number") return <span>{String(value)}</span>;

  const link = scalarWikilink;
  if (link) {
    return (
      <button
        onClick={(e) =>
          openLinkOrDispatch(
            link.name,
            { ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey },
            { override: onOpenLink },
          )
        }
        onAuxClick={(e) => {
          if (e.button === 1) {
            e.preventDefault();
            openLinkOrDispatch(
              link.name,
              { ctrl: true },
              { override: onOpenLink },
            );
          }
        }}
        {...scalarPreviewProps}
        className="text-[color:var(--obs-accent,#8b5cf6)] hover:underline"
        type="button"
      >
        {link.alias ?? link.name}
      </button>
    );
  }
  return <span>{value == null ? "" : String(value)}</span>;
}

// Property types offered in the context-menu's "Property type" submenu. Order
// matches the type picker in AddPropertyRow; checked item reflects current type.
const TYPE_MENU_OPTIONS: { key: PropertyType; label: string; icon: LucideIcon }[] = [
  { key: "text", label: "Text", icon: Type },
  { key: "list", label: "List", icon: List },
  { key: "number", label: "Number", icon: Hash },
  { key: "checkbox", label: "Checkbox", icon: CheckSquare },
  { key: "date", label: "Date", icon: Calendar },
  { key: "datetime", label: "Date & time", icon: CalendarClock },
  { key: "tags", label: "Tags", icon: Tags },
];

const LOCKED_TYPE_NAMES = new Set(["tags"]);

interface PropertyRowProps {
  property: Property;
  onOpenLink?: (name: string) => void;
  /** Commit a new value for this property. Omit to keep the row read-only. */
  onCommitValue?: (next: unknown) => Promise<void> | void;
  /** Remove the property from this note's frontmatter. */
  onRemove?: (key: string) => Promise<void> | void;
  /** Update the property's vault-wide type. */
  onChangeType?: (key: string, type: PropertyType) => Promise<void> | void;
  /** When true, the value field auto-enters edit mode on mount. Forwarded
   *  to `EditableValue` — used by PropertiesPane to land the caret in the
   *  freshly-added property's value cell. */
  autoFocus?: boolean;
}

export function PropertyRow({
  property,
  onOpenLink,
  onCommitValue,
  onRemove,
  onChangeType,
  autoFocus,
}: PropertyRowProps) {
  const Icon = ICONS[property.type];
  const [ctx, setCtx] = useState<{ x: number; y: number } | null>(null);

  const items: ContextMenuItem[] = useMemo(() => {
    const typeLocked = LOCKED_TYPE_NAMES.has(property.key);
    return [
      {
        kind: "item",
        label: "Property type",
        icon: AlignJustify,
        disabled: typeLocked || !onChangeType,
        submenu: TYPE_MENU_OPTIONS.map<ContextMenuItem>((o) => ({
          kind: "item",
          label: o.label,
          icon: o.icon,
          checked: o.key === property.type,
          onSelect: () => void onChangeType?.(property.key, o.key),
        })),
      },
      { kind: "separator" },
      {
        kind: "item",
        label: "Cut",
        icon: Scissors,
        disabled: !onCommitValue || !onRemove,
        onSelect: () => void cutValue(property, onRemove),
      },
      {
        kind: "item",
        label: "Copy",
        icon: Copy,
        onSelect: () => void copyValue(property),
      },
      {
        kind: "item",
        label: "Paste",
        icon: ClipboardPaste,
        disabled: !onCommitValue,
        onSelect: () => void pasteValue(property, onCommitValue),
      },
      { kind: "separator" },
      {
        kind: "item",
        label: "Remove",
        icon: Trash2,
        danger: true,
        disabled: !onRemove,
        onSelect: () => void onRemove?.(property.key),
      },
    ];
  }, [property, onCommitValue, onRemove, onChangeType]);

  return (
    <div
      className={cn(
        "grid grid-cols-[160px_1fr] items-center gap-3 px-2 py-1.5",
        // Transparent border by default reserves the same box dimensions
        // so the visible hover ring doesn't cause a 1px layout shift; the
        // ring only paints when the user hovers the row.
        "rounded-md border border-transparent hover:border-white/[0.06]",
        "text-[13px] text-[color:var(--obs-text-muted,#a3a3a3)]",
      )}
    >
      <div
        className="flex items-center gap-2 truncate cursor-pointer rounded hover:bg-white/[0.03]"
        onDoubleClick={(e) => {
          // Match the screenshot's behavior: double-click on the key area
          // opens the row's context menu anchored at the click point.
          e.preventDefault();
          e.stopPropagation();
          setCtx({ x: e.clientX, y: e.clientY });
        }}
        onContextMenu={(e) => {
          // Right-click does the same thing — keeps the affordance discoverable
          // for users who try the OS convention first.
          e.preventDefault();
          setCtx({ x: e.clientX, y: e.clientY });
        }}
      >
        <Icon className="h-3.5 w-3.5 shrink-0 opacity-60" />
        <span className="truncate">{property.key}</span>
      </div>
      <div className="text-[color:var(--obs-text,#dcddde)]">
        {onCommitValue ? (
          <EditableValue
            property={property}
            onCommit={onCommitValue}
            onOpenLink={onOpenLink}
            autoFocus={autoFocus}
          />
        ) : (
          <PropertyValue property={property} onOpenLink={onOpenLink} />
        )}
      </div>
      <ContextMenu
        open={ctx !== null}
        x={ctx?.x ?? 0}
        y={ctx?.y ?? 0}
        items={items}
        onClose={() => setCtx(null)}
        width={200}
      />
    </div>
  );
}

// ── Clipboard helpers ───────────────────────────────────────────────────
//
// Cut/Copy/Paste round-trip property values through the system clipboard as
// JSON so a list can be pasted back as a list, a number as a number, etc.
// Falls back to plain string for non-JSON clipboard contents on paste so
// "Albums" (typed in another app) still works as a text value.

function serializeForClipboard(value: unknown): string {
  if (value == null) return "";
  if (Array.isArray(value)) return JSON.stringify(value);
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

async function copyValue(property: Property): Promise<void> {
  if (typeof navigator === "undefined" || !navigator.clipboard) return;
  try {
    await navigator.clipboard.writeText(serializeForClipboard(property.value));
  } catch {
    // Clipboard may be blocked (insecure context); silent fallback.
  }
}

async function cutValue(
  property: Property,
  onRemove?: (key: string) => Promise<void> | void,
): Promise<void> {
  await copyValue(property);
  await onRemove?.(property.key);
}

async function pasteValue(
  property: Property,
  onCommit?: (next: unknown) => Promise<void> | void,
): Promise<void> {
  if (!onCommit) return;
  if (typeof navigator === "undefined" || !navigator.clipboard) return;
  let text: string;
  try {
    text = await navigator.clipboard.readText();
  } catch {
    return;
  }
  // Try to parse as JSON first so lists/numbers/booleans round-trip cleanly.
  let next: unknown = text;
  try {
    next = JSON.parse(text);
  } catch {
    next = text;
  }
  // Coerce to the property's declared type when the parsed value would clash
  // — e.g. pasting "5" into a number field stays a number; pasting "Albums"
  // into a list becomes `["Albums"]` so the chip renderer is happy.
  next = coerceToType(next, property.type);
  await onCommit(next);
}

function coerceToType(value: unknown, type: PropertyType): unknown {
  switch (type) {
    case "list":
    case "tags":
      if (Array.isArray(value)) return value;
      if (value == null || value === "") return [];
      return [value];
    case "number": {
      if (typeof value === "number") return value;
      const n = Number(value);
      return Number.isFinite(n) ? n : value;
    }
    case "checkbox":
      if (typeof value === "boolean") return value;
      return String(value).toLowerCase() === "true";
    default:
      return value;
  }
}
