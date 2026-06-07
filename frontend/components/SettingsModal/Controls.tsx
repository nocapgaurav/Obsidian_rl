"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import { RotateCcw, X } from "lucide-react";

/* ---------- Layout primitives ---------- */

export function SectionHeader({ children }: { children: ReactNode }) {
  return (
    <h3 className="text-[15px] font-semibold text-obs-textNormal mt-7 mb-1">{children}</h3>
  );
}

export function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-6 py-4 border-b border-white/[0.04] last:border-b-0">
      <div className="flex-1 min-w-0">
        <div className="text-[14px] text-obs-textNormal">{title}</div>
        {description ? (
          <div className="text-[12.5px] text-obs-textMuted mt-1 leading-snug">{description}</div>
        ) : null}
      </div>
      <div className="flex-shrink-0 flex items-center gap-2">{children}</div>
    </div>
  );
}

/* ---------- Card wrapper for grouped rows ----------
 *
 * Obsidian's Settings panels visually group related rows inside a rounded,
 * subtly-tinted card. Section headers (`SectionHeader`) stay outside, plain.
 * Combine `last:border-b-0` on `SettingRow` so the divider drops between rows
 * but not below the final row inside a card.
 */
export function SettingsCard({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg bg-white/[0.02] px-5 mt-2">
      {children}
    </div>
  );
}

/* ---------- Toggle ---------- */

export function ToggleSwitch({
  checked,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : () => onChange(!checked)}
      className={[
        "relative inline-flex h-[22px] w-[38px] flex-shrink-0 rounded-full transition-colors",
        checked ? "bg-obs-accent" : "bg-obs-base35",
        disabled ? "cursor-not-allowed" : "cursor-pointer",
      ].join(" ")}
    >
      <span
        className={[
          "inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm transform transition-transform",
          checked ? "translate-x-[18px]" : "translate-x-[2px]",
          "mt-[2px]",
        ].join(" ")}
      />
    </button>
  );
}

/* ---------- Buttons ---------- */

export function PrimaryButton({
  children,
  onClick,
  disabled = false,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      aria-disabled={disabled || undefined}
      className={[
        "h-[30px] px-3.5 rounded-md bg-obs-accent text-white text-[13px] font-medium transition-[filter]",
        disabled ? "cursor-not-allowed" : "hover:brightness-110 cursor-pointer",
      ].join(" ")}
    >
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  onClick,
  disabled = false,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      aria-disabled={disabled || undefined}
      className={[
        "h-[30px] px-3.5 rounded-md bg-obs-base30 text-obs-textNormal text-[13px] font-medium transition-colors",
        disabled ? "cursor-not-allowed" : "hover:bg-obs-base35 cursor-pointer",
      ].join(" ")}
    >
      {children}
    </button>
  );
}

export function DangerButton({
  children,
  onClick,
  disabled = false,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      aria-disabled={disabled || undefined}
      className={[
        "h-[30px] px-3.5 rounded-md bg-obs-red/15 text-obs-red border border-obs-red/40 text-[13px] font-medium transition-colors",
        disabled ? "cursor-not-allowed" : "hover:bg-obs-red/25 cursor-pointer",
      ].join(" ")}
    >
      {children}
    </button>
  );
}

/* ---------- Text input ---------- */

export function TextInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  disabled = false,
  monospace = false,
  widthClass = "w-[160px]",
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  ariaLabel: string;
  disabled?: boolean;
  monospace?: boolean;
  widthClass?: string;
}) {
  return (
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      disabled={disabled}
      aria-label={ariaLabel}
      readOnly={disabled}
      className={[
        "h-[30px] px-2.5 rounded-md bg-obs-base30 text-obs-textNormal text-[13px] border border-white/[0.06] outline-none",
        widthClass,
        monospace ? "font-mono" : "",
        disabled ? "cursor-not-allowed" : "focus:border-obs-accent/50",
      ].join(" ")}
    />
  );
}

/* ---------- Dropdown ---------- */

export function Dropdown<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  value: T;
  options: readonly T[];
  onChange: (next: T) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      disabled={disabled}
      aria-label={ariaLabel}
      className={[
        "h-[30px] px-2.5 pr-8 rounded-md bg-obs-base30 text-obs-textNormal text-[13px] border border-white/[0.06] outline-none",
        disabled ? "cursor-not-allowed" : "cursor-pointer hover:bg-obs-base35",
      ].join(" ")}
    >
      {options.map((opt) => (
        <option key={opt} value={opt} className="bg-obs-base20">
          {opt}
        </option>
      ))}
    </select>
  );
}

/* ---------- Slider with reset button ---------- */

export function SliderWithReset({
  value,
  min,
  max,
  step = 1,
  defaultValue,
  onChange,
  onCommit,
  ariaLabel,
  disabled = false,
  valueLabel,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue: number;
  onChange: (next: number) => void;
  /** Optional commit handler. Fires on `mouseup` / `keyup` / `touchend`
   *  (i.e. when the user *finishes* a drag), NOT on every step. Use this
   *  for sliders whose effect is expensive to apply continuously — e.g.
   *  the app-wide zoom slider, where 60 layout reflows/sec during a drag
   *  produces visible flicker. `onChange` should update only local state;
   *  `onCommit` should fire the persisted write + any side effects. */
  onCommit?: (next: number) => void;
  ariaLabel: string;
  disabled?: boolean;
  /** Optional text rendered to the right of the slider, e.g. "150%". When
   *  provided, gives the user a constant numeric readout for the current
   *  value instead of having to estimate from the thumb position. */
  valueLabel?: string;
}) {
  const showReset = value !== defaultValue;
  const commitFromEvent = (
    e: React.MouseEvent<HTMLInputElement> | React.KeyboardEvent<HTMLInputElement> | React.TouchEvent<HTMLInputElement>,
  ) => {
    if (!onCommit) return;
    onCommit(Number((e.target as HTMLInputElement).value));
  };

  // Value bubble — mirrors Obsidian, which floats the current numeric value
  // above the thumb while you hover / drag / focus the slider so you can see
  // exactly where you are and where to stop. `value` tracks live during a drag
  // (the consumer updates it on every onChange), so the bubble follows the thumb.
  const [hovering, setHovering] = useState(false);
  const [dragging, setDragging] = useState(false);
  // A drag can end with the pointer outside the track, so clear on a global
  // pointerup rather than the input's own mouseup.
  useEffect(() => {
    if (!dragging) return;
    const stop = () => setDragging(false);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, [dragging]);

  const THUMB_PX = 14; // matches the 14px (w-3.5/h-3.5) webkit thumb
  const span = max - min;
  const ratio = span > 0 ? Math.min(1, Math.max(0, (value - min) / span)) : 0;
  // Center the bubble over the native thumb, correcting for the thumb's
  // half-width inset at each end of the track (otherwise it drifts off at the
  // extremes where the native thumb is held inside the track edges).
  const bubbleLeft = `calc(${ratio * 100}% + ${(0.5 - ratio) * THUMB_PX}px)`;
  const bubbleText = valueLabel ?? String(value);
  const bubbleVisible = !disabled && (hovering || dragging);

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={
          disabled || !showReset
            ? undefined
            : () => {
                // Reset is a discrete action, not a drag — fire both
                // change AND commit so the persisted write happens
                // without waiting for a mouseup that will never come.
                onChange(defaultValue);
                onCommit?.(defaultValue);
              }
        }
        aria-label={`Reset ${ariaLabel}`}
        title={showReset ? "Reset to default" : undefined}
        className={[
          "w-7 h-7 flex items-center justify-center rounded text-obs-textFaint transition-colors",
          disabled || !showReset
            ? "opacity-50 cursor-not-allowed"
            : "hover:text-obs-textNormal hover:bg-white/[0.067] cursor-pointer",
        ].join(" ")}
      >
        <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
      </button>
      <div className="relative w-[120px]">
        {bubbleVisible ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-full mb-2 -translate-x-1/2 z-10 px-1.5 py-0.5 rounded-md bg-obs-bgAlt border border-black/40 shadow-lg text-obs-textNormal text-[11px] leading-none tabular-nums whitespace-nowrap"
            style={{ left: bubbleLeft }}
          >
            {bubbleText}
          </div>
        ) : null}
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value))}
          onMouseUp={commitFromEvent}
          onKeyUp={commitFromEvent}
          onTouchEnd={commitFromEvent}
          onPointerDown={() => !disabled && setDragging(true)}
          onMouseEnter={() => setHovering(true)}
          onMouseLeave={() => setHovering(false)}
          onFocus={() => setHovering(true)}
          onBlur={() => setHovering(false)}
          aria-label={ariaLabel}
          className={[
            "w-full h-1 bg-obs-base35 rounded-full appearance-none",
            "[&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5",
            "[&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-obs-textMuted",
            disabled ? "cursor-not-allowed" : "cursor-pointer",
          ].join(" ")}
        />
      </div>
      {valueLabel ? (
        <span className="text-obs-textFaint text-[12.5px] tabular-nums min-w-[42px] text-right">
          {valueLabel}
        </span>
      ) : null}
    </div>
  );
}

/* ---------- Textarea (multi-line text input) ---------- */

export function Textarea({
  value,
  onChange,
  placeholder,
  ariaLabel,
  disabled = false,
  monospace = false,
  rows = 3,
  widthClass = "w-[320px]",
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  ariaLabel: string;
  disabled?: boolean;
  monospace?: boolean;
  rows?: number;
  widthClass?: string;
}) {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      disabled={disabled}
      readOnly={disabled}
      aria-label={ariaLabel}
      rows={rows}
      className={[
        "px-2.5 py-1.5 rounded-md bg-obs-base30 text-obs-textNormal text-[13px] border border-white/[0.06] outline-none resize-y",
        widthClass,
        monospace ? "font-mono" : "",
        disabled ? "cursor-not-allowed" : "focus:border-obs-accent/50",
      ].join(" ")}
    />
  );
}

/* ---------- Plain slider (no reset button) ---------- */

export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (next: number) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
      aria-label={ariaLabel}
      className={[
        "w-[120px] h-1 bg-obs-base35 rounded-full appearance-none",
        "[&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5",
        "[&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-obs-textMuted",
        disabled ? "cursor-not-allowed" : "cursor-pointer",
      ].join(" ")}
    />
  );
}

/* ---------- Color picker (native <input type="color"> behind a styled swatch) ----------
 *
 * Why this is more involved than the other controls:
 *   The native <input type="color"> fires `input` continuously while the user
 *   drags inside the OS picker. Wiring that directly to a controlled `value`
 *   + an onChange-that-PATCHes-the-server caused two compounding stutters:
 *
 *     1. Every drag tick triggered a React render with a new `value` prop,
 *        which the browser's color picker UI fought against (controlled-input
 *        thrashing inside the picker's own state machine).
 *     2. Every drag tick fired a network PATCH; SWR queued them and re-rendered
 *        the whole settings tree per response.
 *
 *   Fix: keep a `draft` mirror locally and let it own the input's `value`.
 *   Write `--obs-accent` straight to the document each tick (no React render
 *   needed for the live preview — the rest of the app reads the CSS var).
 *   Debounce the call to `onChange` (the prop) so the server only sees the
 *   user's settled value.
 */

const COLOR_PATCH_DEBOUNCE_MS = 150;

function applyAccentToDom(color: string) {
  if (typeof document === "undefined") return;
  document.documentElement.style.setProperty("--obs-accent", color);
}

export function ColorPicker({
  value,
  defaultValue,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  value: string;
  defaultValue: string;
  onChange: (next: string) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Offset (relative to the colored swatch) where the hidden <input type=color>
  // is positioned. The browser's native picker dialog anchors to that input's
  // bounding box, so by shifting the input away from the swatch we control
  // where the picker opens — keeping it inside the viewport even when the
  // swatch sits right at the modal's right edge. Recomputed on mount + on
  // resize using the swatch's actual coordinates, so this works at 1280×960
  // (modal 1180px wide, swatch at the edge) AND at narrower viewports where
  // the modal contracts via `max-w-[95vw]`. Picker dialog is ~260×320 on
  // Chromium — those numbers drive the clamp math below.
  const labelRef = useRef<HTMLLabelElement>(null);
  const [pickerOffset, setPickerOffset] = useState<{
    left: number;
    top: number;
  }>({ left: -220, top: -28 });
  useLayoutEffect(() => {
    function recompute() {
      const el = labelRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const PICKER_W = 290;
      const PICKER_H = 320;
      const MARGIN = 16;

      // Chromium's native color picker opens horizontally CENTERED on
      // the input's bounding box (not anchored to its left edge), and
      // extends downward. To land the picker inside the SETTINGS MODAL
      // body — not straddling its right edge into empty viewport space
      // — we anchor the input near the modal's horizontal center.
      //
      // Modal is detected via `[role="dialog"]` on the SettingsModal
      // root. If we can't find one (component used outside the modal
      // someday), we fall back to viewport-center which still keeps
      // the picker fully on-screen.
      const modal = el.closest<HTMLElement>('[role="dialog"]');
      const bounds = modal
        ? modal.getBoundingClientRect()
        : new DOMRect(0, 0, window.innerWidth, window.innerHeight);

      // Horizontal: input X = where we want the picker CENTER.
      // Default to modal center; clamp if the picker would clip the
      // modal/viewport edges either way.
      let targetX = bounds.left + bounds.width / 2;
      const leftBound = Math.max(bounds.left + MARGIN, MARGIN);
      const rightBound = Math.min(
        bounds.right - MARGIN,
        window.innerWidth - MARGIN,
      );
      if (targetX + PICKER_W / 2 > rightBound) {
        targetX = rightBound - PICKER_W / 2;
      }
      if (targetX - PICKER_W / 2 < leftBound) {
        targetX = leftBound + PICKER_W / 2;
      }

      // Vertical: picker opens BELOW the input's top edge. Anchor it
      // roughly at the top of the modal body so the dialog hangs into
      // the upper half (overlapping the swatch is fine — the user
      // sees the picker, not the swatch underneath, until they
      // dismiss). Clamp so picker height fits inside the modal.
      let targetY = bounds.top + 60;
      const topBound = Math.max(bounds.top + MARGIN, MARGIN);
      const bottomBound = Math.min(
        bounds.bottom - MARGIN,
        window.innerHeight - MARGIN,
      );
      if (targetY + PICKER_H > bottomBound) {
        targetY = bottomBound - PICKER_H;
      }
      if (targetY < topBound) {
        targetY = topBound;
      }

      // Convert viewport coords → offset from the label (positioned
      // ancestor of the absolute-positioned input).
      setPickerOffset({
        left: Math.round(targetX - rect.left),
        top: Math.round(targetY - rect.top),
      });
    }
    recompute();
    window.addEventListener("resize", recompute);
    return () => window.removeEventListener("resize", recompute);
  }, []);

  // Sync from external value (initial load, reset-button click, etc.).
  // Skip while a debounced commit is pending so we don't snap back mid-drag.
  useEffect(() => {
    if (debounceRef.current !== null) return;
    setDraft(value);
  }, [value]);

  useEffect(
    () => () => {
      if (debounceRef.current !== null) clearTimeout(debounceRef.current);
    },
    [],
  );

  const handleInput = (e: ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;
    setDraft(next);
    applyAccentToDom(next); // instant visual; no React tree update needed
    if (debounceRef.current !== null) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      onChange(next);
    }, COLOR_PATCH_DEBOUNCE_MS);
  };

  const handleReset = () => {
    if (debounceRef.current !== null) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setDraft(defaultValue);
    applyAccentToDom(defaultValue);
    onChange(defaultValue);
  };

  const showReset = draft.toLowerCase() !== defaultValue.toLowerCase();

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={disabled || !showReset ? undefined : handleReset}
        aria-label={`Reset ${ariaLabel}`}
        title={showReset ? "Reset to default" : undefined}
        className={[
          "w-7 h-7 flex items-center justify-center rounded text-obs-textFaint transition-colors",
          disabled || !showReset
            ? "opacity-50 cursor-not-allowed"
            : "hover:text-obs-textNormal hover:bg-obs-hover cursor-pointer",
        ].join(" ")}
      >
        <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
      </button>
      <label
        ref={labelRef}
        className={[
          "relative inline-block w-7 h-7 rounded-full border-2 border-white/20 shadow-inner",
          disabled ? "cursor-not-allowed" : "cursor-pointer",
        ].join(" ")}
        style={{ backgroundColor: draft }}
        aria-label={ariaLabel}
      >
        {/* The native color picker dialog anchors to THIS input's
            bounding box, so we keep the visible swatch in place and
            position the underlying input at coordinates computed in
            `useLayoutEffect` — the offset is clamped to the viewport
            so the picker (~260×320) always lands fully on-screen at
            any viewport size from 1280×960 down to narrow modals.
            The `<label>` wrapper still routes clicks on the swatch
            to this input (HTML label-input association is
            position-independent), so user experience is unchanged
            except that the dialog now stays inside the viewport.

            `pointer-events-none` so the 1×1 offset input never steals
            hover/click in its new position; clicks come in via the
            label, which dispatches synthetically to the input. */}
        <input
          type="color"
          value={draft}
          onChange={handleInput}
          disabled={disabled}
          className="absolute opacity-0 pointer-events-none"
          style={{
            left: pickerOffset.left,
            top: pickerOffset.top,
            width: 1,
            height: 1,
          }}
          aria-hidden="true"
          tabIndex={-1}
        />
      </label>
    </div>
  );
}

/* ---------- Chip picker (used for spellcheck languages) ---------- */

export function ChipPicker({
  values,
  options,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  values: string[];
  options: readonly string[];
  onChange: (next: string[]) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  const remaining = options.filter((o) => !values.includes(o));
  const removeChip = (chip: string) => onChange(values.filter((v) => v !== chip));
  const addChip = (chip: string) => {
    if (!chip) return;
    if (values.includes(chip)) return;
    onChange([...values, chip]);
  };

  return (
    <div className="flex items-center gap-1.5 flex-wrap max-w-[420px] justify-end">
      {values.map((chip) => (
        <span
          key={chip}
          className="inline-flex items-center gap-1 h-[28px] pl-2.5 pr-1 rounded bg-obs-base30 border border-white/[0.06] text-[12.5px] font-mono text-obs-textNormal"
        >
          {chip}
          <button
            type="button"
            onClick={disabled ? undefined : () => removeChip(chip)}
            aria-label={`Remove ${chip}`}
            className={[
              "w-5 h-5 flex items-center justify-center rounded text-obs-textFaint",
              disabled
                ? "cursor-not-allowed"
                : "hover:text-obs-textNormal hover:bg-white/[0.08] cursor-pointer",
            ].join(" ")}
          >
            <X className="w-3 h-3" strokeWidth={2} />
          </button>
        </span>
      ))}
      <select
        value=""
        onChange={(e) => {
          addChip(e.target.value);
          e.currentTarget.value = "";
        }}
        disabled={disabled || remaining.length === 0}
        aria-label={`Add ${ariaLabel}`}
        className={[
          "h-[28px] w-[42px] rounded bg-obs-base30 text-obs-textNormal text-[12.5px] border border-white/[0.06] outline-none pl-2 pr-1 appearance-none text-center",
          disabled || remaining.length === 0
            ? "cursor-not-allowed opacity-60"
            : "cursor-pointer hover:bg-obs-base35",
        ].join(" ")}
      >
        <option value="" disabled>
          +
        </option>
        {remaining.map((opt) => (
          <option key={opt} value={opt} className="bg-obs-base20 text-left">
            {opt}
          </option>
        ))}
      </select>
    </div>
  );
}
