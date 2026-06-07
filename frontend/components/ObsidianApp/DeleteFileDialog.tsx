"use client";

import { useEffect, useState } from "react";

import { Modal } from "./Modal";
import { SecondaryButton } from "../SettingsModal/Controls";

type Props = {
  open: boolean;
  /** File path-with-extension, e.g. "Untitled 1.md". Displayed in the prompt. */
  fileLabel: string;
  /** True when the target is a non-empty folder. Flips the modal title to
   *  "Delete folder" and adds the red "This folder is not empty / files will
   *  be deleted" warning that Obsidian shows. */
  isFolder?: boolean;
  isFolderEmpty?: boolean;
  onClose: () => void;
  /** Called with whether the user ticked "Don't ask again" — caller persists. */
  onConfirm: (dontAskAgain: boolean) => void | Promise<void>;
};

// Match the Obsidian "Delete file" confirmation modal: title, two body lines,
// a "Don't ask again" checkbox on the left, and Delete (solid red) + Cancel on
// the right. Replaces the prior window.confirm() shim so the UI matches the
// rest of the app.
export function DeleteFileDialog({
  open,
  fileLabel,
  isFolder = false,
  isFolderEmpty = true,
  onClose,
  onConfirm,
}: Props) {
  const [dontAskAgain, setDontAskAgain] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Reset checkbox + submitting state each time the dialog opens so it doesn't
  // remember a previous instance's choice.
  useEffect(() => {
    if (open) {
      setDontAskAgain(false);
      setSubmitting(false);
    }
  }, [open]);

  const handleDelete = async () => {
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
      title={isFolder ? "Delete folder" : "Delete file"}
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
            Don&apos;t ask again
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleDelete()}
              disabled={submitting}
              className={`h-[30px] px-3.5 rounded-md bg-obs-red text-white text-[13px] font-medium transition-[filter] ${
                submitting
                  ? "opacity-70 cursor-not-allowed"
                  : "hover:brightness-110 cursor-pointer"
              }`}
            >
              {submitting ? "Deleting…" : "Delete"}
            </button>
            <SecondaryButton onClick={onClose} disabled={submitting}>
              Cancel
            </SecondaryButton>
          </div>
        </div>
      }
    >
      <div className="px-1 pt-1 pb-2 flex flex-col gap-2 text-[13.5px] text-obs-textNormal min-w-0">
        {/* `break-all` so single very long file names (e.g. accidental
            keysmash titles) wrap inside the dialog instead of pushing
            the modal width — and any siblings — off-screen. The prompt
            stays one logical paragraph so screen readers still announce
            "Are you sure you want to delete X?" as a single sentence. */}
        <p className="break-all">
          Are you sure you want to delete &ldquo;{fileLabel}&rdquo;?
        </p>
        <p className="text-obs-textMuted">
          It will be moved to your system trash.
        </p>
        {isFolder && !isFolderEmpty ? (
          <>
            <p className="text-obs-red font-medium">This folder is not empty.</p>
            <p className="text-obs-red">
              If you continue, all files inside this folder will be deleted.
            </p>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
