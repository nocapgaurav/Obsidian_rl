"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";

import { fetcher, mutationFetcher } from "@/lib/fetcher";
import { formatMoment } from "@/lib/momentFormat";
import {
  TEMPLATES_SETTINGS_ENDPOINT,
  useTemplatesSettings,
  type TemplatesSettings,
  type TemplatesSettingsUpdate,
} from "@/hooks/useTemplatesSettings";
import type { VaultItem } from "@/components/ObsidianApp/types";

import { SettingRow, SettingsCard, TextInput } from "./Controls";

const DEFAULT_DATE_FORMAT = "YYYY-MM-DD";
const DEFAULT_TIME_FORMAT = "HH:mm";

/** Faint "format reference" affordance, matching the live (cosmetic) one
 *  the original page shipped. Kept disabled until we have docs to link to. */
function FormatReferenceLink() {
  return (
    <span
      aria-disabled="true"
      className="text-obs-accent/60 cursor-not-allowed select-none"
    >
      format reference
    </span>
  );
}

export function TemplatesPage() {
  const { data, mutate, isLoading } = useTemplatesSettings();

  // Single patch helper, used by every row. Optimistic so the live preview
  // (and the actual Insert-template flow) sees the new format string
  // immediately; SWR rolls back on PATCH failure.
  const patch = useCallback(
    async (update: TemplatesSettingsUpdate) => {
      if (!data) return;
      const optimistic: TemplatesSettings = { ...data, ...update };
      await mutate(
        async () =>
          mutationFetcher<TemplatesSettings, TemplatesSettingsUpdate>(
            TEMPLATES_SETTINGS_ENDPOINT,
            { arg: update },
            "PATCH",
          ),
        { optimisticData: optimistic, revalidate: false, rollbackOnError: true },
      );
    },
    [data, mutate],
  );

  // INSTANT cache update — no PATCH yet. Lets consumers (the Insert
  // template modal, the EditorPane's template insertion path) see a
  // new folder / format string the moment the user types or picks one,
  // without waiting for the 250ms debounce in the input rows. The
  // debounced `patch` above still runs after the typing settles and
  // sends the actual network write — so we keep PATCH cadence sane
  // while making the UI feel dynamic.
  const previewUpdate = useCallback(
    (update: TemplatesSettingsUpdate) => {
      if (!data) return;
      const optimistic: TemplatesSettings = { ...data, ...update };
      void mutate(optimistic, { revalidate: false });
    },
    [data, mutate],
  );

  // Tick the live preview once a minute so the time format stays current
  // without re-rendering every second. Lives at this level so all rows share
  // one timer.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  if (isLoading || !data) {
    return (
      <div className="flex-1 flex items-center justify-center text-obs-textFaint text-[13px]">
        Loading…
      </div>
    );
  }

  const datePreview = formatMoment(now, data.date_format || DEFAULT_DATE_FORMAT);
  const timePreview = formatMoment(now, data.time_format || DEFAULT_TIME_FORMAT);

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto px-8 pt-12 pb-10">
        <SettingsCard>
          <FolderSuggestRow
            title="Template folder location"
            description="Files in this folder will be available as templates."
            ariaLabel="Template folder location"
            placeholder="Example: folder 1/folder 2"
            value={data.folder}
            // Push the draft into SWR on every keystroke so the Insert
            // template modal / EditorPane see the new folder *immediately*,
            // not after the 250ms debounce finishes.
            onDraftChange={(v) => previewUpdate({ folder: v })}
            onCommit={(v) => void patch({ folder: v })}
          />

          <DebouncedTextRow
            title="Date format"
            description={
              <div className="space-y-1">
                <div>
                  <span className="font-mono">{"{{date}}"}</span> in the template file will be
                  replaced with this value.
                </div>
                <div>
                  You can also use <span className="font-mono">{"{{date:YYYY-MM-DD}}"}</span> to
                  override the format once.
                </div>
                <div>
                  For more syntax, refer to <FormatReferenceLink />.
                </div>
                <div>
                  Your current syntax looks like this:{" "}
                  <span className="text-obs-accent">{datePreview}</span>
                </div>
              </div>
            }
            ariaLabel="Date format"
            placeholder={DEFAULT_DATE_FORMAT}
            // Treat empty input as "fall back to the default" so the user
            // can clear the field without bricking the live preview.
            value={data.date_format}
            // But persist exactly what the user typed; the default-fallback
            // only powers the preview / substitution, not the stored value.
            onCommit={(v) => void patch({ date_format: v || DEFAULT_DATE_FORMAT })}
          />

          <DebouncedTextRow
            title="Time format"
            description={
              <div className="space-y-1">
                <div>
                  <span className="font-mono">{"{{time}}"}</span> in the template file will be
                  replaced with this value.
                </div>
                <div>
                  You can also use <span className="font-mono">{"{{time:HH:mm}}"}</span> to
                  override the format once.
                </div>
                <div>
                  For more syntax, refer to <FormatReferenceLink />.
                </div>
                <div>
                  Your current syntax looks like this:{" "}
                  <span className="text-obs-accent">{timePreview}</span>
                </div>
              </div>
            }
            ariaLabel="Time format"
            placeholder={DEFAULT_TIME_FORMAT}
            value={data.time_format}
            onCommit={(v) => void patch({ time_format: v || DEFAULT_TIME_FORMAT })}
          />
        </SettingsCard>
      </div>
    </div>
  );
}

// Debounced text input row — matches the DailyNotesPage PathRow shape so the
// two pages feel identical. Sends a PATCH 250ms after the user stops typing
// (and not on every keystroke), avoiding a write-storm on rapid edits.
function DebouncedTextRow({
  title,
  description,
  ariaLabel,
  placeholder,
  value,
  onCommit,
}: {
  title: string;
  description: React.ReactNode;
  ariaLabel: string;
  placeholder: string;
  value: string;
  onCommit: (next: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync from external value (other tab edits, initial load) — but only when
  // no commit is pending, so mid-typing the input doesn't snap back.
  useEffect(() => {
    if (debounceRef.current !== null) return;
    setDraft(value);
  }, [value]);

  useEffect(
    () => () => {
      if (debounceRef.current !== null) clearTimeout(debounceRef.current);
    },
    [],
  );

  const handleChange = (next: string) => {
    setDraft(next);
    if (debounceRef.current !== null) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      onCommit(next);
    }, 250);
  };

  return (
    <SettingRow title={title} description={description}>
      <TextInput
        value={draft}
        onChange={handleChange}
        placeholder={placeholder}
        ariaLabel={ariaLabel}
        widthClass="w-[220px]"
      />
    </SettingRow>
  );
}

// Folder-suggesting variant of DebouncedTextRow — shows a dropdown of vault
// folder paths under the input. Used for "Template folder location" so the
// user can pick from real folders instead of typing blind (mirrors what
// Obsidian does for its templates folder field).
function FolderSuggestRow({
  title,
  description,
  ariaLabel,
  placeholder,
  value,
  onCommit,
  onDraftChange,
}: {
  title: string;
  description: React.ReactNode;
  ariaLabel: string;
  placeholder: string;
  value: string;
  onCommit: (next: string) => void;
  /** Fires synchronously on every keystroke / pick — used to push the
   *  in-progress folder path into the SWR cache so downstream consumers
   *  (Insert template modal, EditorPane) reflect it immediately rather
   *  than waiting for the 250ms debounce to commit. */
  onDraftChange?: (next: string) => void;
}) {
  // Folders only — `/api/vault/items` returns everything, we filter. Sorted
  // alphabetically so the list order matches the user's mental model of the
  // file tree (which is also alphabetical in the sidebar).
  const { data: items } = useSWR<VaultItem[]>("/api/vault/items", fetcher, {
    revalidateOnFocus: false,
  });
  const folders = useMemo<string[]>(() => {
    if (!items) return [];
    return items
      .filter((it) => it.kind === "folder")
      .map((it) => it.path)
      .sort((a, b) => a.localeCompare(b));
  }, [items]);

  const [draft, setDraft] = useState(value);
  const [open, setOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  // External-edit sync — same rule as DebouncedTextRow: only re-sync when
  // there's no pending commit, otherwise mid-typing input snaps back.
  useEffect(() => {
    if (debounceRef.current !== null) return;
    setDraft(value);
  }, [value]);

  useEffect(
    () => () => {
      if (debounceRef.current !== null) clearTimeout(debounceRef.current);
    },
    [],
  );

  // Click-outside closes the dropdown — without this it would persist after
  // the user moves focus elsewhere on the page.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current) return;
      if (!wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  // Substring + case-insensitive filter. Empty query shows everything so the
  // user gets a starting list to scan when they first focus the field.
  const suggestions = useMemo<string[]>(() => {
    const q = draft.trim().toLowerCase();
    if (!q) return folders;
    return folders.filter((p) => p.toLowerCase().includes(q));
  }, [folders, draft]);

  // Same 250ms debounce as DebouncedTextRow so PATCH cadence matches.
  const scheduleCommit = (next: string) => {
    if (debounceRef.current !== null) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      onCommit(next);
    }, 250);
  };

  const handleChange = (next: string) => {
    setDraft(next);
    setOpen(true);
    // Push the in-progress value into the SWR cache *now* so consumers
    // (Insert template modal etc.) see the new folder on every keystroke,
    // not after the 250ms debounce-commit fires.
    onDraftChange?.(next);
    scheduleCommit(next);
  };

  // Picking a row: write the full folder path into the input, commit
  // immediately (no debounce wait — the user already chose), close.
  const pick = (path: string) => {
    setDraft(path);
    if (debounceRef.current !== null) clearTimeout(debounceRef.current);
    debounceRef.current = null;
    onDraftChange?.(path);
    onCommit(path);
    setOpen(false);
  };

  return (
    <SettingRow title={title} description={description}>
      <div className="relative w-[220px]" ref={wrapRef}>
        {/* Styled to match the shared `TextInput` exactly — we can't reuse
            that component here because it doesn't accept `onFocus`, and the
            dropdown needs the focus event to open. Keeping the classes
            identical means future TextInput styling tweaks should be
            mirrored here. */}
        <input
          type="text"
          value={draft}
          onChange={(e) => handleChange(e.target.value)}
          onFocus={() => setOpen(true)}
          placeholder={placeholder}
          aria-label={ariaLabel}
          className="h-[30px] px-2.5 rounded-md bg-obs-base30 text-obs-textNormal text-[13px] border border-white/[0.06] outline-none w-full"
        />
        {open && suggestions.length > 0 ? (
          <ul
            role="listbox"
            className="absolute z-10 left-0 right-0 mt-1 max-h-[260px] overflow-y-auto rounded-md bg-obs-base20 border border-white/[0.06] shadow-lg py-1"
          >
            {suggestions.map((path) => (
              <li key={path}>
                <button
                  type="button"
                  // mousedown-preventDefault keeps the input focused so the
                  // dropdown doesn't blur-close before our click fires.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(path)}
                  className="w-full text-left px-3 h-[30px] text-[13px] text-obs-textNormal hover:bg-white/[0.06] cursor-pointer flex items-center"
                >
                  {path}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </SettingRow>
  );
}
