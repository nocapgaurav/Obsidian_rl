"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { mutationFetcher } from "@/lib/fetcher";
import { DATE_FORMAT_PRESETS, formatDate, isPreset } from "@/lib/formatDate";
import {
  DAILY_NOTES_ENDPOINT,
  useDailyNotesSettings,
  type DailyNotesSettings,
  type DailyNotesSettingsUpdate,
} from "@/hooks/useDailyNotesSettings";
import {
  Dropdown,
  SettingRow,
  SettingsCard,
  TextInput,
} from "./Controls";

const CUSTOM_LABEL = "Custom";

/** Read-only chip mirroring Obsidian's "current selected path" hint below
 *  the New file location input. "/" = vault root. */
function CurrentPathChip({ value }: { value: string }) {
  return (
    <span
      aria-label="Currently selected path"
      className="inline-flex items-center justify-center h-7 min-w-[28px] px-2 rounded bg-obs-base30 text-obs-textNormal text-[12.5px] font-mono cursor-not-allowed"
    >
      {value || "/"}
    </span>
  );
}

export function DailyNotesPage() {
  const { data, mutate, isLoading } = useDailyNotesSettings();

  const patch = useCallback(
    async (update: DailyNotesSettingsUpdate) => {
      if (!data) return;
      const optimistic: DailyNotesSettings = { ...data, ...update };
      await mutate(
        async () =>
          mutationFetcher<DailyNotesSettings, DailyNotesSettingsUpdate>(
            DAILY_NOTES_ENDPOINT,
            { arg: update },
            "PATCH",
          ),
        { optimisticData: optimistic, revalidate: false, rollbackOnError: true },
      );
    },
    [data, mutate],
  );

  if (isLoading || !data) {
    return (
      <div className="flex-1 flex items-center justify-center text-obs-textFaint text-[13px]">
        Loading…
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto px-8 pt-12 pb-10">
        <SettingsCard>
          <DateFormatRow value={data.date_format} onChange={(v) => void patch({ date_format: v })} />
          <PathRow
            title="New file location"
            description="New daily notes will be placed here."
            ariaLabel="New file location"
            placeholder="Example: folder 1/folder 2"
            value={data.new_file_location}
            onCommit={(v) => void patch({ new_file_location: v })}
            showCurrentPath
          />
          <PathRow
            title="Template file location"
            description="Choose the file to use as a template."
            ariaLabel="Template file location"
            placeholder="Example: folder/note"
            value={data.template_file_location}
            onCommit={(v) => void patch({ template_file_location: v })}
          />
        </SettingsCard>
      </div>
    </div>
  );
}

/* ---------- Date format row (dropdown + optional Custom input) ---------- */

function DateFormatRow({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const today = useMemo(() => new Date(), []);

  // Build dropdown options as formatted-example strings; map back to patterns.
  const presetOptions = useMemo(
    () =>
      DATE_FORMAT_PRESETS.map((pattern) => ({
        pattern,
        example: formatDate(today, pattern),
      })),
    [today],
  );
  const optionList = useMemo(
    () => [...presetOptions.map((o) => o.example), CUSTOM_LABEL] as const,
    [presetOptions],
  );

  // "Custom mode" is explicit UI state — NOT inferred from isPreset(value).
  // Inferring it broke two ways: (1) you could never enter custom mode while
  // the value already equaled a preset (the default "YYYY-MM-DD" always does),
  // and (2) typing a preset string into the custom box would make the input
  // vanish mid-edit. Seed it from the stored value on mount so a custom format
  // restored from the DB still shows the Custom input.
  const [customMode, setCustomMode] = useState(() => !isPreset(value));

  const selectedDisplay = customMode ? CUSTOM_LABEL : formatDate(today, value);

  const handleDropdownChange = (next: string) => {
    if (next === CUSTOM_LABEL) {
      // Just reveal the Custom input, seeded with the current value to edit.
      // No write yet — persistence happens when the user actually edits.
      setCustomMode(true);
      return;
    }
    setCustomMode(false);
    const match = presetOptions.find((o) => o.example === next);
    if (match) onChange(match.pattern);
  };

  return (
    <>
      <SettingRow
        title="Date format"
        description="Choose how daily note are named in your vault."
      >
        <Dropdown
          value={selectedDisplay}
          options={optionList}
          ariaLabel="Date format"
          onChange={handleDropdownChange}
        />
      </SettingRow>

      {customMode && (
        <SettingRow
          title="Custom format"
          description={`Example: ${formatDate(today, value || "YYYY-MM-DD")}`}
        >
          <TextInput
            value={value}
            onChange={onChange}
            ariaLabel="Custom date format"
            placeholder="YYYY-MM-DD"
            monospace
            widthClass="w-[180px]"
          />
        </SettingRow>
      )}
    </>
  );
}

/* ---------- Path row (debounced commit on text-input edits) ---------- */

function PathRow({
  title,
  description,
  ariaLabel,
  placeholder,
  value,
  onCommit,
  showCurrentPath = false,
}: {
  title: string;
  description: string;
  ariaLabel: string;
  placeholder: string;
  value: string;
  onCommit: (next: string) => void;
  showCurrentPath?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync from external value (other tab edits, initial load) unless a commit
  // is pending — same rule as ColorPicker, prevents snap-back mid-typing.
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
      <div className="flex flex-col items-end gap-1.5">
        <TextInput
          value={draft}
          onChange={handleChange}
          placeholder={placeholder}
          ariaLabel={ariaLabel}
          widthClass="w-[220px]"
        />
        {showCurrentPath ? <CurrentPathChip value={draft} /> : null}
      </div>
    </SettingRow>
  );
}
