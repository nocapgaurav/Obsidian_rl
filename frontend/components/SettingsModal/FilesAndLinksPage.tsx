"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR, { type KeyedMutator } from "swr";

import { fetcher, mutationFetcher } from "@/lib/fetcher";
import type { VaultItem } from "@/components/ObsidianApp/types";
import {
  GENERAL_SETTINGS_ENDPOINT,
  useGeneralSettings,
} from "@/hooks/useGeneralSettings";
import {
  DangerButton,
  Dropdown,
  SecondaryButton,
  SectionHeader,
  SettingRow,
  SettingsCard,
  TextInput,
  ToggleSwitch,
} from "./Controls";
import type {
  DefaultFileToOpen,
  DeleteAttachmentsBehavior,
  DeletedFilesAction,
  FilesAndLinksSettings,
  FilesAndLinksUpdate,
  NewAttachmentLocation,
  NewLinkFormat,
  NewNoteLocation,
  SettingsGeneral,
  SettingsGeneralUpdate,
} from "./Types";

const FILE_TO_OPEN_OPTIONS: readonly DefaultFileToOpen[] = [
  "Last opened",
  "New note",
  "Specific file",
  "Daily note",
];
const NEW_NOTE_LOCATION_OPTIONS: readonly NewNoteLocation[] = [
  "Vault folder",
  "Same folder as current file",
  "In the folder specified below",
];
const NEW_ATTACHMENT_LOCATION_OPTIONS: readonly NewAttachmentLocation[] = [
  "Vault folder",
  "Same folder as current file",
  "In subfolder under current folder",
  "In the folder specified below",
];
const LINK_FORMAT_OPTIONS: readonly NewLinkFormat[] = [
  "Shortest path when possible",
  "Relative path",
  "Absolute path",
];
const DELETE_ATTACH_OPTIONS: readonly DeleteAttachmentsBehavior[] = [
  "Ask each time",
  "Always",
  "Never",
];
const DELETED_FILES_OPTIONS: readonly DeletedFilesAction[] = [
  "Move to system trash",
  "Move to Obsidian trash",
  "Permanently delete",
];

const ENDPOINT = "/api/settings/files-and-links";

function usePatch(
  data: FilesAndLinksSettings | undefined,
  mutate: KeyedMutator<FilesAndLinksSettings>,
) {
  return useCallback(
    async (update: FilesAndLinksUpdate) => {
      if (!data) return;
      const optimistic: FilesAndLinksSettings = { ...data, ...update };
      await mutate(
        async () =>
          mutationFetcher<FilesAndLinksSettings, FilesAndLinksUpdate>(
            ENDPOINT,
            { arg: update },
            "PATCH",
          ),
        { optimisticData: optimistic, revalidate: false, rollbackOnError: true },
      );
    },
    [data, mutate],
  );
}

/* ─── Folder autocomplete (used by the "In the folder specified below"
   branches of the new-notes / new-attachments rows) ───────────────────

   A text input with a dropdown of every folder that currently exists in
   the vault. Picking a suggestion fills the input + commits; the user
   can also type a path that doesn't yet exist (it'll be created lazily
   when a note lands in it). Matches real Obsidian's "Folder to create
   new notes in" affordance shown in the reference screenshot. */

const VAULT_ITEMS_ENDPOINT = "/api/vault/items";
const ROOT_FOLDER_LABEL = "/";

function FolderAutocomplete({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  ariaLabel: string;
}) {
  const { data: items } = useSWR<VaultItem[]>(VAULT_ITEMS_ENDPOINT, fetcher);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Re-seed when the persisted value updates (initial load / external
  // change). Skip while the user is actively typing to avoid clobbering
  // their in-flight edit.
  useEffect(() => {
    if (document.activeElement === wrapperRef.current?.querySelector("input"))
      return;
    setDraft(value);
  }, [value]);

  // All folder paths in the vault, sorted shallow→deep. Includes a
  // synthetic "/" entry meaning "vault root" so the user can pick the
  // root without typing an empty string (which the dropdown can't
  // visually represent). Folder kind matches the backend convention.
  const folderPaths = useMemo(() => {
    if (!items) return [ROOT_FOLDER_LABEL];
    const paths = items
      .filter((i) => i.kind === "folder")
      .map((i) => i.path)
      .sort((a, b) => a.localeCompare(b));
    return [ROOT_FOLDER_LABEL, ...paths];
  }, [items]);

  const filtered = useMemo(() => {
    const q = draft.trim().toLowerCase();
    if (!q) return folderPaths;
    return folderPaths.filter((p) => p.toLowerCase().includes(q));
  }, [folderPaths, draft]);

  // Close the dropdown on outside click. Tracked via the wrapper element
  // so a click inside (suggestion / input / scrollbar) keeps it open.
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!wrapperRef.current) return;
      if (!wrapperRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const commitDraft = (next: string) => {
    // Normalize the "/" pseudo-entry back to an empty string when
    // persisting — the backend treats "" as "vault root". Strip a
    // single leading "/" otherwise so users typing `/foo` and `foo`
    // produce the same canonical path on disk.
    const normalized =
      next === ROOT_FOLDER_LABEL
        ? ""
        : next.replace(/^\/+/, "").replace(/\/+$/, "");
    setDraft(next === ROOT_FOLDER_LABEL ? ROOT_FOLDER_LABEL : normalized);
    onChange(normalized);
  };

  return (
    <div ref={wrapperRef} className="relative">
      <input
        type="text"
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          if (!open) setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => commitDraft(draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commitDraft(draft);
            setOpen(false);
          } else if (e.key === "Escape") {
            e.preventDefault();
            setDraft(value);
            setOpen(false);
          }
        }}
        placeholder={placeholder ?? "Example: folder 1/folder 2"}
        aria-label={ariaLabel}
        className={[
          "w-[260px] h-9 px-3 rounded-md bg-obs-base05 text-obs-textNormal",
          "text-[13.5px] border-[1.5px] border-obs-base50 outline-none",
          "focus:border-obs-textMuted placeholder:text-obs-textFaint",
        ].join(" ")}
      />
      {open && filtered.length > 0 ? (
        <ul
          role="listbox"
          className={[
            "absolute right-0 mt-1 z-20 w-[260px] max-h-[280px] overflow-y-auto",
            "rounded-md border border-white/[0.08] bg-obs-base20 shadow-2xl py-1",
          ].join(" ")}
        >
          {filtered.map((path) => (
            <li key={path}>
              <button
                type="button"
                role="option"
                aria-selected={path === draft}
                onMouseDown={(e) => {
                  // mousedown so the click commits BEFORE the input's
                  // onBlur fires (otherwise blur would commit the
                  // typed draft instead of the picked suggestion).
                  e.preventDefault();
                  commitDraft(path);
                  setOpen(false);
                }}
                className={[
                  "w-full text-left px-3 h-8 flex items-center text-[13px]",
                  "text-obs-textNormal hover:bg-white/[0.06] cursor-pointer",
                ].join(" ")}
              >
                {path}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function LearnMoreLink() {
  return (
    <span
      aria-disabled="true"
      className="text-obs-accent/60 cursor-not-allowed select-none"
    >
      Learn more
    </span>
  );
}

export function FilesAndLinksPage() {
  const { data, mutate, isLoading } = useSWR<FilesAndLinksSettings>(ENDPOINT, fetcher, {
    revalidateOnFocus: false,
  });
  const update = usePatch(data, mutate);

  // The "Confirm before deleting files" toggle is the inverse of the
  // server-side `skip_delete_confirm` flag (which the DeleteFileDialog also
  // writes when the user ticks "Don't ask again"). Sharing the same SWR key
  // keeps both surfaces in sync.
  const { data: generalSettings, mutate: mutateGeneralSettings } =
    useGeneralSettings();
  const confirmBeforeDelete = !(generalSettings?.skip_delete_confirm ?? false);
  const setSkipDeleteConfirm = useCallback(
    async (next: boolean) => {
      if (!generalSettings) return;
      const optimistic: SettingsGeneral = {
        ...generalSettings,
        skip_delete_confirm: next,
      };
      await mutateGeneralSettings(
        async () =>
          mutationFetcher<SettingsGeneral, SettingsGeneralUpdate>(
            GENERAL_SETTINGS_ENDPOINT,
            { arg: { skip_delete_confirm: next } },
            "PATCH",
          ),
        { optimisticData: optimistic, revalidate: false, rollbackOnError: true },
      );
    },
    [generalSettings, mutateGeneralSettings],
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
      <div className="flex-1 overflow-y-auto px-8 pt-6 pb-10">
        {/* ----- Top (functional, persisted) ----- */}

        <SettingsCard>
        <SettingRow
          title="Default file to open"
          description="Choose which file to open when the app starts."
        >
          <Dropdown<DefaultFileToOpen>
            value={data.default_file_to_open}
            options={FILE_TO_OPEN_OPTIONS}
            ariaLabel="Default file to open"
            onChange={(v) => void update({ default_file_to_open: v })}
          />
        </SettingRow>

        <SettingRow
          title="Default location for new notes"
          description="Where newly created notes are placed."
        >
          <Dropdown<NewNoteLocation>
            value={data.default_location_new_notes}
            options={NEW_NOTE_LOCATION_OPTIONS}
            ariaLabel="Default location for new notes"
            onChange={(v) => void update({ default_location_new_notes: v })}
          />
        </SettingRow>

        {/* Conditional folder-path row — only shown when the mode above
            is the explicit-folder one. The value persists across mode
            switches (so the user can flip back to "In the folder
            specified below" and find their chosen folder still set). */}
        {data.default_location_new_notes === "In the folder specified below" ? (
          <SettingRow
            title="Folder to create new notes in"
            description="Newly created notes will appear in this folder."
          >
            <FolderAutocomplete
              value={data.new_notes_folder}
              ariaLabel="Folder to create new notes in"
              onChange={(next) => void update({ new_notes_folder: next })}
            />
          </SettingRow>
        ) : null}

        <SettingRow
          title="Default location for new attachments"
          description="Where newly added attachments are placed."
        >
          <Dropdown<NewAttachmentLocation>
            value={data.default_location_new_attachments}
            options={NEW_ATTACHMENT_LOCATION_OPTIONS}
            ariaLabel="Default location for new attachments"
            onChange={(v) => void update({ default_location_new_attachments: v })}
          />
        </SettingRow>

        {/* Same conditional row for attachments. */}
        {data.default_location_new_attachments ===
        "In the folder specified below" ? (
          <SettingRow
            title="Attachment folder path"
            description="Place newly added attachments in this folder."
          >
            <FolderAutocomplete
              value={data.new_attachments_folder}
              ariaLabel="Attachment folder path"
              onChange={(next) =>
                void update({ new_attachments_folder: next })
              }
            />
          </SettingRow>
        ) : null}
        </SettingsCard>

        {/* ----- Links (disabled — display only) ----- */}

        <SectionHeader>Links</SectionHeader>

        <SettingsCard>
        <SettingRow
          title="New link format"
          description="What links to insert when auto-generating internal links."
        >
          <Dropdown<NewLinkFormat>
            value={data.new_link_format}
            options={LINK_FORMAT_OPTIONS}
            ariaLabel="New link format"
            onChange={() => undefined}
            disabled
          />
        </SettingRow>

        <SettingRow
          title="Automatically update internal links"
          description="Turn off to be prompted to update links after renaming a file."
        >
          <ToggleSwitch
            checked={data.auto_update_internal_links}
            ariaLabel="Automatically update internal links"
            onChange={() => undefined}
            disabled
          />
        </SettingRow>

        <SettingRow
          title="Use [[Wikilinks]]"
          description="Auto-generate Wikilinks for [[links]] and ![[images]] instead of Markdown links and images. Disable this option to generate Markdown links instead."
        >
          <ToggleSwitch
            checked={data.use_wikilinks}
            ariaLabel="Use Wikilinks"
            onChange={(next) => void update({ use_wikilinks: next })}
          />
        </SettingRow>

        <SettingRow
          title="Show all file types"
          description="Show files with any extension even if Obsidian can't open them natively, so you can link to them and see them in File Explorer and Quick Switcher."
        >
          <ToggleSwitch
            checked={data.show_all_file_types}
            ariaLabel="Show all file types"
            onChange={() => undefined}
            disabled
          />
        </SettingRow>
        </SettingsCard>

        {/* ----- Trash (disabled — display only) ----- */}

        <SectionHeader>Trash</SectionHeader>

        <SettingsCard>
        <SettingRow
          title="Confirm before deleting files"
          description="Avoid accidentally deleting files."
        >
          <ToggleSwitch
            checked={confirmBeforeDelete}
            ariaLabel="Confirm before deleting files"
            onChange={(next) => void setSkipDeleteConfirm(!next)}
          />
        </SettingRow>

        <SettingRow
          title="Delete attachments when deleting files"
          description="Automatically remove attachments linked to the deleted file if they're not used elsewhere."
        >
          <Dropdown<DeleteAttachmentsBehavior>
            value={data.delete_attachments_behavior}
            options={DELETE_ATTACH_OPTIONS}
            ariaLabel="Delete attachments when deleting files"
            onChange={() => undefined}
            disabled
          />
        </SettingRow>

        <SettingRow
          title="Deleted files"
          description="What happens to a file after you delete it."
        >
          <Dropdown<DeletedFilesAction>
            value={data.deleted_files_action}
            options={DELETED_FILES_OPTIONS}
            ariaLabel="Deleted files"
            onChange={() => undefined}
            disabled
          />
        </SettingRow>
        </SettingsCard>

        {/* ----- Advanced (disabled — display only) ----- */}

        <SectionHeader>Advanced</SectionHeader>

        <SettingsCard>
        <SettingRow
          title="Excluded files"
          description="Excluded files will be hidden in Search, Graph View, and Unlinked Mentions, less noticeable in Quick Switcher and link suggestions."
        >
          <SecondaryButton disabled>Manage</SecondaryButton>
        </SettingRow>

        <SettingRow
          title="Override config folder"
          description="Use a different config folder than the default one. Must start with a dot."
        >
          <TextInput
            value={data.override_config_folder}
            onChange={() => undefined}
            ariaLabel="Override config folder"
            placeholder=".obsidian"
            monospace
            disabled
          />
        </SettingRow>

        <SettingRow
          title="Allow URI callbacks"
          description={
            <>
              Enable the use of x-callback-url through x-success or x-error when handling
              Obsidian URIs. <LearnMoreLink />
            </>
          }
        >
          <ToggleSwitch
            checked={data.allow_uri_callbacks}
            ariaLabel="Allow URI callbacks"
            onChange={() => undefined}
            disabled
          />
        </SettingRow>

        <SettingRow
          title="Rebuild vault cache"
          description={
            <>
              <span className="text-obs-red">
                Rebuilding the cache could take a few seconds to a few minutes depending on the
                size of your vault.
              </span>
              <br />
              <LearnMoreLink />
            </>
          }
        >
          <DangerButton disabled>Rebuild</DangerButton>
        </SettingRow>
        </SettingsCard>
      </div>
    </div>
  );
}
