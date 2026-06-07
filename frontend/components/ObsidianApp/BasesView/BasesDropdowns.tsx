"use client";

// Custom dropdowns shared by the Bases Sort / Group-by row. Both mirror
// Obsidian's exact UI:
//   ┌──────────────────────┐
//   │ 🔍 Search…           │
//   ├──────────────────────┤
//   │ ≡ folder   file.folder │  ← icon + label + faded key (PropertyDropdown only)
//   │ … (A→Z ✓ for DirectionDropdown)
//   └──────────────────────┘
//
// They render via `position: fixed` against the trigger's bounding rect so
// the panel can extend past the parent popover's clip box, but stay DOM
// descendants of the popover so its outside-click guard doesn't fire when
// the user interacts with the panel.

import {
  AlignLeft,
  Calendar,
  CalendarClock,
  Check,
  CheckSquare,
  ChevronsUpDown,
  Hash,
  List as ListIcon,
  Search,
  type LucideIcon,
} from "lucide-react";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { cn } from "@/lib/utils";
import type { BasePropertyType } from "@/lib/bases";

export interface PropertyOption {
  key: string;
  label: string;
  type: BasePropertyType;
}

// `text` uses `AlignLeft` (three horizontal lines) — closest lucide glyph
// to Obsidian's text-property icon. The capital-T `Type` icon doesn't match
// what the real app shows in its property pickers.
export const TYPE_ICONS: Record<BasePropertyType, LucideIcon> = {
  text: AlignLeft,
  list: ListIcon,
  number: Hash,
  date: Calendar,
  datetime: CalendarClock,
  checkbox: CheckSquare,
};

export function directionLabels(
  type: BasePropertyType,
): { asc: string; desc: string } {
  switch (type) {
    case "number":
      return { asc: "0 → 1", desc: "1 → 0" };
    case "date":
      return { asc: "Oldest first", desc: "Newest first" };
    case "checkbox":
      return { asc: "Unchecked first", desc: "Checked first" };
    default:
      return { asc: "A → Z", desc: "Z → A" };
  }
}

export function typeForKey(
  key: string,
  options: PropertyOption[],
): BasePropertyType {
  return options.find((o) => o.key === key)?.type ?? "text";
}

// ── PropertyDropdown ─────────────────────────────────────────────────────

export function PropertyDropdown({
  value,
  options,
  onChange,
  placeholder = "Property",
}: {
  value: string | null;
  options: PropertyOption[];
  onChange: (next: string | null) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [coords, setCoords] = useState<{
    left: number;
    top: number;
    width: number;
  } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const current = value ? options.find((o) => o.key === value) ?? null : null;
  const CurrentIcon = current ? TYPE_ICONS[current.type] : null;

  const computeCoords = () => {
    if (!btnRef.current) return null;
    const r = btnRef.current.getBoundingClientRect();
    const width = Math.max(r.width, 260);
    const panelH = panelRef.current?.offsetHeight ?? 340;
    const H = typeof window !== "undefined" ? window.innerHeight : 800;
    const W = typeof window !== "undefined" ? window.innerWidth : 1200;
    const GAP = 4;
    const PAD = 8;
    const spaceBelow = H - r.bottom - GAP - PAD;
    const spaceAbove = r.top - GAP - PAD;
    const placeAbove = spaceBelow < panelH && spaceAbove > spaceBelow;
    const top = placeAbove
      ? Math.max(PAD, r.top - Math.min(panelH, spaceAbove) - GAP)
      : r.bottom + GAP;
    const left = Math.max(PAD, Math.min(r.left, W - width - PAD));
    return { left, top, width };
  };

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    setCoords(computeCoords());
    setQuery("");
  }, [open]);

  // Re-derive coords on scroll/resize so the panel follows the trigger when
  // the parent popover's content scrolls underneath it.
  useEffect(() => {
    if (!open) return;
    const reposition = () => setCoords(computeCoords());
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    return () => {
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as Node;
      if (panelRef.current?.contains(t)) return;
      if (btnRef.current?.contains(t)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) || o.key.toLowerCase().includes(q),
    );
  }, [options, query]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex w-full items-center gap-2 rounded bg-white/[0.04] px-2 py-1 text-left",
          "hover:bg-white/[0.06] outline-none",
        )}
      >
        {CurrentIcon ? (
          <CurrentIcon
            className="h-3.5 w-3.5 opacity-70 shrink-0"
            strokeWidth={1.75}
          />
        ) : null}
        <span
          className={cn(
            "flex-1 truncate text-[13px]",
            current ? "" : "text-[color:var(--obs-text-faint,#666)]",
          )}
        >
          {current ? current.label : placeholder}
        </span>
        <ChevronsUpDown
          className="h-3 w-3 opacity-60 shrink-0"
          strokeWidth={1.75}
        />
      </button>

      {open && coords ? (
        <div
          ref={panelRef}
          data-bases-popover="property-dropdown"
          style={{
            position: "fixed",
            left: coords.left,
            top: coords.top,
            width: coords.width,
            maxHeight: 340,
            zIndex: 70,
          }}
          className={cn(
            "flex flex-col overflow-hidden rounded-md border border-black/40",
            "bg-[#2a2a2a] shadow-[0_10px_30px_rgba(0,0,0,0.5)]",
          )}
        >
          <div className="border-b border-white/[0.06] p-1.5">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-50"
                strokeWidth={1.75}
              />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search..."
                className={cn(
                  "w-full rounded bg-white/[0.04] py-1.5 pl-7 pr-2 text-[12.5px] outline-none",
                  "focus:bg-white/[0.06] placeholder:text-[color:var(--obs-text-faint,#666)]",
                )}
              />
            </div>
          </div>
          <div className="overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <div className="px-3 py-2 text-[12px] text-[color:var(--obs-text-faint,#666)]">
                No matches
              </div>
            ) : (
              filtered.map((opt) => {
                const Icon = TYPE_ICONS[opt.type];
                const selected = opt.key === value;
                const showKey = opt.label !== opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      onChange(opt.key);
                      setOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center gap-2 px-2 py-1.5 text-left text-[13px]",
                      "hover:bg-white/[0.06]",
                      selected ? "bg-white/[0.08]" : "",
                    )}
                  >
                    <Icon
                      className="h-3.5 w-3.5 opacity-70 shrink-0"
                      strokeWidth={1.75}
                    />
                    <span className="flex-1 truncate">{opt.label}</span>
                    {showKey ? (
                      <span className="max-w-[45%] truncate text-[11.5px] text-[color:var(--obs-text-faint,#666)]">
                        {opt.key}
                      </span>
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}

// ── DirectionDropdown ────────────────────────────────────────────────────

export type DirectionDropdownHandle = { open: () => void };

export interface DirectionDropdownProps {
  value: "ASC" | "DESC";
  asc: string;
  desc: string;
  onChange: (next: "ASC" | "DESC") => void;
  disabled?: boolean;
}

export const DirectionDropdown = forwardRef<
  DirectionDropdownHandle,
  DirectionDropdownProps
>(function DirectionDropdown(
  { value, asc, desc, onChange, disabled = false },
  ref,
) {
  const [open, setOpen] = useState(false);
  // "Sticky" mode: when the dropdown was opened *programmatically* (the
  // auto-open after a property pick), it stays open until the user picks
  // ASC or DESC — outside clicks are ignored. Manual trigger clicks open
  // the dropdown in the normal mode (any outside click closes it).
  // Escape still works in both modes so the user is never trapped.
  const [sticky, setSticky] = useState(false);
  const [query, setQuery] = useState("");
  const [coords, setCoords] = useState<{
    left: number;
    top: number;
    width: number;
  } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useImperativeHandle(
    ref,
    () => ({
      open: () => {
        if (disabled) return;
        setSticky(true);
        setOpen(true);
      },
    }),
    [disabled],
  );

  const computeCoords = () => {
    if (!btnRef.current) return null;
    const r = btnRef.current.getBoundingClientRect();
    const width = Math.max(r.width, 200);
    const panelH = panelRef.current?.offsetHeight ?? 220;
    const H = typeof window !== "undefined" ? window.innerHeight : 800;
    const W = typeof window !== "undefined" ? window.innerWidth : 1200;
    const GAP = 4;
    const PAD = 8;
    const spaceBelow = H - r.bottom - GAP - PAD;
    const spaceAbove = r.top - GAP - PAD;
    const placeAbove = spaceBelow < panelH && spaceAbove > spaceBelow;
    const top = placeAbove
      ? Math.max(PAD, r.top - Math.min(panelH, spaceAbove) - GAP)
      : r.bottom + GAP;
    const left = Math.max(PAD, Math.min(r.left, W - width - PAD));
    return { left, top, width };
  };

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    setCoords(computeCoords());
    setQuery("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const reposition = () => setCoords(computeCoords());
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    return () => {
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as Node;
      if (panelRef.current?.contains(t)) return;
      if (btnRef.current?.contains(t)) return;
      // In sticky mode, outside clicks are NOT a valid close path —
      // the user must explicitly pick ASC or DESC (or hit Escape).
      // This implements "auto-open then sit there until selection".
      if (sticky) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      // Escape always closes — even in sticky mode — so the user has a
      // bailout if they didn't want to set a direction at all.
      if (e.key === "Escape") {
        setSticky(false);
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, sticky]);

  const label = value === "ASC" ? asc : desc;
  const options = useMemo(
    () => [
      { v: "ASC" as const, label: asc },
      { v: "DESC" as const, label: desc },
    ],
    [asc, desc],
  );
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, query]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          // Trigger click is the user explicitly toggling — exit sticky
          // mode whatever the previous state was. Manual interaction
          // always wins over the "must pick" lock.
          setSticky(false);
          setOpen((v) => !v);
        }}
        className={cn(
          "flex min-w-[110px] items-center gap-1.5 rounded bg-white/[0.04] px-2 py-1 text-left",
          "hover:bg-white/[0.06] outline-none",
          disabled ? "opacity-50 cursor-not-allowed hover:bg-white/[0.04]" : "",
        )}
      >
        <span className="flex-1 truncate text-[13px]">{label}</span>
        <ChevronsUpDown
          className="h-3 w-3 opacity-60 shrink-0"
          strokeWidth={1.75}
        />
      </button>
      {open && coords ? (
        <div
          ref={panelRef}
          data-bases-popover="direction-dropdown"
          style={{
            position: "fixed",
            left: coords.left,
            top: coords.top,
            width: coords.width,
            zIndex: 70,
          }}
          className={cn(
            "flex flex-col overflow-hidden rounded-md border border-black/40",
            "bg-[#2a2a2a] shadow-[0_10px_30px_rgba(0,0,0,0.5)]",
          )}
        >
          <div className="border-b border-white/[0.06] p-1.5">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-50"
                strokeWidth={1.75}
              />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search..."
                className={cn(
                  "w-full rounded bg-white/[0.04] py-1.5 pl-7 pr-2 text-[12.5px] outline-none",
                  "focus:bg-white/[0.06] placeholder:text-[color:var(--obs-text-faint,#666)]",
                )}
              />
            </div>
          </div>
          <div className="py-1">
            {filtered.length === 0 ? (
              <div className="px-3 py-2 text-[12px] text-[color:var(--obs-text-faint,#666)]">
                No matches
              </div>
            ) : (
              filtered.map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  onClick={() => {
                    // Commit the selection AND close the panel. This is
                    // the ONLY path that closes the dropdown when it was
                    // auto-opened (sticky mode); clear sticky so a fresh
                    // open later doesn't inherit it.
                    onChange(opt.v);
                    setSticky(false);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center gap-2 px-2 py-1.5 text-left text-[13px]",
                    "hover:bg-white/[0.06]",
                    value === opt.v ? "bg-white/[0.08]" : "",
                  )}
                >
                  <span className="flex-1 truncate">{opt.label}</span>
                  {value === opt.v ? (
                    <Check
                      className="h-3.5 w-3.5 opacity-80 shrink-0"
                      strokeWidth={2}
                    />
                  ) : null}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </>
  );
});
