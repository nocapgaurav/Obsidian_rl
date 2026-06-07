"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

type Props = {
  initial: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
};

// Inline edge-label editor. Renders as an auto-sizing textarea that sits
// directly on the link's midpoint and grows with the typed text, matching
// the reference's "label appears on the line, not in a popup" feel.
//
// Key behavior:
//   • Enter inserts a newline (multi-line labels are supported).
//   • Enter with an EMPTY value commits empty, which causes the parent
//     to drop the label entirely — gives the user a way to remove a
//     label by clearing it and confirming with Enter.
//   • Escape cancels (keeps the previous label, if any).
//   • Blur OR unmount commits whatever's currently typed. We need the
//     unmount-commit path because click-outside on the canvas runs
//     `setSelectedEdge(null)` which unmounts this component, and React
//     doesn't reliably fire the textarea's blur in that order — so a
//     pure blur-handler-only commit would silently lose the user's
//     edits whenever they finished a multi-line label by clicking off.
export function EdgeLabelInput({ initial, onCommit, onCancel }: Props) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLTextAreaElement | null>(null);

  // Latest typed value, mirrored into a ref so the unmount-cleanup
  // effect below (which has empty deps and captures only what it sees
  // on mount) can read the user's final draft.
  const valueRef = useRef(value);
  valueRef.current = value;

  // Flips to true once we've already fired onCommit / onCancel, so the
  // unmount cleanup doesn't double-commit (which would race with the
  // blur path and also re-fire the parent's "remove if empty" logic).
  const settledRef = useRef(false);

  const commit = (next: string) => {
    if (settledRef.current) return;
    settledRef.current = true;
    onCommit(next);
  };

  const cancel = () => {
    if (settledRef.current) return;
    settledRef.current = true;
    onCancel();
  };

  // Auto-grow height to fit the content on every change so newlines
  // expand the box vertically. Width adapts via `ch` units against the
  // longest line so multi-line labels stay tight around the text.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  // Final-chance commit on unmount. Covers the click-outside case where
  // the parent yanks `selectedEdge` to null and unmounts us before the
  // textarea's onBlur ever gets a chance to fire.
  //
  // Gated on "the value actually changed from the initial mount value":
  //   • Skips fire-and-forget unmounts where the user hasn't typed
  //     anything (e.g. they double-clicked and immediately changed
  //     their mind by clicking off without touching the text).
  //   • Critically, also skips React StrictMode's dev-only
  //     mount→unmount→remount cycle, which would otherwise fire
  //     onCommit on the simulated unmount and run the parent's
  //     setEditingEdgeId(null) — yanking the editor closed the
  //     instant the user double-clicks to open it.
  useEffect(() => {
    return () => {
      if (settledRef.current) return;
      const final = valueRef.current.trim();
      if (final === initial.trim()) return;
      settledRef.current = true;
      onCommit(final);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const longestLine = value.split("\n").reduce((acc, line) => {
    return line.length > acc ? line.length : acc;
  }, 0);
  const widthCh = Math.max(4, longestLine + 1);

  return (
    <textarea
      ref={ref}
      autoFocus
      rows={1}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => commit(value.trim())}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          // Empty-and-Enter is the explicit "remove this label" gesture.
          // Commit empty so the parent drops the label entirely instead
          // of preserving the previous value.
          if (value.trim() === "") {
            e.preventDefault();
            commit("");
            return;
          }
          // Non-empty: let Enter insert a newline naturally — the user
          // can finish editing by clicking outside (blur commits) or
          // pressing Escape (cancel).
        } else if (e.key === "Escape") {
          e.preventDefault();
          cancel();
        }
      }}
      style={{ width: `${widthCh}ch` }}
      // Solid canvas-matching background so the link behind it is masked
      // while editing. Border is visible only during edit mode (the
      // persisted label chip drops it). Slightly thicker accent border so
      // it reads clearly as "you are typing here". `resize-none` because
      // height is driven by the auto-grow effect above.
      className="bg-obs-bg rounded px-2 py-0.5 text-[12px] text-obs-textNormal text-center outline-none border-2 border-white/30 focus:border-white/50 resize-none overflow-hidden leading-tight"
      placeholder=" "
    />
  );
}
