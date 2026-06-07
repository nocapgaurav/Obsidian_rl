"use client";

// Column-visibility popover for the Bases toolbar. Mirrors Obsidian's
// Properties popover: a Find input at the top, a typed checkbox list in
// the middle, and an "Add formula" / "Hide all" footer. Toggling a
// checkbox commits immediately (no debounce — single user gesture, no
// need to coalesce).
//
// Adding formulas is deferred — that needs a separate computed-column
// pipeline on the backend — so the footer button is rendered disabled.

import {
  AlignLeft,
  ArrowLeft,
  Calendar,
  CalendarClock,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  EyeOff,
  Forward,
  Hash,
  Info,
  List as ListIcon,
  MoreHorizontal,
  Search,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";
import { DISABLED_BUTTON_STYLE } from "@/lib/disabled";
import type { BasePropertyType } from "@/lib/bases";

import { computePopoverPlacement, useScrollLock } from "./useFloatingPosition";

interface PropertyOption {
  key: string;
  label: string;
  type: BasePropertyType;
}

const TYPE_ICONS: Record<BasePropertyType, LucideIcon> = {
  text: AlignLeft,
  list: ListIcon,
  number: Hash,
  date: Calendar,
  datetime: CalendarClock,
  checkbox: CheckSquare,
};

// Real Obsidian marks file-system virtuals with the Info glyph regardless
// of their underlying coarse type, and ships `aliases` with the Forward
// arrow. Everything else falls through to the type-driven icon.
function iconFor(opt: PropertyOption): LucideIcon {
  if (opt.key.startsWith("file.")) return Info;
  if (opt.key === "aliases") return Forward;
  return TYPE_ICONS[opt.type];
}

export interface PropertiesPopoverProps {
  open: boolean;
  anchorRect: { left: number; top: number; bottom: number } | null;
  /** All properties the .base file knows about (file virtuals + declared keys). */
  available: PropertyOption[];
  /** Current committed column order from the active view's YAML. */
  currentOrder: string[];
  /** Called with the new full order. The parent PATCHes the backend. */
  onCommit: (nextOrder: string[]) => void;
  /** Called when the user changes a property's type in the Edit panel.
   *  The "datetime" extended type collapses to `date` at the backend
   *  level today; the UI keeps the label distinct. */
  onPropertyTypeChange?: (key: string, type: BasePropertyType) => void;
  /** Called when the user edits a property's display name in the Edit
   *  panel. Parent decides whether to persist it. */
  onDisplayNameChange?: (key: string, name: string) => void;
  onClose: () => void;
  banner?: string | null;
  onDismissBanner?: () => void;
}

// UI-only "extended" property type list — the underlying `BasePropertyType`
// has no separate "datetime" yet, so "Date & time" maps onto `date` for
// commit purposes. The label is kept distinct so the dropdown matches the
// reference UI; backend persistence of the distinction is a follow-up.
type EditablePropertyType = BasePropertyType | "datetime";
const EDIT_TYPE_OPTIONS: readonly { value: EditablePropertyType; label: string }[] = [
  { value: "checkbox", label: "Checkbox" },
  { value: "date", label: "Date" },
  { value: "datetime", label: "Date & time" },
  { value: "list", label: "List" },
  { value: "number", label: "Number" },
  { value: "text", label: "Text" },
];

export function PropertiesPopover({
  open,
  anchorRect,
  available,
  currentOrder,
  onCommit,
  onPropertyTypeChange,
  onDisplayNameChange,
  onClose,
  banner,
  onDismissBanner,
}: PropertiesPopoverProps) {
  const [draftOrder, setDraftOrder] = useState<string[]>(currentOrder);
  const [filter, setFilter] = useState("");
  // When non-null, the popover swaps from the list view to the per-property
  // Edit panel (matches Obsidian's "Edit <key>" sub-popover). The back arrow
  // clears this back to null and we return to the list view.
  const [editingKey, setEditingKey] = useState<string | null>(null);
  // Local-only edits for display name + property type. The list of `available`
  // properties is the source of truth for label/type today; these drafts
  // shadow it inside the Edit panel until a persistence path exists.
  const [draftLabel, setDraftLabel] = useState("");
  const [draftType, setDraftType] = useState<EditablePropertyType>("text");
  const containerRef = useRef<HTMLDivElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);

  // Re-seed on open so the popover edits the latest committed state.
  useEffect(() => {
    if (!open) return;
    setDraftOrder(currentOrder);
    setFilter("");
    setEditingKey(null);
    queueMicrotask(() => findInputRef.current?.focus());
  }, [open, currentOrder]);

  // Seed the Edit-panel drafts whenever the user opens a property's Edit view.
  useEffect(() => {
    if (editingKey == null) return;
    const target = available.find((p) => p.key === editingKey);
    if (!target) return;
    setDraftLabel(target.label);
    setDraftType(target.type);
  }, [editingKey, available]);

  // Click-outside dismisses (no debounce here — toggles commit immediately).
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!containerRef.current) return;
      if (!containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open, onClose]);

  useScrollLock(open, containerRef);

  useScrollLock(open, containerRef);

  // Build the rendered list: every declared property, sorted alphabetically
  // by label so the popover order is stable. Filter by the find input.
  const visibleSet = useMemo(() => new Set(draftOrder), [draftOrder]);
  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const sorted = [...available].sort((a, b) =>
      a.label.toLowerCase().localeCompare(b.label.toLowerCase()),
    );
    if (!q) return sorted;
    return sorted.filter(
      (p) => p.label.toLowerCase().includes(q) || p.key.toLowerCase().includes(q),
    );
  }, [available, filter]);

  if (!open || !anchorRect) return null;

  function toggle(key: string) {
    const visible = visibleSet.has(key);
    let next: string[];
    if (visible) {
      next = draftOrder.filter((k) => k !== key);
    } else {
      // Append to end; matches Obsidian's behavior on re-enable.
      next = [...draftOrder, key];
    }
    setDraftOrder(next);
    onCommit(next);
  }

  // Viewport-aware clamp + auto-flip above the trigger when there isn't
  // enough room below.
  const W = typeof window !== "undefined" ? window.innerWidth : 1200;
  const popoverWidth = Math.min(360, W - 16);
  const placement = computePopoverPlacement(anchorRect, popoverWidth, {
    estimatedHeight: containerRef.current?.offsetHeight ?? 400,
  });
  const style: React.CSSProperties = {
    position: "fixed",
    left: placement.left,
    top: placement.top,
    zIndex: 60,
    width: "min(360px, calc(100vw - 16px))",
    maxHeight: `${placement.maxHeight}px`,
    overflowY: "auto",
  };

  // Portal so the popover escapes any ancestor `transform` (canvas pan/
  // zoom wrapper) that would otherwise claim the containing block for
  // its `position: fixed` and scale it inside the canvas world.
  if (typeof document === "undefined") return null;
  // Isolate the popover from the React tree above it. The portal moves
  // the DOM to document.body, but React synthetic events still bubble
  // through the React parent chain — which in a canvas embed includes
  // CanvasView, whose mousedown handlers start a drag / steal focus.
  // Native document listeners (click-outside, scroll lock) bubble at
  // the DOM level and are unaffected by these synthetic-event stops.
  const isolate = (e: React.SyntheticEvent) => e.stopPropagation();
  return createPortal(
    <div
      ref={containerRef}
      style={style}
      className={cn(
        "rounded-md border border-black/40",
        "bg-[#2a2a2a] shadow-[0_10px_30px_rgba(0,0,0,0.5)]",
        "text-[13px] text-[color:var(--obs-text,#dcddde)]",
      )}
      onMouseDown={isolate}
      onMouseUp={isolate}
      onClick={isolate}
      onDoubleClick={isolate}
      onPointerDown={isolate}
      onKeyDown={isolate}
      onWheel={isolate}
    >
      {banner ? (
        <div className="flex items-start gap-2 border-b border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-[12px] text-yellow-200">
          <span className="flex-1">{banner}</span>
          {onDismissBanner ? (
            <button
              type="button"
              onClick={onDismissBanner}
              aria-label="Dismiss"
              className="opacity-60 hover:opacity-100"
            >
              <X className="h-3 w-3" strokeWidth={2} />
            </button>
          ) : null}
        </div>
      ) : null}

      {editingKey != null ? (
        <EditPropertyPanel
          label={
            available.find((p) => p.key === editingKey)?.label ?? editingKey
          }
          displayName={draftLabel}
          // Typing: only update the local draft. The rename endpoint
          // rewrites every note's frontmatter, so we deliberately do NOT
          // PATCH on each keystroke.
          onDisplayNameChange={setDraftLabel}
          // Blur / Enter: persist the per-base label override. The
          // property's underlying key (and thus `editingKey`) does NOT
          // change — only the rendered label does. After the backend
          // PATCH lands, the SWR refetch updates `config.displayNames`,
          // `available` is rebuilt with the new label, and the seed
          // effect above reseeds `draftLabel` from the fresh data.
          onDisplayNameCommit={(next) => {
            const trimmed = next.trim();
            if (!trimmed) return;
            onDisplayNameChange?.(editingKey, trimmed);
            setDraftLabel(trimmed);
          }}
          propertyType={draftType}
          onPropertyTypeChange={(next) => {
            setDraftType(next);
            // "datetime" is a UI-only label; the backend / cell renderer
            // works in terms of `BasePropertyType`. Collapse here.
            const baseType: BasePropertyType =
              next === "datetime" ? "date" : next;
            onPropertyTypeChange?.(editingKey, baseType);
          }}
          onBack={() => setEditingKey(null)}
          onClose={onClose}
        />
      ) : null}

      {editingKey == null ? (
        <div className="flex items-center gap-2 border-b border-white/[0.04] px-3 py-2">
          <Search
            className="h-3.5 w-3.5 shrink-0 text-[color:var(--obs-text-faint,#888)]"
            strokeWidth={1.75}
          />
          <input
            ref={findInputRef}
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Find or create..."
            className={cn(
              "flex-1 bg-transparent outline-none",
              "text-[color:var(--obs-text,#dcddde)] placeholder:text-[color:var(--obs-text-faint,#666)]",
            )}
          />
        </div>
      ) : null}

      {editingKey == null ? (
      <div className="max-h-[360px] overflow-y-auto py-1">
        {rows.length === 0 ? (
          <div className="px-3 py-2 text-center text-[12px] text-[color:var(--obs-text-faint,#666)]">
            No matches
          </div>
        ) : (
          rows.map((p) => {
            const checked = visibleSet.has(p.key);
            const Icon = iconFor(p);
            return (
              <div
                key={p.key}
                className={cn(
                  "group mx-1 flex w-[calc(100%-0.5rem)] items-center gap-2 rounded px-2 py-1.5 text-left",
                  "hover:bg-white/[0.06]",
                  checked
                    ? "text-[color:var(--obs-text,#dcddde)]"
                    : "text-[color:var(--obs-text-faint,#7a7a7a)]",
                )}
              >
                {/* Main row body — clicking anywhere here toggles visibility,
                    matching the previous behaviour. The chevron on the right
                    is a SEPARATE button that opens the Edit panel. */}
                <button
                  type="button"
                  onClick={() => toggle(p.key)}
                  aria-checked={checked}
                  role="menuitemcheckbox"
                  className="flex flex-1 items-center gap-2 text-left"
                >
                  <span
                    className={cn(
                      "flex h-[14px] w-[14px] shrink-0 items-center justify-center rounded-[3px] border",
                      checked
                        ? "border-[color:var(--obs-accent,#8b5cf6)] bg-[color:var(--obs-accent,#8b5cf6)]"
                        : "border-white/20 bg-transparent",
                    )}
                  >
                    {checked ? (
                      <Check className="h-2.5 w-2.5 text-white" strokeWidth={3.5} />
                    ) : null}
                  </span>
                  <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  <span className="flex-1 truncate">{p.label}</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingKey(p.key);
                  }}
                  aria-label={`Edit ${p.label}`}
                  className="shrink-0 rounded p-0.5 opacity-70 hover:bg-white/[0.06] hover:opacity-100"
                >
                  <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            );
          })
        )}
      </div>
      ) : null}

      {editingKey == null ? (
      <div className="border-t border-white/[0.04] py-1">
        <button
          type="button"
          disabled
          title="Formulas are not yet supported"
          className={cn(
            "mx-1 flex w-[calc(100%-0.5rem)] items-center gap-2 rounded px-2 py-1.5 text-left",
            "text-[color:var(--obs-text,#dcddde)]",
            DISABLED_BUTTON_STYLE,
          )}
        >
          <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center font-serif text-[14px] italic leading-none text-[color:var(--obs-text-muted,#a3a3a3)]">
            ƒ
          </span>
          <span>Add formula</span>
        </button>
        <button
          type="button"
          disabled
          className={cn(
            "mx-1 flex w-[calc(100%-0.5rem)] items-center gap-2 rounded px-2 py-1.5 text-left",
            "text-[color:var(--obs-text,#dcddde)]",
            DISABLED_BUTTON_STYLE,
          )}
        >
          <EyeOff
            className="h-3.5 w-3.5 shrink-0 text-[color:var(--obs-text-muted,#a3a3a3)]"
            strokeWidth={1.75}
          />
          <span>Hide all</span>
        </button>
      </div>
      ) : null}
    </div>,
    document.body,
  );
}

// Per-property Edit panel. Shown in place of the list view when the user
// clicks the `>` chevron on a property row. Header carries Back / Edit
// {label} / kebab / close. Body has the Display name input + the Property
// type dropdown.
//
// Display name + Property type are LOCAL drafts only — there's no backend
// override path for these yet (the labels come from the .base file's
// declared keys and the type is inferred from samples). When/if a YAML
// `displayName:` + `propertyTypes:` map is added to the BaseConfig
// schema, replace these handlers with PATCH calls and the UI stays as-is.
function EditPropertyPanel({
  label,
  displayName,
  onDisplayNameChange,
  onDisplayNameCommit,
  propertyType,
  onPropertyTypeChange,
  onBack,
  onClose,
}: {
  label: string;
  displayName: string;
  onDisplayNameChange: (next: string) => void;
  /** Fires on blur / Enter — the parent persists the rename here, NOT
   *  on every keystroke (the rename endpoint rewrites every note's
   *  frontmatter, so per-char commits would both spam the backend and
   *  attempt to rename keys that the previous commit just renamed
   *  out of existence). */
  onDisplayNameCommit: (next: string) => void;
  propertyType: EditablePropertyType;
  onPropertyTypeChange: (next: EditablePropertyType) => void;
  onBack: () => void;
  onClose: () => void;
}) {
  return (
    <div>
      <div className="flex items-center gap-1 border-b border-white/[0.04] px-2 py-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="rounded p-1 opacity-80 hover:bg-white/[0.06] hover:opacity-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
        <span className="flex-1 truncate text-[13px] font-medium text-[color:var(--obs-text,#dcddde)]">
          Edit {label}
        </span>
        <button
          type="button"
          aria-label="More options"
          title="More options"
          disabled
          className={cn(
            "rounded p-1",
            DISABLED_BUTTON_STYLE,
          )}
        >
          <MoreHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="rounded p-1 opacity-80 hover:bg-white/[0.06] hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </div>

      <div className="space-y-3 px-3 py-3">
        <div className="space-y-1">
          <label className="block text-[12px] text-[color:var(--obs-text-muted,#a3a3a3)]">
            Display name
          </label>
          <input
            type="text"
            value={displayName}
            onChange={(e) => onDisplayNameChange(e.target.value)}
            onBlur={(e) => onDisplayNameCommit(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onDisplayNameCommit((e.target as HTMLInputElement).value);
                (e.target as HTMLInputElement).blur();
              }
            }}
            className={cn(
              "w-full rounded border border-white/10 bg-black/20 px-2 py-1.5",
              "text-[13px] text-[color:var(--obs-text,#dcddde)] outline-none",
              "focus:border-[color:var(--obs-accent,#8b5cf6)]",
            )}
          />
        </div>

        <div className="space-y-1">
          <label className="block text-[12px] text-[color:var(--obs-text-muted,#a3a3a3)]">
            Property type
          </label>
          <PropertyTypeDropdown
            value={propertyType}
            onChange={onPropertyTypeChange}
          />
        </div>
      </div>
    </div>
  );
}

// Custom dropdown for the Property type field. Replaces the native HTML
// `<select>` because its option list inherits OS styling on Windows /
// Linux (white-on-white on some themes, half-cut on narrow popovers,
// and impossible to style with Tailwind). This custom version uses a
// real `<button>` trigger + a styled panel of `<button>` options,
// matching the rest of the popover's design language. Outside-click
// closes; Escape closes; arrow-up / arrow-down navigate; Enter selects.
function PropertyTypeDropdown({
  value,
  onChange,
}: {
  value: EditablePropertyType;
  onChange: (next: EditablePropertyType) => void;
}) {
  const [open, setOpen] = useState(false);
  // Viewport-fixed coords for the panel. We compute them from the
  // trigger button's bounding rect so the panel can render with
  // `position: fixed` — that escapes the parent popover's
  // `overflow-y: auto` clip box, which was hiding the panel entirely.
  const [panelRect, setPanelRect] = useState<{
    left: number;
    top: number;
    width: number;
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLUListElement>(null);

  // Recompute the panel position on open + while open (window resize /
  // scroll inside the popover would otherwise leave it stranded).
  useEffect(() => {
    if (!open) return;
    function reposition() {
      const el = triggerRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setPanelRect({ left: r.left, top: r.bottom + 4, width: r.width });
    }
    reposition();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t)) return;
      if (panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const current =
    EDIT_TYPE_OPTIONS.find((o) => o.value === value) ?? EDIT_TYPE_OPTIONS[0];

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={cn(
          "w-full flex items-center justify-between rounded",
          "border border-white/10 bg-black/20 px-2 py-1.5",
          "text-[13px] text-[color:var(--obs-text,#dcddde)] outline-none",
          "hover:bg-white/[0.04]",
          open && "border-[color:var(--obs-accent,#8b5cf6)]",
        )}
      >
        <span>{current.label}</span>
        <ChevronDown
          className="h-3.5 w-3.5 shrink-0 text-[color:var(--obs-text-muted,#a3a3a3)]"
          strokeWidth={1.75}
        />
      </button>
      {open && panelRect ? (
        <ul
          ref={panelRef}
          role="listbox"
          // `position: fixed` so the panel escapes the parent popover's
          // `overflow-y: auto` clip box. z-70 puts it above the popover
          // chrome (z-60).
          style={{
            position: "fixed",
            left: panelRect.left,
            top: panelRect.top,
            width: panelRect.width,
            zIndex: 70,
          }}
          className={cn(
            "max-h-[240px] overflow-y-auto",
            "rounded border border-black/40 bg-[#2a2a2a] py-1 shadow-lg",
          )}
        >
          {EDIT_TYPE_OPTIONS.map((opt) => {
            const selected = opt.value === value;
            return (
              <li key={opt.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  // mousedown-preventDefault keeps the outside-click
                  // listener from racing the click and closing the
                  // popover before the option's onClick fires.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-2",
                    "px-2 py-1.5 text-left text-[13px]",
                    "text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.06]",
                    selected && "bg-white/[0.04]",
                  )}
                >
                  <span>{opt.label}</span>
                  {selected ? (
                    <Check
                      className="h-3.5 w-3.5 shrink-0 text-[color:var(--obs-accent,#8b5cf6)]"
                      strokeWidth={2.5}
                    />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
}
