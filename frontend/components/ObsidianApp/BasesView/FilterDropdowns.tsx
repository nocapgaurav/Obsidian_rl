"use client";

// Custom select dropdowns used in the filter popover. Three variants:
//
//   • ConjunctionSelect — "All / Any / None of the following are true"
//   • PropertySelect    — pick a property (file / file.name / frontmatter
//                         key / etc.) with a search box at the top
//   • OperatorSelect    — pick an operator (contains / is / links to / …)
//                         with a search box + checkmark on the active row
//
// All three share the same visual language to match Obsidian's filter
// popover: dark popup, rounded, search input, accent highlight on the
// selected row, hover state on the rest. The triggers use lucide's
// `ChevronsUpDown` icon to signal "this opens a list", matching the
// reference screenshots.

import {
  Check,
  ChevronsUpDown,
  File,
  Search,
  type LucideIcon,
} from "lucide-react";
import {
  forwardRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { cn } from "@/lib/utils";

import {
  CONJUNCTION_LABELS,
  OP_LABELS,
  TYPE_ICONS,
  type ConjunctionKind,
  type OpKind,
  type PropertyOption,
} from "./filterTypes";

// ── Shared atoms ────────────────────────────────────────────────────────

function PopoverList({
  triggerRef,
  children,
  width,
  className,
}: {
  triggerRef: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
  /** Optional explicit pixel width; otherwise grows up to viewport. */
  width?: number;
  className?: string;
}) {
  // Render with `position: fixed` at viewport-computed coords so the
  // dropdown floats above any ancestor's `overflow:auto` clipping —
  // particularly the FilterPopover, which has `maxHeight + overflowY:
  // auto` for tall-content scrolling and was otherwise clipping these
  // sub-dropdowns inside its body. Measures the trigger's rect on open
  // + on resize/scroll, and auto-flips to open above the trigger if
  // there's not enough space below.
  const listRef = useRef<HTMLUListElement>(null);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    placeAbove: boolean;
    maxHeight: number;
  } | null>(null);

  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const reposition = () => {
      const tRect = trigger.getBoundingClientRect();
      const list = listRef.current;
      const listHeight = list?.offsetHeight ?? 260;
      const listWidth = width ?? list?.offsetWidth ?? tRect.width;
      const PAD = 8;
      const GAP = 4;
      const viewportH = window.innerHeight;
      const viewportW = window.innerWidth;
      const spaceBelow = viewportH - tRect.bottom - GAP - PAD;
      const spaceAbove = tRect.top - GAP - PAD;
      const placeAbove =
        spaceBelow < Math.min(listHeight, 200) && spaceAbove > spaceBelow;
      const maxH = Math.max(
        120,
        placeAbove ? spaceAbove : spaceBelow,
      );
      // Horizontal clamp: prefer aligning to trigger's left edge; if
      // that overflows, slide left until the right edge fits.
      const idealLeft = tRect.left;
      const maxLeft = viewportW - listWidth - PAD;
      const left = Math.max(PAD, Math.min(idealLeft, maxLeft));
      const top = placeAbove ? tRect.top - listHeight - GAP : tRect.bottom + GAP;
      setCoords({ top, left, placeAbove, maxHeight: maxH });
    };
    reposition();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [triggerRef, width]);

  const triggerRect = triggerRef.current?.getBoundingClientRect();
  const fixedWidth = width ?? triggerRect?.width;

  return (
    <ul
      ref={listRef}
      role="listbox"
      // The trigger wrappers' `useClickOutside` listens on document
      // mousedown; since the list is now position-fixed and rendered
      // outside the wrapper's subtree, an option click would otherwise
      // bubble up to document, fail the "is inside wrapRef" check, and
      // close the dropdown before the option's onClick fires. Stopping
      // propagation here keeps the click-outside semantics for clicks
      // anywhere ELSE on the page while letting options receive their
      // click event normally.
      onMouseDown={(e) => e.stopPropagation()}
      style={{
        position: "fixed",
        top: coords?.top,
        left: coords?.left,
        width: fixedWidth,
        maxHeight: coords?.maxHeight,
        // Hidden until measured to avoid a one-frame flash at the
        // trigger's original DOM position before useLayoutEffect runs.
        visibility: coords ? "visible" : "hidden",
        zIndex: 70,
        overflowY: "auto",
      }}
      className={cn(
        "rounded-md border border-black/40 bg-[#2a2a2a] shadow-[0_10px_30px_rgba(0,0,0,0.5)] py-1",
        className,
      )}
    >
      {children}
    </ul>
  );
}

function SearchRow({
  value,
  onChange,
  placeholder = "Search...",
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  // Auto-focus on mount so the user can start typing immediately when the
  // dropdown opens — matches Obsidian's filter dropdown UX.
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div className="flex items-center gap-2 px-3 py-1.5">
      <Search
        className="h-3.5 w-3.5 shrink-0 opacity-50"
        strokeWidth={1.75}
      />
      <input
        ref={ref}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        className={cn(
          "flex-1 bg-transparent text-[12.5px] outline-none",
          "text-[color:var(--obs-text,#dcddde)]",
          "placeholder:text-[color:var(--obs-text-faint,#666)]",
        )}
      />
    </div>
  );
}

const Trigger = forwardRef<
  HTMLButtonElement,
  {
    Icon?: LucideIcon | null;
    label: string;
    open: boolean;
    onToggle: () => void;
    className?: string;
    iconAccent?: boolean;
  }
>(function Trigger(
  { Icon, label, open, onToggle, className, iconAccent },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className={cn(
        "flex items-center justify-between gap-1.5 rounded px-2 py-1",
        "bg-white/[0.04] outline-none",
        "text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.06]",
        className,
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {Icon ? (
          <Icon
            className={cn(
              "h-3.5 w-3.5 shrink-0",
              iconAccent ? "opacity-90" : "opacity-70",
            )}
            strokeWidth={1.75}
          />
        ) : null}
        <span className="truncate">{label}</span>
      </span>
      <ChevronsUpDown
        className="h-3 w-3 shrink-0 opacity-60"
        strokeWidth={2}
      />
    </button>
  );
});

function useClickOutside(
  ref: React.RefObject<HTMLDivElement | null>,
  active: boolean,
  onOutside: () => void,
) {
  useEffect(() => {
    if (!active) return;
    function onDown(e: MouseEvent) {
      if (!ref.current) return;
      if (!ref.current.contains(e.target as Node)) onOutside();
    }
    // CAPTURE phase. The FilterPopover root has `onMouseDown={isolate}`
    // which calls e.stopPropagation() — React's stopPropagation also
    // halts the native event, so a bubble-phase window listener never
    // sees clicks that originate inside the popover. Capture fires on
    // the way down (window → target) before any bubble-phase handler
    // can stop it, so clicking a sibling dropdown's trigger correctly
    // closes whichever dropdown was open.
    window.addEventListener("mousedown", onDown, true);
    return () => window.removeEventListener("mousedown", onDown, true);
  }, [active, ref, onOutside]);
}

// ── ConjunctionSelect ───────────────────────────────────────────────────

const CONJUNCTION_ORDER: ConjunctionKind[] = ["and", "or", "none"];

interface ConjunctionSelectProps {
  value: ConjunctionKind;
  onChange: (next: ConjunctionKind) => void;
  className?: string;
}

export function ConjunctionSelect({
  value,
  onChange,
  className,
}: ConjunctionSelectProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useClickOutside(wrapRef, open, () => setOpen(false));

  return (
    <div ref={wrapRef} className={cn("relative", className)}>
      <Trigger
        ref={triggerRef}
        label={CONJUNCTION_LABELS[value]}
        open={open}
        onToggle={() => setOpen((o) => !o)}
        className="w-full"
      />
      {open ? (
        <PopoverList triggerRef={triggerRef}>
          {CONJUNCTION_ORDER.map((k) => (
            <li key={k}>
              <button
                type="button"
                role="option"
                aria-selected={value === k}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(k);
                  setOpen(false);
                }}
                className={cn(
                  "w-full text-left px-3 h-[28px] text-[12.5px] flex items-center cursor-pointer",
                  value === k
                    ? "bg-[color:var(--obs-accent,#5b67ca)] text-white"
                    : "text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.06]",
                )}
              >
                {CONJUNCTION_LABELS[k]}
              </button>
            </li>
          ))}
        </PopoverList>
      ) : null}
    </div>
  );
}

// ── PropertySelect ──────────────────────────────────────────────────────

interface PropertySelectProps {
  value: string;
  options: PropertyOption[];
  onChange: (key: string) => void;
  className?: string;
}

export function PropertySelect({
  value,
  options,
  onChange,
  className,
}: PropertySelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useClickOutside(wrapRef, open, () => setOpen(false));

  const current = options.find((o) => o.key === value);
  const currentLabel = current?.label ?? value;
  const CurrentIcon = value === "file" ? File : TYPE_ICONS[current?.type ?? "text"];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) || o.key.toLowerCase().includes(q),
    );
  }, [options, query]);

  function commit(next: string) {
    onChange(next);
    setOpen(false);
    setQuery("");
  }

  return (
    <div ref={wrapRef} className={cn("relative", className)}>
      <Trigger
        ref={triggerRef}
        Icon={CurrentIcon}
        label={currentLabel}
        open={open}
        onToggle={() => setOpen((o) => !o)}
        className="w-full"
      />
      {open ? (
        <PopoverList triggerRef={triggerRef} width={220}>
          <SearchRow value={query} onChange={setQuery} />
          <div className="overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="px-3 py-2 text-[12px] text-[color:var(--obs-text-faint,#666)]">
                No matches
              </div>
            ) : (
              filtered.map((opt) => {
                const Icon =
                  opt.key === "file" ? File : TYPE_ICONS[opt.type];
                const selected = opt.key === value;
                return (
                  <li key={opt.key}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => commit(opt.key)}
                      className={cn(
                        "w-full text-left px-3 h-[28px] text-[12.5px] flex items-center gap-2 cursor-pointer",
                        "text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.06]",
                      )}
                    >
                      <Icon
                        className="h-3.5 w-3.5 shrink-0 opacity-70"
                        strokeWidth={1.75}
                      />
                      <span className="flex-1 truncate">{opt.label}</span>
                      {selected ? (
                        <Check
                          className="h-3.5 w-3.5 opacity-80"
                          strokeWidth={2}
                        />
                      ) : null}
                    </button>
                  </li>
                );
              })
            )}
          </div>
        </PopoverList>
      ) : null}
    </div>
  );
}

// ── OperatorSelect ──────────────────────────────────────────────────────

interface OperatorSelectProps {
  value: OpKind;
  options: OpKind[];
  onChange: (op: OpKind) => void;
  className?: string;
}

export function OperatorSelect({
  value,
  options,
  onChange,
  className,
}: OperatorSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useClickOutside(wrapRef, open, () => setOpen(false));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((op) => OP_LABELS[op].toLowerCase().includes(q));
  }, [options, query]);

  function commit(next: OpKind) {
    onChange(next);
    setOpen(false);
    setQuery("");
  }

  return (
    <div ref={wrapRef} className={cn("relative", className)}>
      <Trigger
        ref={triggerRef}
        label={OP_LABELS[value]}
        open={open}
        onToggle={() => setOpen((o) => !o)}
        className="w-full"
      />
      {open ? (
        <PopoverList triggerRef={triggerRef} width={220}>
          <SearchRow value={query} onChange={setQuery} />
          <div className="overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="px-3 py-2 text-[12px] text-[color:var(--obs-text-faint,#666)]">
                No matches
              </div>
            ) : (
              filtered.map((op) => {
                const selected = op === value;
                return (
                  <li key={op}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => commit(op)}
                      className={cn(
                        "w-full text-left px-3 h-[28px] text-[12.5px] flex items-center gap-2 cursor-pointer",
                        "text-[color:var(--obs-text,#dcddde)] hover:bg-white/[0.06]",
                      )}
                    >
                      <span className="flex-1 truncate">{OP_LABELS[op]}</span>
                      {selected ? (
                        <Check
                          className="h-3.5 w-3.5 opacity-80"
                          strokeWidth={2}
                        />
                      ) : null}
                    </button>
                  </li>
                );
              })
            )}
          </div>
        </PopoverList>
      ) : null}
    </div>
  );
}
