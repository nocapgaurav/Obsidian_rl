"use client";

import { useEffect, useState } from "react";
import { Modal } from "../Modal";
import { PrimaryButton, SecondaryButton } from "../../SettingsModal/Controls";

type Props = {
  open: boolean;
  /** Pre-fill the input. The user can edit before saving. */
  initialName: string;
  onClose: () => void;
  onSubmit: (name: string) => void | Promise<void>;
};

// Dialog that prompts for a file name when converting a text card into a
// real vault file. Mirrors the project's RenameDialog: pre-selected input,
// Enter to submit, Escape via the Modal wrapper, Save / Cancel footer.
export function CanvasConvertToFileDialog({
  open,
  initialName,
  onClose,
  onSubmit,
}: Props) {
  const [draft, setDraft] = useState(initialName);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(initialName);
      setSubmitting(false);
    }
  }, [open, initialName]);

  const submit = async () => {
    if (submitting) return;
    const trimmed = draft.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      await onSubmit(trimmed);
    } catch {
      // Leave the dialog open so the parent can surface error state. Without
      // this catch a fire-and-forget `void submit()` would produce an
      // unhandled promise rejection.
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      title="File name"
      onClose={onClose}
      width={520}
      footer={
        <div className="flex justify-end gap-2">
          <PrimaryButton
            onClick={() => void submit()}
            disabled={submitting || !draft.trim()}
          >
            {submitting ? "Saving…" : "Save"}
          </PrimaryButton>
          <SecondaryButton onClick={onClose}>Cancel</SecondaryButton>
        </div>
      }
    >
      <input
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void submit();
          }
        }}
        autoFocus
        // Auto-select the seed text so a fast user can just type the new
        // name without first clearing the field.
        onFocus={(e) => e.currentTarget.select()}
        aria-label="File name"
        className="h-[34px] w-full px-3 rounded-md bg-obs-base30 text-obs-textNormal text-[13.5px] border border-white/[0.06] focus:border-obs-accent/50 outline-none"
      />
    </Modal>
  );
}
