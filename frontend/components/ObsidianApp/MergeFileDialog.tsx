"use client";

import { useEffect, useState } from "react";

import { Modal } from "./Modal";
import { SecondaryButton } from "../SettingsModal/Controls";

type Props = {
  open: boolean;
  /** File name being merged FROM (gets deleted after the merge lands). */
  sourceLabel: string;
  /** Destination file name (receives the source's content). */
  destLabel: string;
  onClose: () => void;
  /** Called with whether the user ticked "do not ask again" — caller persists. */
  onConfirm: (dontAskAgain: boolean) => void | Promise<void>;
};

// Second-stage confirmation that pops after the user picks a destination in
// MergeFileModal. Matches Obsidian's "Merge file" dialog — title, body line
// naming both files plus the deletion warning, "do not ask again" checkbox,
// and Merge (solid red) + Cancel buttons.
export function MergeFileDialog({
  open,
  sourceLabel,
  destLabel,
  onClose,
  onConfirm,
}: Props) {
  const [dontAskAgain, setDontAskAgain] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setDontAskAgain(false);
      setSubmitting(false);
    }
  }, [open]);

  const handleMerge = async () => {
    setSubmitting(true);
    try {
      await onConfirm(dontAskAgain);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Merge file"
      onClose={onClose}
      width={520}
      footer={
        <div className="flex items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-[13px] text-obs-textMuted cursor-pointer select-none">
            <input
              type="checkbox"
              checked={dontAskAgain}
              onChange={(e) => setDontAskAgain(e.target.checked)}
              className="w-3.5 h-3.5 accent-obs-accent cursor-pointer"
            />
            do not ask again
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleMerge()}
              disabled={submitting}
              className={`h-[30px] px-3.5 rounded-md bg-obs-red text-white text-[13px] font-medium transition-[filter] ${
                submitting
                  ? "opacity-70 cursor-not-allowed"
                  : "hover:brightness-110 cursor-pointer"
              }`}
            >
              {submitting ? "Merging…" : "Merge"}
            </button>
            <SecondaryButton onClick={onClose} disabled={submitting}>
              Cancel
            </SecondaryButton>
          </div>
        </div>
      }
    >
      <div className="px-1 pt-1 pb-2 flex flex-col gap-2 text-[13.5px] text-obs-textNormal">
        <p>
          Are you sure you want to merge &ldquo;{sourceLabel}&rdquo; into
          &ldquo;{destLabel}&rdquo;? &ldquo;{sourceLabel}&rdquo; will be
          deleted.
        </p>
      </div>
    </Modal>
  );
}
