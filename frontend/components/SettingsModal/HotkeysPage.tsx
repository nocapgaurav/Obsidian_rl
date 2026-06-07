"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Filter,
  Keyboard,
  Plus,
  RotateCcw,
  Search,
  X,
} from "lucide-react";

import {
  MAX_BINDINGS_PER_COMMAND,
  useHotkeyBindings,
} from "@/hooks/useHotkeyBindings";
import { DISABLED_STYLE } from "@/lib/disabled";
import {
  ALL_HOTKEYS,
  PRIORITY_HOTKEYS,
  displayBinding,
  type HotkeyDef,
  type KeyBinding,
} from "@/lib/hotkeys";

const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta", "ContextMenu", "OS"]);

// Filter buckets the user can switch between via the Filter dropdown.
//   - all:        every hotkey
//   - assigned:   has at least one live binding (default OR user-set)
//   - mine:       live bindings differ from the default catalog — i.e. the
//                 user explicitly bound, rebound, or cleared this command
//   - unassigned: zero live bindings
//   - conflicts:  at least one binding is also bound to another command
type FilterMode = "all" | "assigned" | "mine" | "unassigned" | "conflicts";

const FILTER_OPTIONS: { mode: FilterMode; label: string }[] = [
  { mode: "all", label: "All" },
  { mode: "assigned", label: "Assigned" },
  { mode: "mine", label: "Assigned by me" },
  { mode: "unassigned", label: "Unassigned" },
  { mode: "conflicts", label: "With conflicts" },
];

/** Canonical signature for a KeyBinding — used to group bindings that
 *  resolve to the SAME keystroke. Two commands sharing a signature are in
 *  conflict. `key` lowercased so `A` and `a` collide (real Obsidian treats
 *  the keystroke as case-insensitive when matching modifiers + key). */
function bindingSignature(b: KeyBinding): string {
  return [
    b.ctrl ? "C" : "",
    b.shift ? "S" : "",
    b.alt ? "A" : "",
    "|",
    (b.key ?? "").toLowerCase(),
  ].join("");
}

// Lookup of every command's default binding so the page can tell "user
// override" apart from "factory default" without round-tripping through the
// hotkey hook. PRIORITY_HOTKEYS owns the only defaults today.
const DEFAULT_KEY_BY_ID = new Map<string, KeyBinding | undefined>(
  PRIORITY_HOTKEYS.map((d) => [d.id, d.defaultBinding]),
);

/** True when the live binding list differs from this command's defaults. */
function isUserAssigned(
  id: string,
  liveBindings: readonly KeyBinding[],
): boolean {
  const defaultBinding = DEFAULT_KEY_BY_ID.get(id);
  // Secondary commands (no default) → any binding present = user-assigned.
  if (!defaultBinding) return liveBindings.length > 0;
  // Priority commands with their default still in place → not user-assigned.
  if (liveBindings.length === 1) {
    const b = liveBindings[0];
    if (
      b.key === defaultBinding.key &&
      !!b.ctrl === !!defaultBinding.ctrl &&
      !!b.shift === !!defaultBinding.shift &&
      !!b.alt === !!defaultBinding.alt
    ) {
      return false;
    }
  }
  // Otherwise the user has rebound or cleared the default → user-assigned.
  // ("Cleared" lands here too — `[]` is a deliberate user choice.)
  return true;
}

/**
 * Builds a KeyBinding from a KeyboardEvent. Returns `null` for modifier-only
 * presses so the user can hold modifiers, then commit with a real key.
 *
 * Single-character keys (letters, digits, punctuation, space) without a
 * Ctrl / Alt / Meta modifier are REJECTED — those are the keys the user
 * normally types into notes / inputs, so binding them globally would
 * hijack typing (pressing "a" anywhere would fire whatever command they
 * bound it to). Shift alone doesn't count as a real modifier here
 * because Shift+letter is just the uppercase letter — still typing.
 *
 * Multi-character keys (F1, ArrowUp, Tab, Enter, etc.) are still
 * accepted unmodified — they don't collide with normal text input.
 *
 * The return-shape stays the same; the SingleCharNoModifier rejection
 * gets surfaced as a user notice in the caller so the user understands
 * why their keystroke wasn't captured.
 */
type BindingResult =
  | { ok: true; binding: KeyBinding }
  | {
      ok: false;
      reason: "modifier-only" | "single-char-no-modifier" | "reserved-key";
    };

// Keys we ALWAYS refuse, no matter the modifier. Escape is the universal
// "dismiss" key across the app (and the outer capture handler also uses
// it as a cancel-capture trigger), so binding it under any combo would
// create UX conflicts.
const RESERVED_KEYS = new Set(["Escape"]);

// Keys that would hijack normal typing if bound WITHOUT a real modifier
// (Ctrl / Alt / Meta). Backspace gets explicitly added — by name it's
// not a "single character" so the length === 1 check below misses it,
// but functionally pressing Backspace alone is the destructive edit
// users expect to work everywhere. With Ctrl+Backspace etc. it's a
// useful hotkey (delete-word in many editors), so we still allow the
// modified form.
const TYPING_HIJACK_KEYS = new Set(["Backspace"]);

function bindingFromEvent(e: KeyboardEvent): BindingResult {
  if (MODIFIER_KEYS.has(e.key)) return { ok: false, reason: "modifier-only" };
  if (RESERVED_KEYS.has(e.key)) return { ok: false, reason: "reserved-key" };
  // `e.key.length === 1` is the cheapest reliable check for "printable
  // single character" — covers every typing character regardless of
  // keyboard layout. Multi-char names like "F1" / "ArrowUp" / "Tab"
  // have length > 1 and stay allowed without modifier.
  const isPrintableSingleChar = e.key.length === 1;
  const isTypingHijack = TYPING_HIJACK_KEYS.has(e.key);
  const hasNonShiftModifier = e.ctrlKey || e.metaKey || e.altKey;
  if ((isPrintableSingleChar || isTypingHijack) && !hasNonShiftModifier) {
    return { ok: false, reason: "single-char-no-modifier" };
  }
  return {
    ok: true,
    binding: {
      ctrl: e.ctrlKey || e.metaKey,
      shift: e.shiftKey,
      alt: e.altKey,
      key: e.key,
    },
  };
}

function ChipForBinding({
  binding,
  onRemove,
  ariaLabelBase,
  conflict = false,
}: {
  binding: KeyBinding;
  onRemove: () => void;
  ariaLabelBase: string;
  /** Render the chip in the coral "conflict" colorway — used when the
   *  same keystroke is bound to two or more commands. Matches real
   *  Obsidian's hotkey-conflict styling. */
  conflict?: boolean;
}) {
  return (
    <span
      className={
        conflict
          ? "inline-flex items-center gap-1.5 h-7 pl-2.5 pr-1 rounded bg-[#e16a5e] border border-[#e16a5e] text-white text-[12.5px] font-mono font-semibold"
          : "inline-flex items-center gap-1.5 h-7 pl-2.5 pr-1 rounded bg-obs-base30 border border-white/[0.06] text-obs-textNormal text-[12.5px] font-mono"
      }
      title={
        conflict
          ? "This keystroke is bound to another command — only one will fire."
          : undefined
      }
    >
      <span>{displayBinding(binding)}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${displayBinding(binding)} from ${ariaLabelBase}`}
        title="Remove this binding"
        className={
          conflict
            ? "w-5 h-5 flex items-center justify-center rounded text-white/85 hover:text-white hover:bg-white/[0.18] cursor-pointer"
            : "w-5 h-5 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.08] cursor-pointer"
        }
      >
        <X className="w-3 h-3" strokeWidth={2} />
      </button>
    </span>
  );
}

function BlankChip() {
  return (
    <span className="inline-flex items-center justify-center h-7 px-3 rounded bg-obs-base30 text-obs-textMuted text-[12.5px]">
      Blank
    </span>
  );
}

/** Pill shown in place of the "Blank" chip for commands whose `obs:command`
 *  payload has no consumer yet. Communicates the disabled state to the user
 *  so they don't spend a shortcut on a no-op. */
function NotImplementedChip() {
  return (
    <span
      className="inline-flex items-center justify-center h-7 px-3 rounded bg-white/[0.04] border border-white/[0.06] text-obs-textFaint text-[11.5px] uppercase tracking-wider font-medium select-none"
      title="This command isn't wired up yet — binding it would do nothing"
    >
      Coming soon
    </span>
  );
}

function CapturingChip() {
  return (
    <span className="inline-flex items-center h-7 px-2.5 rounded bg-obs-accent border border-obs-accent text-white text-[12.5px] font-mono">
      Press hotkey…
    </span>
  );
}

function HotkeyRow({
  hotkey,
  liveBindings,
  capturing,
  conflictKeys,
  onAdd,
  onRemove,
  onRestoreDefault,
  onCancelCapture,
}: {
  hotkey: HotkeyDef;
  liveBindings: readonly KeyBinding[];
  capturing: boolean;
  /** Set of `${commandId}|${bindingSignature(b)}` keys identifying which
   *  specific chips should render as conflict — only the non-owning
   *  command(s) for each duplicated signature are listed. */
  conflictKeys: ReadonlySet<string>;
  onAdd: () => void;
  onRemove: (index: number) => void;
  /** Reset this row's bindings to the catalog default. Only invoked
   *  when the row has been user-modified AND has a catalog default. */
  onRestoreDefault: () => void;
  onCancelCapture: () => void;
}) {
  const disabled = hotkey.notImplemented === true;
  // Block further adds once the per-command cap is reached. The
  // useHotkeyBindings hook ALSO refuses the add (so a stale capture
  // session can't sneak past), but greying the + button here gives the
  // user a visual cue instead of a silent ignore.
  const atCap = liveBindings.length >= MAX_BINDINGS_PER_COMMAND;
  const addButtonDisabled = disabled || atCap;
  // Show the "Restore default" button only when (1) this command has a
  // catalog default to restore to AND (2) the current bindings differ
  // from that default (otherwise restoring is a visual no-op so the
  // button would be confusing). Hidden during capture so the row
  // doesn't shift mid-press.
  const hasCatalogDefault = DEFAULT_KEY_BY_ID.has(hotkey.id);
  const canRestore =
    hasCatalogDefault && !capturing && isUserAssigned(hotkey.id, liveBindings);
  // 3-column row: command name on the left, chip cluster in the middle
  // (wraps internally when there are too many bindings to fit on one line),
  // add / cancel button on the right. items-start so wrapped chip rows
  // don't off-center the name + button. The name uses `leading-7` (matching
  // chip height) so for the common single-row case, name + chips + button
  // visually center-align without needing items-center.
  return (
    <div className="flex items-start gap-3 py-3.5 border-b border-white/[0.04] last:border-b-0">
      <div
        className={`flex-shrink-0 max-w-[35%] text-[13.5px] leading-7 break-words ${
          disabled ? "text-obs-textFaint" : "text-obs-textNormal"
        }`}
      >
        {hotkey.name}
      </div>
      {/* Chip cluster — wraps when the row would otherwise overflow.
          The first child is an `flex-1` SPACER which absorbs the free
          space on the FIRST row (pushing chips up against the right
          edge next to the restore / `+` buttons). Because flex-wrap
          breaks new lines after a wrap point, the spacer stays on
          row 1; subsequent overflow rows have no spacer and naturally
          left-align — which is the asked-for behavior:

            Row 1:  ……………………  [chip]  [chip]  [chip] (right-packed)
            Row 2:  [chip] [chip] … (left-packed)

          We use a spacer rather than `justify-end` because that CSS
          rule applies to every line, including overflow rows — which
          would keep wrapped chips packed against the right edge
          instead of starting at the left. */}
      <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5">
        <div className="flex-1 min-w-0" aria-hidden="true" />
        {capturing ? <CapturingChip /> : null}
        {/* Empty-state chip: when there are no bindings and we're not currently
            capturing, show either the disabled "Coming soon" pill (for commands
            with no consumer) or the regular "Blank" affordance. */}
        {liveBindings.length === 0 && !capturing
          ? disabled
            ? <NotImplementedChip />
            : <BlankChip />
          : null}
        {/* Existing bindings still render even when disabled so the user can
            clean up any stale shortcuts they bound before the flag landed —
            the X button stays interactive. */}
        {liveBindings.map((b, idx) => (
          <ChipForBinding
            key={`${hotkey.id}-${idx}`}
            binding={b}
            ariaLabelBase={hotkey.name}
            onRemove={() => onRemove(idx)}
            conflict={conflictKeys.has(`${hotkey.id}|${bindingSignature(b)}`)}
          />
        ))}
      </div>
      {/* Restore-default — only shown when the row has been user-modified
          AND the command has a catalog default to roll back to. Placed
          between the chip cluster and the +/cancel button so it sits
          near the chips it'll replace. Lucide `RotateCcw` is the
          conventional "undo / restore" glyph in editor UIs. */}
      {canRestore ? (
        <button
          type="button"
          onClick={onRestoreDefault}
          aria-label={`Restore default binding for ${hotkey.name}`}
          title="Restore default"
          className="flex-shrink-0 w-7 h-7 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.08] cursor-pointer"
        >
          <RotateCcw className="w-[15px] h-[15px]" strokeWidth={1.75} />
        </button>
      ) : null}
      {capturing ? (
        <button
          type="button"
          onClick={onCancelCapture}
          aria-label={`Cancel rebinding ${hotkey.name}`}
          title="Cancel (Esc)"
          className="flex-shrink-0 w-7 h-7 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.08] cursor-pointer"
        >
          <X className="w-[15px] h-[15px]" strokeWidth={1.75} />
        </button>
      ) : (
        <button
          type="button"
          onClick={onAdd}
          disabled={addButtonDisabled}
          aria-disabled={addButtonDisabled || undefined}
          aria-label={`Add binding for ${hotkey.name}`}
          title={
            disabled
              ? "This command isn't wired up yet — binding it would do nothing"
              : atCap
              ? `Maximum ${MAX_BINDINGS_PER_COMMAND} bindings per command — remove one to add another`
              : "Customize this command"
          }
          className={`flex-shrink-0 w-7 h-7 flex items-center justify-center rounded text-obs-textFaint ${
            addButtonDisabled
              ? DISABLED_STYLE
              : "hover:text-obs-textNormal hover:bg-white/[0.08] cursor-pointer"
          }`}
        >
          <Plus className="w-[15px] h-[15px]" strokeWidth={1.75} />
        </button>
      )}
    </div>
  );
}

export function HotkeysPage() {
  const [query, setQuery] = useState("");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement | null>(null);
  const {
    bindings,
    capturing,
    startCapturing,
    cancelCapturing,
    addBinding,
    removeBinding,
    restoreDefault,
  } = useHotkeyBindings();

  // Close the filter popover on outside click. Anchored to the wrapper so the
  // dropdown click itself doesn't dismiss the menu before the option fires.
  useEffect(() => {
    if (!filterOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!filterRef.current) return;
      if (!filterRef.current.contains(e.target as Node)) setFilterOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [filterOpen]);

  // Capture-mode keyboard listener. Attaches only when capturing is active,
  // and uses the capture phase + stopImmediatePropagation so the keystroke is
  // swallowed entirely. Without that, Escape would also reach the modal's
  // close-on-Esc handler and slam the whole Settings modal shut.
  useEffect(() => {
    if (!capturing) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        cancelCapturing();
        return;
      }
      const result = bindingFromEvent(e);
      if (!result.ok) {
        if (result.reason === "modifier-only") {
          // Keep listening — user is mid-chord (e.g. holding Ctrl
          // before pressing the real key).
          return;
        }
        // single-char-no-modifier OR reserved-key — silently swallow.
        // Capture mode stays open so the user can immediately retry
        // with a valid combo without re-clicking the `+`. No toast —
        // per UX feedback the silent ignore is cleaner than a notice
        // (the rejection is obvious because nothing happens).
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      addBinding(capturing, result.binding);
      cancelCapturing();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [capturing, addBinding, cancelCapturing]);

  // Cross-command conflict detection. For each keystroke signature, the
  // FIRST command (in bindings iteration order) that registered it is
  // treated as the canonical owner and stays clean. Any LATER command
  // claiming the same signature gets the coral conflict chip — so the
  // user only sees one side of every conflict highlighted, instead of
  // both rows competing for attention.
  //
  // Returns a Set of `${commandId}|${signature}` keys identifying the
  // exact chips that should render in the conflict colorway.
  const conflictKeys = useMemo(() => {
    const ownerBySig = new Map<string, string>();
    const out = new Set<string>();
    for (const [id, list] of bindings) {
      for (const b of list) {
        const sig = bindingSignature(b);
        const owner = ownerBySig.get(sig);
        if (owner === undefined) {
          ownerBySig.set(sig, id);
        } else if (owner !== id) {
          // Different command holds the same signature → mark THIS chip
          // (not the owner's) as conflict. A single command binding the
          // same signature twice doesn't count — that's not a cross-
          // command conflict, just a redundant duplicate within one row.
          out.add(`${id}|${sig}`);
        }
      }
    }
    return out;
  }, [bindings]);

  // Count of distinct COMMANDS that have ≥ 1 conflict-marked chip — i.e.
  // non-owner commands holding a duplicated signature. Matches real
  // Obsidian's "N commands with conflicts" wording, with one side per
  // conflict (the owner stays uncounted, per the rule above).
  const commandsWithConflicts = useMemo(() => {
    const ids = new Set<string>();
    for (const [id, list] of bindings) {
      for (const b of list) {
        if (conflictKeys.has(`${id}|${bindingSignature(b)}`)) {
          ids.add(id);
          break;
        }
      }
    }
    return ids.size;
  }, [bindings, conflictKeys]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ALL_HOTKEYS.filter((h) => {
      // Text search runs first because it's the cheap O(1) check; the
      // bucket check needs a Map lookup per row.
      if (q && !h.name.toLowerCase().includes(q)) return false;
      if (filterMode === "all") return true;
      const live = bindings.get(h.id) ?? [];
      switch (filterMode) {
        case "assigned":
          return live.length > 0;
        case "unassigned":
          return live.length === 0;
        case "mine":
          return isUserAssigned(h.id, live);
        case "conflicts":
          return live.some((b) =>
            conflictKeys.has(`${h.id}|${bindingSignature(b)}`),
          );
      }
    });
  }, [query, filterMode, bindings, conflictKeys]);

  return (
    <div className="flex flex-col h-full">
      <div className="px-8 pt-12 pb-3 flex items-end gap-4">
        <div className="flex-1 min-w-0">
          <h3 className="text-[15px] font-semibold text-obs-textNormal">Search hotkeys</h3>
          <div className="text-[12.5px] text-obs-textMuted mt-1">
            Showing {filtered.length} hotkey{filtered.length === 1 ? "" : "s"}.
            {commandsWithConflicts > 0 ? (
              <>
                {" "}
                {/* Clickable "X commands with conflicts" — flips the filter
                    dropdown to the conflicts bucket so the user can jump
                    straight to the offending rows. Matches real Obsidian. */}
                <button
                  type="button"
                  onClick={() => setFilterMode("conflicts")}
                  className="text-[#e16a5e] font-medium underline-offset-2 hover:underline cursor-pointer"
                >
                  {commandsWithConflicts} command
                  {commandsWithConflicts === 1 ? "" : "s"} with conflict
                  {commandsWithConflicts === 1 ? "" : "s"}.
                </button>
              </>
            ) : null}
          </div>
        </div>
        {/* Interactive Filter dropdown — buckets rows by binding state.
            Accent fill when a non-"All" filter is active so the user has a
            visual cue that the count above doesn't reflect every hotkey. */}
        <div className="relative" ref={filterRef}>
          <button
            type="button"
            aria-label="Filter hotkeys"
            aria-haspopup="menu"
            aria-expanded={filterOpen}
            title="Filter by assignment status"
            onClick={() => setFilterOpen((v) => !v)}
            className={`w-9 h-9 flex items-center justify-center rounded-md cursor-pointer ${
              filterMode !== "all"
                ? "text-obs-accent bg-white/[0.04]"
                : "text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.04]"
            }`}
          >
            <Filter className="w-4 h-4" strokeWidth={1.75} />
          </button>
          {filterOpen ? (
            <ul
              role="menu"
              className="absolute z-20 right-0 mt-1 min-w-[180px] rounded-md bg-obs-base20 border border-white/[0.06] shadow-lg py-1"
            >
              {FILTER_OPTIONS.map((opt) => {
                const active = filterMode === opt.mode;
                return (
                  <li key={opt.mode}>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        setFilterMode(opt.mode);
                        setFilterOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-3 h-[30px] text-[13px] text-obs-textNormal hover:bg-white/[0.06] cursor-pointer"
                    >
                      <span className="w-4 h-4 flex items-center justify-center shrink-0">
                        {active ? (
                          <Check className="w-3.5 h-3.5" strokeWidth={2} />
                        ) : null}
                      </span>
                      <span className="flex-1 text-left">{opt.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
        <div className="relative">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-obs-textFaint"
            strokeWidth={1.75}
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter..."
            aria-label="Filter hotkeys"
            className="w-[260px] h-9 pl-10 pr-10 rounded-md bg-obs-base05 text-obs-textNormal text-[13.5px] border-[1.5px] border-obs-base50 outline-none focus:border-obs-textMuted"
          />
          <Keyboard
            className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-obs-textFaint pointer-events-none"
            strokeWidth={1.75}
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-8 pb-10">
        {filtered.length === 0 ? (
          <div className="py-10 text-center text-obs-textFaint text-[13px]">
            No hotkeys match &ldquo;{query}&rdquo;.
          </div>
        ) : (
          <div className="rounded-lg bg-white/[0.02] px-5">
            {filtered.map((hotkey) => (
              <HotkeyRow
                key={hotkey.id}
                hotkey={hotkey}
                liveBindings={bindings.get(hotkey.id) ?? []}
                capturing={capturing === hotkey.id}
                conflictKeys={conflictKeys}
                onAdd={() => startCapturing(hotkey.id)}
                onRemove={(idx) => removeBinding(hotkey.id, idx)}
                onRestoreDefault={() => restoreDefault(hotkey.id)}
                onCancelCapture={cancelCapturing}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
