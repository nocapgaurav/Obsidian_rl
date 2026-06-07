"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronsUpDown } from "lucide-react";
import { Modal } from "./Modal";
import { DISABLED_STYLE } from "@/lib/disabled";
import type { Bookmark, BookmarkGroup, VaultItem } from "./types";

type Props = {
  open: boolean;
  item: VaultItem | null;
  groups: BookmarkGroup[];
  /** When provided, the modal renders in "Edit" mode (pre-filled + Remove button). */
  existing?: Bookmark | null;
  /** Override for the Path row — used when there's no underlying VaultItem (e.g. graph view bookmark). */
  pathLabel?: string;
  /** Label for the first row (defaults to "Path"; pass "Query" for search bookmarks). */
  pathRowLabel?: string;
  /** Placeholder/default for the Title input when there's no item to derive it from. */
  placeholderTitle?: string;
  onClose: () => void;
  onSave: (payload: { title?: string; group_id?: number | null }) => Promise<void>;
  onRemove?: () => Promise<void>;
};

export function BookmarkModal({
  open,
  item,
  groups,
  existing,
  pathLabel,
  pathRowLabel = "Path",
  placeholderTitle,
  onClose,
  onSave,
  onRemove,
}: Props) {
  const isEdit = !!existing;
  const [title, setTitle] = useState("");
  const [groupId, setGroupId] = useState<number | "">("");
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTitle(existing?.title ?? "");
      setGroupId(existing?.group_id ?? "");
      setSaving(false);
      setRemoving(false);
      // Steal focus from Modal's default close-button focus so the user can
      // immediately type a custom title (Obsidian's behavior). Also select
      // any existing title so a follow-up keystroke replaces it cleanly —
      // matches the reference where opening an edit dialog highlights the
      // current title text.
      requestAnimationFrame(() => {
        const el = titleInputRef.current;
        if (!el) return;
        el.focus();
        el.select();
      });
    }
  }, [open, existing]);

  // Shared busy guard so save + remove (and Cancel) can't race against each
  // other: any in-flight mutation locks out every action button.
  const busy = saving || removing;

  const handleSave = async () => {
    if (busy) return;
    if (!item && !pathLabel) return;
    setSaving(true);
    try {
      await onSave({
        title: title.trim() || undefined,
        group_id: groupId === "" ? null : Number(groupId),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!onRemove || busy) return;
    setRemoving(true);
    try {
      await onRemove();
      onClose();
    } finally {
      setRemoving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={isEdit ? "Edit bookmark" : "Add bookmark"}
      onClose={onClose}
      width={560}
      footer={
        <div className="flex items-center">
          {isEdit && onRemove ? (
            <button
              onClick={handleRemove}
              disabled={busy}
              className="px-4 py-1.5 rounded text-[13px] text-obs-red bg-white/[0.06] hover:bg-white/[0.1] disabled:opacity-40"
            >
              Remove
            </button>
          ) : null}
          <div className="ml-auto flex gap-2">
            <button
              onClick={onClose}
              disabled={busy}
              className="px-4 py-1.5 rounded text-[13px] text-obs-textNormal bg-white/[0.06] hover:bg-white/[0.1] disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={(!item && !pathLabel) || busy}
              className="px-4 py-1.5 rounded text-[13px] font-medium text-white bg-obs-accent hover:opacity-90 disabled:opacity-40"
            >
              Save
            </button>
          </div>
        </div>
      }
    >
      <div className="divide-y divide-white/[0.06]">
        <Row label={pathRowLabel}>
          <div className="text-[13px] text-obs-textNormal bg-obs-bg border border-white/[0.08] rounded-md px-3 py-2">
            {/* Markdown notes show their path without the `.md` suffix —
                matches Obsidian's bookmark dialog where extensions are
                hidden for notes (canvas/base keep theirs since the suffix
                is informational for those types). */}
            {pathLabel ??
              (item?.kind === "markdown" && item.path.endsWith(".md")
                ? item.path.slice(0, -3)
                : item?.path ?? "")}
          </div>
        </Row>
        <Row label="Title">
          <input
            ref={titleInputRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={placeholderTitle ?? item?.name ?? ""}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleSave();
              }
            }}
            className="w-full text-[13px] text-obs-textNormal bg-obs-bg border border-white/[0.08] focus:border-obs-accent/70 rounded-md px-3 py-2 outline-none placeholder:text-obs-textFaint"
          />
        </Row>
        <Row label="Bookmark group">
          <div className="relative w-[180px] ml-auto">
            {/* When the vault has no bookmark groups yet, the dropdown
                has nothing to offer — real Obsidian disables it entirely
                in that state (the chevron stays as a visual cue but the
                control is non-interactive). Toggling `disabled` blocks
                native click/focus events on the <select>, so the picker
                won't open. */}
            <select
              value={groupId}
              disabled={groups.length === 0}
              onChange={(e) =>
                setGroupId(e.target.value === "" ? "" : Number(e.target.value))
              }
              className={`w-full text-[13px] text-obs-textNormal bg-obs-bg border border-white/[0.08] hover:border-white/[0.12] focus:border-obs-accent/70 rounded-md px-3 py-2 outline-none appearance-none pr-9 cursor-pointer disabled:hover:border-white/[0.08] ${
                groups.length === 0 ? DISABLED_STYLE : ""
              }`}
            >
              {/* No "(none)" label — Obsidian leaves the unselected state
                  blank. Selecting an empty value still means "no group". */}
              <option value=""></option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <ChevronsUpDown
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-obs-textFaint pointer-events-none"
              strokeWidth={2}
            />
          </div>
        </Row>
      </div>
    </Modal>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[170px_1fr] items-center gap-6 py-4">
      <label className="text-[14px] text-obs-textNormal">{label}</label>
      <div>{children}</div>
    </div>
  );
}
