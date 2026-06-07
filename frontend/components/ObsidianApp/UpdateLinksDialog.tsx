"use client";

import { Modal } from "./Modal";

export type UpdateLinksChoice = "always" | "once" | "never";

interface Props {
  open: boolean;
  /** How many internal `[[…]]` links across the vault reference items in the
   *  payload being moved. Drives the "This will affect N links in M files."
   *  body line. */
  linkCount: number;
  fileCount: number;
  onClose: () => void;
  onChoose: (choice: UpdateLinksChoice) => void;
}

// "Update links" confirmation that fires when the user drags a folder into
// another folder. Mirrors Obsidian's modal — title, two body lines, and three
// trailing buttons (Always update / Just once / Do not update). The caller
// owns the move side-effect; this dialog only collects intent.
export function UpdateLinksDialog({
  open,
  linkCount,
  fileCount,
  onClose,
  onChoose,
}: Props) {
  return (
    <Modal
      open={open}
      title="Update links"
      onClose={onClose}
      width={520}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => onChoose("always")}
            className="h-[30px] px-3.5 rounded-md bg-white/[0.08] text-obs-textNormal text-[13px] font-medium hover:bg-white/[0.12] cursor-pointer"
          >
            Always update
          </button>
          <button
            type="button"
            onClick={() => onChoose("once")}
            className="h-[30px] px-3.5 rounded-md bg-white/[0.08] text-obs-textNormal text-[13px] font-medium hover:bg-white/[0.12] cursor-pointer"
          >
            Just once
          </button>
          <button
            type="button"
            onClick={() => onChoose("never")}
            className="h-[30px] px-3.5 rounded-md bg-white/[0.08] text-obs-textNormal text-[13px] font-medium hover:bg-white/[0.12] cursor-pointer"
          >
            Do not update
          </button>
        </div>
      }
    >
      <div className="px-1 pt-1 pb-2 flex flex-col gap-2 text-[13.5px] text-obs-textNormal">
        <p>Do you want to update internal links that link to this file?</p>
        <p className="text-obs-textMuted">
          This will affect {linkCount} {linkCount === 1 ? "link" : "links"} in{" "}
          {fileCount} {fileCount === 1 ? "file" : "files"}.
        </p>
      </div>
    </Modal>
  );
}
