"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import useSWRMutation from "swr/mutation";
import {
  AlignJustify,
  ArrowUpNarrowWide,
  Calendar as CalendarIcon,
  CheckSquare,
  Clock,
  Hash,
  List as ListIcon,
  Pencil,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Type,
} from "lucide-react";
import { fetcher, mutationFetcher } from "@/lib/fetcher";
import { DISABLED_BUTTON_STYLE } from "@/lib/disabled";
import { ContextMenu, type ContextMenuItem } from "../ContextMenu";
import { Modal } from "../Modal";
import {
  PanelToolbar,
  SearchBar,
  SortDropdown,
  railBtn,
  railBtnActive,
} from "./shared";

export type PropertyType =
  | "text"
  | "list"
  | "number"
  | "checkbox"
  | "date"
  | "datetime"
  | "tags"
  | "automatic";

export type VaultProperty = {
  name: string;
  type: PropertyType;
  count: number;
};

type PropSortKey = "name-asc" | "name-desc" | "freq-desc" | "freq-asc";

const PROP_SORT_OPTIONS: { key: PropSortKey; label: string }[] = [
  { key: "name-asc", label: "Property name (A to Z)" },
  { key: "name-desc", label: "Property name (Z to A)" },
  { key: "freq-desc", label: "Frequency (high to low)" },
  { key: "freq-asc", label: "Frequency (low to high)" },
];

const PROP_TYPE_OPTIONS: {
  key: PropertyType;
  label: string;
  icon: typeof Sparkles;
}[] = [
  { key: "automatic", label: "Automatic", icon: Sparkles },
  { key: "checkbox", label: "Checkbox", icon: CheckSquare },
  { key: "date", label: "Date", icon: CalendarIcon },
  { key: "datetime", label: "Date & time", icon: Clock },
  { key: "list", label: "List", icon: ListIcon },
  { key: "number", label: "Number", icon: Hash },
  { key: "text", label: "Text", icon: Type },
];

// Only `tags` is fully locked (rename + delete + type are all rejected by the
// backend — see property_service._LOCKED_TYPE). `aliases` and `cssclasses` are
// default properties but are freely renamable/deletable, matching the backend.
const LOCKED_NAMES = new Set(["tags"]);

const PROPERTIES_KEY = "/api/properties";

export function PropertiesPanel({
  onRequestSearch,
}: {
  onRequestSearch: (q: string) => void;
}) {
  const { data, isLoading } = useSWR<VaultProperty[]>(PROPERTIES_KEY, fetcher);
  const { mutate } = useSWRConfig();

  const [sort, setSort] = useState<PropSortKey>("freq-desc");
  const [sortOpen, setSortOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [ctx, setCtx] = useState<{ x: number; y: number; prop: VaultProperty } | null>(null);
  const [renameTarget, setRenameTarget] = useState<VaultProperty | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VaultProperty | null>(null);

  const sorted = useMemo(() => {
    const list = (data ?? []).slice();
    const q = search.trim().toLowerCase();
    const filtered = q ? list.filter((p) => p.name.toLowerCase().includes(q)) : list;
    filtered.sort((a, b) => {
      switch (sort) {
        case "name-asc":
          return a.name.localeCompare(b.name);
        case "name-desc":
          return b.name.localeCompare(a.name);
        case "freq-desc":
          return b.count - a.count || a.name.localeCompare(b.name);
        case "freq-asc":
          return a.count - b.count || a.name.localeCompare(b.name);
      }
    });
    return filtered;
  }, [data, sort, search]);

  const iconFor = (p: VaultProperty) => {
    // `tags` is special-cased so it always shows the tag chip icon even when
    // someone retypes it via the API (server rejects, but UI stays consistent).
    if (p.name === "tags") return Tag;
    const opt = PROP_TYPE_OPTIONS.find((o) => o.key === p.type);
    return opt?.icon ?? ListIcon;
  };

  const applyType = async (name: string, type: PropertyType) => {
    try {
      await mutationFetcher<VaultProperty, { type: PropertyType }>(
        `/api/properties/${encodeURIComponent(name)}/type`,
        { arg: { type }, method: "PATCH" },
      );
      mutate(PROPERTIES_KEY);
    } catch (err) {
      // Server rejects locked properties — surface to console; the UI
      // disables the menu item for the only locked case (`tags`).
      console.error("Failed to set property type:", err);
    }
  };

  const ctxItems: ContextMenuItem[] = useMemo(() => {
    if (!ctx) return [];
    const locked = LOCKED_NAMES.has(ctx.prop.name);
    return [
      {
        kind: "item",
        label: "Rename",
        icon: Pencil,
        disabled: locked,
        onSelect: () => setRenameTarget(ctx.prop),
      },
      {
        kind: "item",
        label: "Property type",
        icon: AlignJustify,
        disabled: ctx.prop.name === "tags",
        submenu: PROP_TYPE_OPTIONS.map<ContextMenuItem>((o) => ({
          kind: "item",
          label: o.label,
          icon: o.icon,
          checked: o.key === ctx.prop.type,
          onSelect: () => void applyType(ctx.prop.name, o.key),
        })),
      },
      { kind: "separator" },
      {
        kind: "item",
        label: "Delete property",
        icon: Trash2,
        danger: true,
        disabled: locked,
        onSelect: () => setDeleteTarget(ctx.prop),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx]);

  return (
    <>
      <PanelToolbar>
        <div className="relative">
          <button
            className={sortOpen ? railBtnActive : railBtn}
            aria-label="Change sort order"
            title="Change sort order"
            onClick={() => setSortOpen((v) => !v)}
          >
            <ArrowUpNarrowWide className="w-[18px] h-[18px]" strokeWidth={1.5} />
          </button>
          <SortDropdown
            open={sortOpen}
            onClose={() => setSortOpen(false)}
            options={PROP_SORT_OPTIONS}
            value={sort}
            onPick={setSort}
          />
        </div>
        <button
          className={searchOpen ? railBtnActive : railBtn}
          aria-label="Show search filter"
          title="Show search filter"
          onClick={() => setSearchOpen((v) => !v)}
        >
          <Search className="w-[18px] h-[18px]" strokeWidth={1.5} />
        </button>
      </PanelToolbar>
      {searchOpen ? <SearchBar value={search} onChange={setSearch} /> : null}
      <div className="flex-1 overflow-y-auto px-3 py-3 text-[13px]">
        {isLoading ? (
          <p className="text-[12.5px] text-obs-textFaint italic">Loading…</p>
        ) : sorted.length === 0 ? (
          <p className="text-[12.5px] text-obs-textFaint italic">
            No properties in this vault.
          </p>
        ) : (
          sorted.map((p) => {
            const I = iconFor(p);
            return (
              <button
                key={p.name}
                onClick={() =>
                  onRequestSearch(
                    `["${p.name.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`,
                  )
                }
                onContextMenu={(e) => {
                  e.preventDefault();
                  setCtx({ x: e.clientX, y: e.clientY, prop: p });
                }}
                className="w-full flex items-center justify-between py-1 text-obs-textMuted hover:bg-white/[0.04] hover:text-obs-textNormal rounded px-1"
              >
                <span className="flex items-center gap-2 truncate">
                  <I className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                  {p.name}
                </span>
                <span className="text-obs-textFaint">{p.count}</span>
              </button>
            );
          })
        )}
      </div>
      <ContextMenu
        open={ctx !== null}
        x={ctx?.x ?? 0}
        y={ctx?.y ?? 0}
        items={ctxItems}
        onClose={() => setCtx(null)}
        width={220}
      />
      <RenameModal
        target={renameTarget}
        onClose={() => setRenameTarget(null)}
        onRenamed={() => mutate(PROPERTIES_KEY)}
      />
      <DeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={() => mutate(PROPERTIES_KEY)}
      />
    </>
  );
}

function RenameModal({
  target,
  onClose,
  onRenamed,
}: {
  target: VaultProperty | null;
  onClose: () => void;
  onRenamed: () => void;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  const url = target
    ? `/api/properties/${encodeURIComponent(target.name)}/rename`
    : "";

  const { trigger, isMutating } = useSWRMutation<
    VaultProperty,
    Error,
    string,
    { new_name: string }
  >(
    url,
    (key, { arg }) =>
      mutationFetcher<VaultProperty, { new_name: string }>(key, {
        arg,
        method: "PATCH",
      }),
  );

  // Seed the input with the target name when the modal opens. Guarded so
  // typing edits aren't clobbered while the same target is still open.
  useEffect(() => {
    if (target && value === "" && error === null) {
      setValue(target.name);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  const close = () => {
    setValue("");
    setError(null);
    onClose();
  };

  const submit = async () => {
    if (!target) return;
    const next = value.trim();
    if (!next) {
      setError("Name cannot be empty");
      return;
    }
    if (next === target.name) {
      close();
      return;
    }
    try {
      await trigger({ new_name: next });
      onRenamed();
      close();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Rename failed";
      setError(msg);
    }
  };

  return (
    <Modal
      open={target !== null}
      title="Rename property"
      onClose={close}
      width={420}
      footer={
        <div className="flex justify-end gap-2">
          <button
            onClick={close}
            className="px-3 py-1.5 text-[13px] rounded text-obs-textNormal hover:bg-white/[0.04]"
          >
            Cancel
          </button>
          <button
            onClick={() => void submit()}
            disabled={isMutating}
            className={`px-3 py-1.5 text-[13px] rounded bg-obs-accent text-white hover:opacity-90 ${DISABLED_BUTTON_STYLE}`}
          >
            {isMutating ? "Renaming…" : "Rename"}
          </button>
        </div>
      }
    >
      <p className="text-[13px] text-obs-textMuted mb-2">
        Rename <code className="text-obs-textNormal">{target?.name}</code> in every note across the vault.
      </p>
      <input
        autoFocus
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") void submit();
        }}
        className="w-full h-9 px-2 bg-obs-bg border border-white/[0.08] focus:border-obs-accent rounded text-[13px] text-obs-textNormal outline-none"
        placeholder="New property name"
      />
      {error ? (
        <p className="text-[12px] text-red-400 mt-2">{error}</p>
      ) : null}
    </Modal>
  );
}

function DeleteModal({
  target,
  onClose,
  onDeleted,
}: {
  target: VaultProperty | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const url = target ? `/api/properties/${encodeURIComponent(target.name)}` : "";

  const { trigger, isMutating } = useSWRMutation<void, Error, string, void>(
    url,
    (key) =>
      mutationFetcher<void, undefined>(key, { method: "DELETE" }),
  );

  const close = () => {
    setError(null);
    onClose();
  };

  const submit = async () => {
    if (!target) return;
    try {
      await trigger();
      onDeleted();
      close();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Delete failed");
    }
  };

  return (
    <Modal
      open={target !== null}
      title="Delete property"
      onClose={close}
      width={420}
      footer={
        <div className="flex justify-end gap-2">
          <button
            onClick={close}
            className="px-3 py-1.5 text-[13px] rounded text-obs-textNormal hover:bg-white/[0.04]"
          >
            Cancel
          </button>
          <button
            onClick={() => void submit()}
            disabled={isMutating}
            className={`px-3 py-1.5 text-[13px] rounded bg-red-600 text-white hover:bg-red-500 ${DISABLED_BUTTON_STYLE}`}
          >
            {isMutating ? "Deleting…" : "Delete"}
          </button>
        </div>
      }
    >
      <p className="text-[13px] text-obs-textNormal">
        Remove <code>{target?.name}</code> from every note that uses it?
        {target && target.count > 0
          ? ` This will affect ${target.count} note${target.count === 1 ? "" : "s"}.`
          : null}
      </p>
      {error ? (
        <p className="text-[12px] text-red-400 mt-2">{error}</p>
      ) : null}
    </Modal>
  );
}
