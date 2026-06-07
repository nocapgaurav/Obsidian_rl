"use client";

import { useEffect, useRef, useState } from "react";

import { validateFileName } from "@/lib/fileNameValidation";
import { MAX_VAULT_NAME_LENGTH } from "@/lib/vaultName";

import { Modal } from "./Modal";
import { PrimaryButton, SecondaryButton } from "../SettingsModal/Controls";

type Props = {
  open: boolean;
  initialName: string;
  error: string | null;
  onClose: () => void;
  onSubmit: (newName: string) => void | Promise<void>;
};

/**
 * Minimal rename dialog for vault items. Pre-fills with the current name,
 * focuses + selects the input, and submits on Enter. The parent owns the
 * actual PATCH (so it can mutate the items cache + handle errors).
 */
export function RenameDialog({
  open,
  initialName,
  error,
  onClose,
  onSubmit,
}: Props) {
  const [draft, setDraft] = useState(initialName);
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Pending cancel for the inner rAF scheduled by the open-effect. Stored
  // in a ref so the outer rAF's cleanup can reach it after the closure runs.
  const cancelFn = useRef<(() => void) | null>(null);

  // Re-seed every time the dialog opens so it always reflects the
  // currently-targeted item, never the previous one. Also focus + select
  // the full name so the user can immediately type a replacement —
  // matches Obsidian's rename UX.
  //
  // Why the double requestAnimationFrame: <Modal> runs its own rAF on
  // open to focus the close button (for keyboard a11y). That fires AFTER
  // our child effect's rAF and would steal focus, dropping any selection
  // we set. Scheduling a second rAF puts our focus + select call after
  // Modal's, so we land last and the selection sticks.
  useEffect(() => {
    if (!open) return;
    setDraft(initialName);
    setSubmitting(false);
    const raf1 = requestAnimationFrame(() => {
      const raf2 = requestAnimationFrame(() => {
        const el = inputRef.current;
        if (!el) return;
        el.focus();
        el.select();
      });
      // Cancel the inner rAF if the outer's cleanup fires first.
      cancelFn.current = () => cancelAnimationFrame(raf2);
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelFn.current?.();
      cancelFn.current = null;
    };
  }, [open, initialName]);

  // Client-side validation runs on every keystroke so the user sees the
  // error tooltip the moment they type a forbidden character. The parent's
  // `error` prop (server-side rejections like "duplicate name") takes
  // precedence if present so the user sees the more specific message.
  const localError = validateFileName(draft);
  const effectiveError = error ?? localError;
  const canSubmit = !submitting && !localError;

  const handleSubmit = async () => {
    const trimmed = draft.trim();
    // Empty / unchanged → revert. The user backing out of an empty input
    // (Enter or Save click) closes the dialog without a PATCH; the name on
    // disk stays whatever it was. Checked BEFORE `localError` so the
    // "cannot be empty" popover doesn't block this fast-path exit.
    if (!trimmed || trimmed === initialName) {
      onClose();
      return;
    }
    // Real validation failures (forbidden chars, length) still block
    // submit — popover stays, dialog stays open.
    if (localError) return;
    setSubmitting(true);
    try {
      await onSubmit(trimmed);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Note title"
      onClose={onClose}
      width={460}
      footer={
        <div className="flex justify-end gap-2">
          <PrimaryButton
            onClick={() => void handleSubmit()}
            disabled={!canSubmit}
          >
            {submitting ? "Saving…" : "Save"}
          </PrimaryButton>
          <SecondaryButton onClick={onClose}>Cancel</SecondaryButton>
        </div>
      }
    >
      <div className="flex flex-col px-1 pt-1">
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              // Let handleSubmit decide what to do — empty / unchanged
              // closes the dialog (revert); a forbidden-char draft is
              // blocked inside handleSubmit. Keeping the gate inside the
              // submit handler means Enter and Save go through the same
              // code path.
              void handleSubmit();
            }
          }}
          aria-label="New name"
          aria-invalid={effectiveError != null}
          autoFocus
          maxLength={MAX_VAULT_NAME_LENGTH}
          className={`h-[34px] px-3 rounded-md bg-obs-base30 text-obs-textNormal text-[13.5px] border outline-none ${
            effectiveError
              ? "border-obs-red/70 focus:border-obs-red"
              : "border-white/[0.06] focus:border-obs-accent/50"
          }`}
        />
        {effectiveError ? (
          // Coral callout tucked beneath the input with an up-pointing arrow
          // (rotated square via :before) so the arrow tip kisses the input's
          // bottom edge — matches Obsidian's "duplicate name" tooltip.
          <div
            role="alert"
            className="relative self-center mt-2 px-3 py-1.5 rounded-md bg-[#ff5b5b] text-white text-[12.5px] font-semibold shadow-md before:content-[''] before:absolute before:left-1/2 before:-top-1 before:-translate-x-1/2 before:w-2.5 before:h-2.5 before:rotate-45 before:bg-[#ff5b5b]"
          >
            {effectiveError}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
