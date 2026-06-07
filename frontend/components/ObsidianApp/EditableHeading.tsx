"use client";

import { useEffect, useRef, useState } from "react";

import { TitleContextMenu } from "./menus/TitleContextMenu";

type Props = {
  /** Source-of-truth title. The DOM mirrors this when not actively editing. */
  value: string;
  className?: string;
  /** Called when the user commits a non-empty, changed title (Enter or blur). */
  onCommit: (next: string) => void;
  /**
   * Error string to surface as an inline popover beneath the heading. Set by
   * the parent after a failed commit (e.g. 409 duplicate name). Cleared via
   * `onErrorClear` — we call it on focus and on any keystroke so the popover
   * dismisses as soon as the user starts typing a correction.
   */
  error?: string | null;
  onErrorClear?: () => void;
  /**
   * Optional live-validation hook. Receives the current `textContent` on
   * every input event and returns an error string when the value is invalid
   * (or null when it's fine). The returned error shows in the same popover
   * the `error` prop uses — but unlike `error`, this is computed locally on
   * every keystroke and clears the moment the input becomes valid again.
   *
   * Used for forbidden-character feedback (`* " \ / < > : | ?`) so the user
   * sees the popover the instant they type one of those chars, matching the
   * RenameDialog / FileList live-validation behavior.
   */
  validate?: (text: string) => string | null;
  /** Block Enter-commit when this returns true. Caller can use the same
   *  `validate` function — kept as a separate prop so the component doesn't
   *  have to call validate twice (it's already running it on every input). */
};

/**
 * Inline H1 title that's editable in place — click and start typing, then
 * Enter (or focus loss) to commit, Escape to revert.
 *
 * Implementation:
 *   - The H1 uses `contentEditable`, with no React children. The DOM's
 *     `textContent` is the live edit buffer; React only re-syncs it from
 *     `value` while not editing (so an item switch / external rename pushes
 *     into the DOM, but in-flight keystrokes aren't clobbered by re-renders).
 *   - Enter / Escape are intercepted; paste is reduced to plain text so the
 *     title can't accumulate inline styles from clipboard HTML.
 */
export function EditableHeading({
  value,
  className,
  onCommit,
  error,
  onErrorClear,
  validate,
}: Props) {
  const ref = useRef<HTMLHeadingElement>(null);
  const [editing, setEditing] = useState(false);
  // Live forbidden-character / length error driven by `validate`. Updated on
  // every `onInput` (contentEditable's text-change event) so the popover
  // fires the instant the user types `/` or `\` etc., matching how the
  // RenameDialog + FileList rename inputs feel.
  const [liveError, setLiveError] = useState<string | null>(null);
  // Mirror of `value` that we can update optimistically when the user commits
  // a rename. Without this, after Enter the heading would briefly flicker back
  // to the OLD `value` (the prop hasn't updated yet — the parent's PATCH +
  // SWR refetch is still in flight) before settling on the new one.
  const [shown, setShown] = useState(value);

  // Read `editing` through a ref inside the value→shown sync so the sync
  // effect ONLY runs when `value` itself changes (parent rename / item
  // switch). If we kept `editing` in the dep array, flipping editing→false on
  // commit would trip the effect and snap `shown` back to the stale `value`
  // prop, producing the post-Enter flicker.
  const editingRef = useRef(editing);
  useEffect(() => {
    editingRef.current = editing;
  }, [editing]);

  // Adopt the latest `value` from the parent whenever IT changes. While the
  // user is editing we hold the optimistic `shown` instead so an in-flight
  // refetch doesn't yank text out from under the caret.
  useEffect(() => {
    if (!editingRef.current) setShown(value);
  }, [value]);

  // Failed commit (e.g. duplicate name): roll the optimistic `shown` back to
  // the source-of-truth `value` so the heading displays the saved title
  // instead of the invalid attempt while the error popover is up.
  useEffect(() => {
    if (error) setShown(value);
  }, [error, value]);

  // Auto-dismiss the error popover after 900ms so it doesn't linger after
  // the user moves on. The popover ALSO clears on heading focus / keystroke
  // (see handlers below) — this timer just covers the case where the user
  // just clicks somewhere else without returning.
  useEffect(() => {
    if (!error || !onErrorClear) return;
    const id = window.setTimeout(() => onErrorClear(), 900);
    return () => window.clearTimeout(id);
  }, [error, onErrorClear]);

  // Dismiss on any click outside the heading container. Without this the
  // popover survives every UI interaction except refocusing the title,
  // which makes it feel like a stuck modal.
  useEffect(() => {
    if (!error || !onErrorClear) return;
    const handleDocClick = (e: MouseEvent) => {
      const root = ref.current?.parentElement;
      if (!root) return;
      if (!root.contains(e.target as Node)) onErrorClear();
    };
    // mousedown (not click) so the dismiss fires before the new target's
    // own click handler runs — otherwise rapid clicks can race the React
    // re-render and leave the popover up for an extra tick.
    document.addEventListener("mousedown", handleDocClick);
    return () => document.removeEventListener("mousedown", handleDocClick);
  }, [error, onErrorClear]);

  // Sync DOM textContent ← `shown` when not editing. The H1 has no JSX
  // children (contentEditable owns its DOM) so this is what paints the text.
  useEffect(() => {
    if (!editing && ref.current && ref.current.textContent !== shown) {
      ref.current.textContent = shown;
    }
  }, [shown, editing]);

  const commit = () => {
    setEditing(false);
    const raw = ref.current?.textContent ?? "";
    const next = raw.trim();
    if (!next || next === value) {
      // Revert the DOM in case the user wiped/whitespaced it — the source of
      // truth (`value`) stays unchanged.
      if (ref.current) ref.current.textContent = value;
      setShown(value);
      setLiveError(null);
      return;
    }
    // Live-validation block: don't commit invalid text. Revert the DOM +
    // optimistic state to the saved value; the popover stays visible (it's
    // driven by `liveError`) and the parent's `error` machinery is unused
    // here since the rejection never reached the server.
    if (validate && validate(next)) {
      if (ref.current) ref.current.textContent = value;
      setShown(value);
      return;
    }
    // Optimistically pin the new text locally so the DOM doesn't bounce back
    // to the stale prop value while the parent's PATCH is in flight.
    setShown(next);
    setLiveError(null);
    onCommit(next);
  };

  // Server-side error (`error`) wins over local — server has the more
  // specific message (e.g. duplicate name 409). Otherwise show local.
  const displayedError = error ?? liveError;

  return (
    <div className="relative inline-block">
      <TitleContextMenu targetRef={ref}>
        <h1
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        spellCheck={false}
        role="textbox"
        aria-label="Note title"
        className={className}
        onFocus={() => {
          setEditing(true);
          if (error) onErrorClear?.();
        }}
        onKeyDown={(e) => {
          if (error) onErrorClear?.();
          if (e.key === "Enter") {
            // Enter commits — blur to fire onBlur → commit(). The commit
            // path itself blocks invalid input (see `commit()`); we don't
            // need an additional gate here.
            e.preventDefault();
            ref.current?.blur();
          } else if (e.key === "Escape") {
            // Escape reverts and exits edit mode.
            e.preventDefault();
            if (ref.current) ref.current.textContent = value;
            setEditing(false);
            setLiveError(null);
            ref.current?.blur();
          }
        }}
        onInput={() => {
          // Live validation runs on every text change. `validate` is the
          // caller's domain rule (e.g. forbidden chars / length). Skip
          // entirely when no validator is passed.
          if (!validate) return;
          const current = ref.current?.textContent ?? "";
          setLiveError(validate(current));
        }}
        onBlur={commit}
        onPaste={(e) => {
          // Strip clipboard HTML so the title stays a flat string.
          e.preventDefault();
          const text = e.clipboardData.getData("text/plain");
          if (typeof document !== "undefined") {
            document.execCommand("insertText", false, text);
          }
        }}
        onDragStart={(e) => e.preventDefault()}
      />
      </TitleContextMenu>
      {displayedError ? (
        // Floating red bubble with an upward-pointing arrow, anchored just
        // below the heading. The arrow is a CSS triangle so its tip aligns
        // pixel-perfectly with the popover's top edge — no z-index conflicts
        // with the body content beneath.
        //
        // Source can be either the parent's `error` (server-side rejection)
        // or `liveError` (local validate result). Server error wins when
        // both are set — see `displayedError` resolution above.
        <div
          role="alert"
          className="absolute left-4 top-full mt-1 z-50 select-none pointer-events-none"
        >
          <div
            className="w-0 h-0 ml-3"
            style={{
              borderLeft: "6px solid transparent",
              borderRight: "6px solid transparent",
              borderBottom: "6px solid var(--obs-red, #e54b4b)",
            }}
          />
          <div className="bg-obs-red text-white text-[13px] font-semibold px-3 py-1.5 rounded-md shadow-lg whitespace-nowrap">
            {displayedError}
          </div>
        </div>
      ) : null}
    </div>
  );
}
