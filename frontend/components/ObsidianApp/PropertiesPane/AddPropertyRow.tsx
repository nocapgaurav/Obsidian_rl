"use client";

// "Add property" affordance. Renders as a button by default; clicking expands
// it inline into a row with a type picker on the left and a name input on the
// right. Pressing Enter (or blurring with a non-empty name) commits a new
// property with a type-appropriate empty value via the parent's onAdd
// callback. The parent owns the PATCH side-effect.
//
// UX mirrors Obsidian:
//   - Type icon button → small popover with the 7 property types
//   - Duplicate key names are rejected inline (red border on the input)
//   - Esc / blank-name blur cancels without committing

import {
  Calendar,
  CalendarClock,
  CheckSquare,
  Hash,
  List,
  Plus,
  Tags,
  Type,
  type LucideIcon,
} from "lucide-react";
import {
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import useSWR from "swr";

import { fetcher, mutationFetcher } from "@/lib/fetcher";
import { cn } from "@/lib/utils";
import type { PropertyType } from "@/lib/types/properties";

interface VaultPropertySummary {
  name: string;
  /** Server may emit "automatic" — collapse to "text" for icon lookup. */
  type: PropertyType | "automatic";
  count: number;
}

const TYPE_ICONS: Record<PropertyType, LucideIcon> = {
  text: Type,
  list: List,
  number: Hash,
  checkbox: CheckSquare,
  date: Calendar,
  datetime: CalendarClock,
  tags: Tags,
};

const TYPE_LABELS: Record<PropertyType, string> = {
  text: "Text",
  list: "List",
  number: "Number",
  checkbox: "Checkbox",
  date: "Date",
  datetime: "Date & time",
  tags: "Tags",
};

const TYPE_ORDER: PropertyType[] = [
  "text",
  "list",
  "number",
  "checkbox",
  "date",
  "datetime",
  "tags",
];

/** Resolve the effective PropertyType for an existing-property
 *  suggestion (picked from the AddPropertyRow dropdown).
 *
 *  Policy (QA round 3): any property the user already has in the vault
 *  should accept MULTIPLE entries when re-used on another note — same
 *  cursor / Enter-to-add behavior as `tags`. So everything routes
 *  through the list / tags chip editor unless the stored type is
 *  explicitly a scalar (number, date, datetime, checkbox), in which
 *  case we honor that intrinsic shape.
 *
 *  Only freshly-typed brand-new property names (committed via
 *  `commit()`, not `commitFromSuggestion()`) stay as a single-value
 *  text input.
 */
export function resolveSuggestionType(
  name: string,
  storedType: PropertyType | "automatic",
): PropertyType {
  const lower = name.toLowerCase();
  if (lower === "tags") return "tags";
  // Preserve intrinsically scalar types — forcing them to list would
  // misrepresent properties the user (or another note) deliberately
  // typed as a number / date / checkbox.
  if (
    storedType === "number" ||
    storedType === "checkbox" ||
    storedType === "date" ||
    storedType === "datetime"
  ) {
    return storedType;
  }
  // Everything else (automatic / text / list) lands in the list chip
  // editor so the user can add multiple entries and the cursor stays
  // put after Enter — matching the tags UX.
  return "list";
}

/** Empty value the new property starts with. Once committed, the user clicks
 *  the row to edit it via the regular EditableValue flow.
 *  Date defaults match Obsidian: today / now. */
export function defaultValueForType(type: PropertyType): unknown {
  switch (type) {
    case "text":
      return "";
    case "number":
      return 0;
    case "checkbox":
      return false;
    case "date": {
      const d = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }
    case "datetime": {
      const d = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      return (
        `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
        `T${pad(d.getHours())}:${pad(d.getMinutes())}`
      );
    }
    case "list":
    case "tags":
      return [];
  }
}

interface AddPropertyRowProps {
  /** Keys already on this note. Used to block duplicates. */
  existingKeys: string[];
  /** Persist a new key. Parent sends `PATCH set: {[key]: defaultValue}`. */
  onAdd: (key: string, value: unknown) => Promise<void> | void;
  /** Externally bumped counter — every time it changes, the row opens (and
   *  focuses the name input). Used by the command palette's "Add file
   *  property" command to drive the row from outside without giving callers
   *  imperative access to the internal state. */
  openSignal?: number;
  /** Fired whenever the row transitions from open to closed (either via a
   *  successful commit or an outside-click cancel). Lets the parent reset
   *  any "an add is in-flight" flag — e.g. the PropertiesPane uses it to
   *  collapse the inline row back to its default state. */
  onClose?: () => void;
}

export function AddPropertyRow({
  existingKeys,
  onAdd,
  openSignal,
  onClose,
}: AddPropertyRowProps) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<PropertyType>("text");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Active suggestion index — driven by ArrowUp/ArrowDown, also reset on
  // every name keystroke so the highlight follows the freshly-filtered list.
  const [activeSuggestion, setActiveSuggestion] = useState(-1);

  const nameInputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);
  const pickerBtnRef = useRef<HTMLButtonElement>(null);
  const pickerListRef = useRef<HTMLDivElement>(null);
  // Viewport-fixed coords for the suggestions dropdown. Same fix as the
  // value-suggestions list: when the row lives inside an `overflow:auto`
  // ancestor (the NewRecordPopover or the right-sidebar PropertiesPanel),
  // an absolutely-positioned list gets clipped at the popover edge. Using
  // `position: fixed` with viewport coords lets it float above the clip
  // box and auto-flip above the input when there's no room below.
  const [suggestCoords, setSuggestCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  // Same fixed-coord treatment for the type-picker dropdown (the small
  // `T` glyph → Text / List / Number / … menu). Was clipped at the
  // popover edge with its old `position: absolute`.
  const [pickerCoords, setPickerCoords] = useState<{
    top: number;
    left: number;
    placeAbove: boolean;
  } | null>(null);

  // Vault-wide property aggregate. We fetch on mount (cheap, SWR-cached
  // and already populated by the right-sidebar All-Properties panel) so the
  // suggestion list is ready the instant the row expands.
  const { data: vaultProperties } = useSWR<VaultPropertySummary[]>(
    "/api/properties",
    fetcher,
  );

  // Filter: exclude keys already on this note + substring-match the draft
  // name (case-insensitive). Empty draft shows the full list. Already
  // sorted A→Z by the backend.
  const existingKeysSet = useMemo(
    () => new Set(existingKeys.map((k) => k.toLowerCase())),
    [existingKeys],
  );
  const visibleSuggestions = useMemo(() => {
    if (!vaultProperties) return [] as VaultPropertySummary[];
    const q = name.trim().toLowerCase();
    return vaultProperties.filter((p) => {
      if (existingKeysSet.has(p.name.toLowerCase())) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q);
    });
  }, [vaultProperties, name, existingKeysSet]);

  // Auto-focus the name input as soon as the row expands; reset state +
  // notify the parent on close. `wasOpenRef` distinguishes a real close
  // transition (open → closed) from the initial mount, where `open` starts
  // false and we'd otherwise fire `onClose` for no reason.
  //
  // `openedAtRef` records when the row was last opened. The Radix menu
  // that invoked us restores focus to its trigger element on close, which
  // happens a tick or two AFTER we mount + focus our input. Without a
  // grace window the resulting blur fires `commit()`, which closes the
  // row before the user sees it. We swallow blurs that land inside that
  // window in `onNameBlur` below.
  const wasOpenRef = useRef(false);
  const openedAtRef = useRef<number>(0);
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      openedAtRef.current = Date.now();
      // setTimeout (not queueMicrotask) lets Radix's focus-restore land
      // first — when we focus, we're the last writer and nobody steals it
      // back. 60ms covers Chrome / Firefox / Safari's close-animation
      // budget on slower machines.
      const t = window.setTimeout(() => nameInputRef.current?.focus(), 60);
      return () => window.clearTimeout(t);
    }
    setName("");
    setType("text");
    setError(null);
    setPickerOpen(false);
    setActiveSuggestion(-1);
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      onClose?.();
    }
  }, [open, onClose]);

  // Parent bumps `openSignal` (starts at 0, monotonically increases) to
  // force the row open from outside — e.g. the command palette's "Add
  // file property" command. Treat 0 as the sentinel "no signal yet"; any
  // non-zero, *changed* value opens the row.
  //
  // Why init the ref to 0 instead of `openSignal`: the parent can flip
  // the signal from 0 → 1 *before* this row even mounts (the empty-pane
  // case where PropertiesPane only renders us once `addPropertyRequested`
  // is true). Initialising with the current `openSignal` would capture
  // the post-bump value, making the equality check skip the very first
  // open. Anchoring on 0 means a "first signal" still registers as a
  // change and opens the row.
  const lastSignalRef = useRef<number>(0);
  useEffect(() => {
    if (!openSignal) return;
    if (openSignal === lastSignalRef.current) return;
    lastSignalRef.current = openSignal;
    setOpen(true);
  }, [openSignal]);

  // Position the suggestions dropdown with viewport-fixed coords measured
  // from the input. Re-runs on resize and any ancestor capture-phase
  // scroll so the dropdown follows the input if the popover scrolls.
  const suggestionsVisible =
    open && !pickerOpen && visibleSuggestions.length > 0;
  useLayoutEffect(() => {
    if (!suggestionsVisible) {
      setSuggestCoords(null);
      return;
    }
    const reposition = () => {
      const input = nameInputRef.current;
      if (!input) return;
      const r = input.getBoundingClientRect();
      const listHeight = suggestionsRef.current?.offsetHeight ?? 220;
      const GAP = 4;
      const PAD = 8;
      const viewportH = window.innerHeight;
      const viewportW = window.innerWidth;
      const spaceBelow = viewportH - r.bottom - GAP - PAD;
      const spaceAbove = r.top - GAP - PAD;
      // Prefer the side with MORE room — the "Add property" row often sits
      // near the bottom of a scroll panel where below has only a few px
      // free, so flipping above makes the full suggestion list visible.
      const placeAbove = spaceAbove > spaceBelow;
      const available = placeAbove ? spaceAbove : spaceBelow;
      const maxHeight = Math.max(60, Math.min(available, 280));
      const width = Math.max(r.width, 240);
      const maxLeft = viewportW - width - PAD;
      const left = Math.max(PAD, Math.min(r.left, maxLeft));
      const top = placeAbove
        ? Math.max(PAD, r.top - Math.min(listHeight, maxHeight) - GAP)
        : r.bottom + GAP;
      setSuggestCoords({ top, left, width, maxHeight });
    };
    reposition();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [suggestionsVisible, visibleSuggestions.length]);

  // Same idea for the type picker — anchor its small dropdown to the T
  // button via viewport-fixed coords so the popover's overflow can't
  // hide the option list.
  useLayoutEffect(() => {
    if (!pickerOpen) {
      setPickerCoords(null);
      return;
    }
    const reposition = () => {
      const btn = pickerBtnRef.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      const listHeight = pickerListRef.current?.offsetHeight ?? 220;
      const GAP = 2;
      const PAD = 8;
      const viewportH = window.innerHeight;
      const viewportW = window.innerWidth;
      const spaceBelow = viewportH - r.bottom - GAP - PAD;
      const placeAbove =
        spaceBelow < Math.min(listHeight, 180) &&
        r.top - GAP - PAD > spaceBelow;
      const top = placeAbove
        ? Math.max(PAD, r.top - listHeight - GAP)
        : r.bottom + GAP;
      const left = Math.max(PAD, Math.min(r.left, viewportW - 180 - PAD));
      setPickerCoords({ top, left, placeAbove });
    };
    reposition();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [pickerOpen]);

  // Click-outside commits the typed name (Obsidian behavior: clicking away
  // saves the in-flight add rather than discarding it). Empty name → close
  // silently; duplicate → keep open and show the error.
  //
  // The listener is registered on the next tick, not synchronously, to
  // dodge a race when the row is opened by an external click (a menu
  // item, a command-palette pick): React's synthetic-event handler runs
  // first, flushes the state update that mounts us, then the *native*
  // event keeps bubbling. A listener attached synchronously here would
  // catch that original native click as "outside" and immediately close
  // the row — that was the flicker / "auto-add" symptom users reported.
  // Deferring to the next macrotask lets the native event fully drain
  // before we start watching.
  //
  // commit() captures `name`/`type`/`onAdd` via closure; we route through
  // a ref so the click-outside listener always invokes the LATEST commit
  // (with the current draft). Otherwise it would close over the first
  // render's empty state and never save the user's typing.
  const commitRef = useRef<() => Promise<void> | void>(() => {});
  useEffect(() => {
    if (!open) return;
    let armed = false;
    const armTimer = window.setTimeout(() => {
      armed = true;
    }, 0);
    function onDocMouseDown(e: MouseEvent) {
      if (!armed) return;
      if (!containerRef.current) return;
      if (!containerRef.current.contains(e.target as Node)) {
        void commitRef.current();
      }
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => {
      window.clearTimeout(armTimer);
      document.removeEventListener("mousedown", onDocMouseDown);
    };
  }, [open]);

  async function commit() {
    const key = name.trim();
    if (!key) {
      setOpen(false);
      return;
    }
    if (existingKeys.includes(key)) {
      setError(`A property named "${key}" already exists`);
      return;
    }
    setError(null);
    setOpen(false);
    await onAdd(key, defaultValueForType(type));
  }

  // Keep commitRef pointed at the LATEST commit closure so the document
  // mousedown listener (registered once per open transition) reads
  // current `name` / `type` / `onAdd` rather than stale values from when
  // the row first opened. No deps → runs after every render.
  useEffect(() => {
    commitRef.current = commit;
  });

  // Pick a suggestion from the dropdown — bypasses the draft `name`/`type`
  // state because the suggestion is authoritative (vault-derived). Type
  // resolution: builtin list-type keys (cssclasses, aliases, tags) are
  // FORCED to their natural multi-entry shape even when the vault's
  // stored type is `automatic`, so the chip field shows up the moment
  // the user picks the suggestion. Everything else collapses
  // `automatic → text` for a single-value empty start.
  async function commitFromSuggestion(s: VaultPropertySummary) {
    if (existingKeys.includes(s.name)) {
      setError(`A property named "${s.name}" already exists`);
      return;
    }
    const resolvedType = resolveSuggestionType(s.name, s.type);
    setError(null);
    setOpen(false);
    // Persist the resolved type to the vault property registry so the
    // PropertiesPane's type-override map keeps reflecting it on
    // subsequent reads (the backend collapses `categories: []` to a
    // bare key, which would otherwise re-parse as null and infer
    // back to "text"). Best-effort: a failure here doesn't block the
    // actual property add.
    if (s.type === "automatic" || s.type !== resolvedType) {
      try {
        await mutationFetcher(
          `/api/properties/${encodeURIComponent(s.name)}/type`,
          { arg: { type: resolvedType } },
          "PATCH",
        );
      } catch {
        /* type-registry update is non-fatal */
      }
    }
    await onAdd(s.name, defaultValueForType(resolvedType));
  }

  function onNameKey(e: KeyboardEvent<HTMLInputElement>) {
    if (visibleSuggestions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveSuggestion((i) =>
          i + 1 >= visibleSuggestions.length ? 0 : i + 1,
        );
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveSuggestion((i) =>
          i <= 0 ? visibleSuggestions.length - 1 : i - 1,
        );
        return;
      }
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (activeSuggestion >= 0 && visibleSuggestions[activeSuggestion]) {
        void commitFromSuggestion(visibleSuggestions[activeSuggestion]);
        return;
      }
      void commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-1 flex items-center gap-1 text-[13px] text-[color:var(--obs-text-faint,#888)] hover:text-[color:var(--obs-text,#dcddde)]"
      >
        <Plus className="h-3.5 w-3.5" />
        <span>Add property</span>
      </button>
    );
  }

  const TypeIcon = TYPE_ICONS[type];

  return (
    <div ref={containerRef} className="relative">
      <div
        className={cn(
          "grid grid-cols-[160px_1fr] items-center gap-3 px-2 py-1.5",
          // Same hover-only border as PropertyRow above — the box reserves
          // its 1px slot up-front so showing the hover ring doesn't shift
          // the column layout by a pixel.
          "rounded-md border border-transparent hover:border-white/[0.06]",
          "text-[13px] text-[color:var(--obs-text-muted,#a3a3a3)]",
        )}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            ref={pickerBtnRef}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPickerOpen((v) => !v);
            }}
            className="flex items-center justify-center h-5 w-5 shrink-0 rounded hover:bg-white/[0.04]"
            aria-label="Property type"
            title={TYPE_LABELS[type]}
          >
            <TypeIcon className="h-3.5 w-3.5 opacity-80" />
          </button>
          <input
            ref={nameInputRef}
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setActiveSuggestion(-1);
              if (error) setError(null);
            }}
            onBlur={() => {
              // Swallow blurs that fire inside the open-transition window
              // (see `openedAtRef` above). The Radix menu that invoked us
              // restores focus to its trigger on close, which steals focus
              // away from this freshly-focused input — without the guard
              // the resulting blur would commit-with-empty-name and close
              // the row before the user could type anything.
              if (Date.now() - openedAtRef.current < 200) return;
              // Defer so the type-picker click and suggestion-row click
              // don't lose the value before they fire.
              setTimeout(() => {
                if (!pickerOpen) void commit();
              }, 0);
            }}
            onKeyDown={onNameKey}
            placeholder="Property name"
            className={cn(
              "min-w-0 flex-1 bg-transparent outline-none py-0.5",
              "text-[color:var(--obs-text,#dcddde)]",
              "border-b",
              error
                ? "border-[color:var(--obs-red,#e06c75)]"
                : "border-[color:var(--obs-accent,#8b5cf6)]/40",
            )}
          />
        </div>
        <div className="text-[color:var(--obs-text-faint,#666)] italic text-[12px]">
          {TYPE_LABELS[type]}
        </div>
      </div>

      {error ? (
        <div className="ml-[28px] -mt-1 mb-1 text-[12px] text-[color:var(--obs-red,#e06c75)]">
          {error}
        </div>
      ) : null}

      {pickerOpen ? (
        <div
          ref={pickerListRef}
          style={{
            position: "fixed",
            top: pickerCoords?.top,
            left: pickerCoords?.left,
            width: 180,
            visibility: pickerCoords ? "visible" : "hidden",
            zIndex: 70,
          }}
          // Don't bubble mousedown to document — the container's
          // click-outside listener would otherwise close the whole
          // AddPropertyRow when the user clicks a type option that's
          // now rendered outside the row's DOM subtree.
          onMouseDown={(e) => e.stopPropagation()}
          className={cn(
            "py-1",
            "bg-[#2a2a2a] border border-black/40 rounded-md shadow-[0_10px_30px_rgba(0,0,0,0.5)]",
          )}
        >
          {TYPE_ORDER.map((t) => {
            const ItemIcon = TYPE_ICONS[t];
            return (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setType(t);
                  setPickerOpen(false);
                  // Return focus to the name input for fast keyboard entry.
                  queueMicrotask(() => nameInputRef.current?.focus());
                }}
                className={cn(
                  "flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[13px]",
                  "text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.04]",
                  t === type && "bg-white/[0.04]",
                )}
              >
                <ItemIcon className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span>{TYPE_LABELS[t]}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* ── Vault-wide name suggestions ─────────────────────────────
       *
       *  Lists every property name that already exists somewhere in the
       *  vault (minus the ones already on this note). Picking a row
       *  inserts the name on this note with its existing type — it does
       *  NOT navigate to any file. Hidden while the type picker is open
       *  so the two popovers don't overlap.
       */}
      {!pickerOpen && visibleSuggestions.length > 0 ? (
        <div
          ref={suggestionsRef}
          role="listbox"
          style={{
            position: "fixed",
            top: suggestCoords?.top,
            left: suggestCoords?.left,
            width: suggestCoords?.width,
            maxHeight: suggestCoords?.maxHeight,
            // Hidden until measured to avoid a one-frame flash at (0,0).
            visibility: suggestCoords ? "visible" : "hidden",
            zIndex: 70,
            overflowY: "auto",
          }}
          className={cn(
            "py-1",
            "bg-[#2a2a2a] border border-black/40 rounded-md shadow-[0_10px_30px_rgba(0,0,0,0.5)]",
          )}
          // Block the input's blur from firing on row mousedown so the
          // pending commit doesn't wipe state before onClick lands.
          onMouseDown={(e) => e.preventDefault()}
        >
          {visibleSuggestions.map((p, i) => {
            const ItemIcon =
              TYPE_ICONS[(p.type === "automatic" ? "text" : p.type) as PropertyType];
            const active = i === activeSuggestion;
            return (
              <button
                key={p.name}
                type="button"
                role="option"
                aria-selected={active}
                data-active={active || undefined}
                onMouseEnter={() => setActiveSuggestion(i)}
                onClick={() => void commitFromSuggestion(p)}
                className={cn(
                  "flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[13px]",
                  "text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.06]",
                  "data-[active]:bg-white/[0.06]",
                )}
              >
                <ItemIcon className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span className="truncate">{p.name}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
