"use client";

import { useEffect, useMemo, useState } from "react";
import { Modal } from "./Modal";
import type { BookmarkGroup, Tab, TabKind } from "./types";

export type BookmarkTabEntry =
  | { kind: "vault"; itemId: number }
  | { kind: "graph" };

type Props = {
  open: boolean;
  tabs: Tab[];
  groups: BookmarkGroup[];
  onClose: () => void;
  onSave: (payload: {
    title: string;
    group_id: number | null;
    entries: BookmarkTabEntry[];
  }) => Promise<void>;
};

function defaultTitle(): string {
  const d = new Date();
  const months = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  let h = d.getHours();
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  const m = String(d.getMinutes()).padStart(2, "0");
  return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} ${h}:${m} ${ampm}`;
}

export function BookmarkTabsModal({ open, tabs, groups, onClose, onSave }: Props) {
  // Tabs can point at the same item (e.g. opened twice) or be transient
  // graph-view tabs with no `itemId`. Dedup vault tabs by id, but always
  // include graph tabs — Obsidian counts them too (each becomes a "Graph"
  // bookmark in the chosen group).
  const entries = useMemo<BookmarkTabEntry[]>(() => {
    const out: BookmarkTabEntry[] = [];
    const seenItemIds = new Set<number>();
    let seenGraph = false;
    for (const t of tabs) {
      const kind: TabKind = t.kind ?? "vault";
      if (kind === "graph") {
        if (seenGraph) continue;
        seenGraph = true;
        out.push({ kind: "graph" });
      } else if (t.itemId != null && !seenItemIds.has(t.itemId)) {
        seenItemIds.add(t.itemId);
        out.push({ kind: "vault", itemId: t.itemId });
      }
    }
    return out;
  }, [tabs]);
  const count = entries.length;

  const [title, setTitle] = useState("");
  const [groupId, setGroupId] = useState<number | "">("");
  const [saving, setSaving] = useState(false);
  const [placeholder, setPlaceholder] = useState("");

  useEffect(() => {
    if (open) {
      setTitle("");
      setGroupId("");
      setSaving(false);
      setPlaceholder(defaultTitle());
    }
  }, [open]);

  const handleSave = async () => {
    if (saving || count === 0) return;
    setSaving(true);
    try {
      await onSave({
        title: title.trim() || placeholder,
        group_id: groupId === "" ? null : Number(groupId),
        entries,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={`Add ${count} bookmark${count === 1 ? "" : "s"}`}
      onClose={onClose}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded text-[13px] text-obs-textNormal bg-white/[0.06] hover:bg-white/[0.1]"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving || count === 0}
            className="px-4 py-1.5 rounded text-[13px] font-medium text-white bg-obs-accent hover:opacity-90 disabled:opacity-40"
          >
            Save
          </button>
        </div>
      }
    >
      <div className="divide-y divide-white/[0.06]">
        <div className="grid grid-cols-[140px_1fr] items-center gap-4 py-4">
          <label className="text-[13px] text-obs-textNormal">Title</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={placeholder}
            className="w-full text-[13px] text-obs-textNormal bg-obs-bg border border-white/[0.06] focus:border-obs-accent rounded px-3 py-1.5 outline-none placeholder:text-obs-textFaint"
          />
        </div>
        <div className="grid grid-cols-[140px_1fr] items-center gap-4 py-4">
          <label className="text-[13px] text-obs-textNormal">Bookmark group</label>
          <div className="relative">
            <select
              value={groupId}
              onChange={(e) =>
                setGroupId(e.target.value === "" ? "" : Number(e.target.value))
              }
              className="w-full text-[13px] text-obs-textNormal bg-obs-bg border border-white/[0.06] focus:border-obs-accent rounded px-3 py-1.5 outline-none appearance-none pr-8"
            >
              <option value="">(new group)</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-obs-textFaint pointer-events-none text-xs">
              ⇅
            </span>
          </div>
        </div>
      </div>
    </Modal>
  );
}
