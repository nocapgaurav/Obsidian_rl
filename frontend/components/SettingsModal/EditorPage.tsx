"use client";

import { useCallback } from "react";
import useSWR, { type KeyedMutator } from "swr";
import { Cog } from "lucide-react";

import { fetcher, mutationFetcher } from "@/lib/fetcher";
import {
  ChipPicker,
  Dropdown,
  SectionHeader,
  SettingRow,
  SettingsCard,
  SliderWithReset,
  ToggleSwitch,
} from "./Controls";
import type {
  DefaultEditingMode,
  DefaultView,
  EditorSettings,
  EditorSettingsUpdate,
  PropertiesInDocument,
} from "./Types";

const DEFAULT_VIEW_OPTIONS: readonly DefaultView[] = ["Editing view", "Reading view"];
const EDITING_MODE_OPTIONS: readonly DefaultEditingMode[] = ["Live Preview", "Source mode"];
const PROPERTIES_OPTIONS: readonly PropertiesInDocument[] = ["Visible", "Hidden", "Source"];

const SPELLCHECK_LANGUAGE_OPTIONS = [
  "English (United States)",
  "English (United Kingdom)",
  "English (Australia)",
  "English (Canada)",
  "Español",
  "Français",
  "Deutsch",
  "Italiano",
  "Português (Brasil)",
  "Português (Portugal)",
  "Nederlands",
  "Polski",
  "Русский",
  "日本語",
  "한국어",
  "中文 (简体)",
  "中文 (繁體)",
] as const;

const INDENT_WIDTH_DEFAULT = 4;
const INDENT_WIDTH_MIN = 2;
const INDENT_WIDTH_MAX = 8;

const ENDPOINT = "/api/settings/editor";

function usePatch(data: EditorSettings | undefined, mutate: KeyedMutator<EditorSettings>) {
  return useCallback(
    async (update: EditorSettingsUpdate) => {
      if (!data) return;
      const optimistic: EditorSettings = { ...data, ...update };
      await mutate(
        async () =>
          mutationFetcher<EditorSettings, EditorSettingsUpdate>(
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

export function EditorPage() {
  const { data, mutate, isLoading } = useSWR<EditorSettings>(ENDPOINT, fetcher, {
    revalidateOnFocus: false,
  });
  const update = usePatch(data, mutate);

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
        {/* ----- Tab / view defaults ----- */}

        <SettingsCard>
        <SettingRow
          title="Always focus new tabs"
          description="When you open a link in a new tab, switch to it immediately."
        >
          <ToggleSwitch
            checked={data.always_focus_new_tabs}
            ariaLabel="Always focus new tabs"
            onChange={(v) => void update({ always_focus_new_tabs: v })}
          />
        </SettingRow>

        <SettingRow
          title="Default view for new tabs"
          description="The default view that a new Markdown tab gets opened in."
        >
          <Dropdown<DefaultView>
            value={data.default_view_new_tabs}
            options={DEFAULT_VIEW_OPTIONS}
            ariaLabel="Default view for new tabs"
            onChange={(v) => void update({ default_view_new_tabs: v })}
          />
        </SettingRow>

        <SettingRow
          title="Default editing mode"
          description="The default editing mode a new tab will start with."
        >
          <Dropdown<DefaultEditingMode>
            value={data.default_editing_mode}
            options={EDITING_MODE_OPTIONS}
            ariaLabel="Default editing mode"
            onChange={(v) => void update({ default_editing_mode: v })}
          />
        </SettingRow>

        <SettingRow
          title="Show editing mode in status bar"
          description="Show the editing mode toggle in the status bar."
        >
          <ToggleSwitch
            checked={data.show_editing_mode_status_bar}
            ariaLabel="Show editing mode in status bar"
            onChange={(v) => void update({ show_editing_mode_status_bar: v })}
          />
        </SettingRow>
        </SettingsCard>

        {/* ----- Display ----- */}

        <SectionHeader>Display</SectionHeader>

        <SettingsCard>
        <SettingRow
          title="Readable line length"
          description="Limit maximum line length. Less content fits onscreen, but long blocks of text are more readable."
        >
          <ToggleSwitch
            checked={data.readable_line_length}
            ariaLabel="Readable line length"
            onChange={(v) => void update({ readable_line_length: v })}
          />
        </SettingRow>

        <SettingRow
          title="Strict line breaks"
          description="Markdown specs ignore single line breaks in reading view. Turn this off to make single line breaks visible."
        >
          <ToggleSwitch
            checked={data.strict_line_breaks}
            ariaLabel="Strict line breaks"
            onChange={(v) => void update({ strict_line_breaks: v })}
          />
        </SettingRow>

        <SettingRow
          title="Properties in document"
          description={`Choose how properties are displayed at the top of notes. Select "source" to show properties as raw YAML.`}
        >
          <Dropdown<PropertiesInDocument>
            value={data.properties_in_document}
            options={PROPERTIES_OPTIONS}
            ariaLabel="Properties in document"
            onChange={(v) => void update({ properties_in_document: v })}
          />
        </SettingRow>

        <SettingRow
          title="Fold heading"
          description="Lets you fold all content under a heading."
        >
          <ToggleSwitch
            checked={data.fold_heading}
            ariaLabel="Fold heading"
            onChange={(v) => void update({ fold_heading: v })}
          />
        </SettingRow>

        <SettingRow
          title="Fold indent"
          description="Lets you fold part of an indentation, such as lists."
        >
          <ToggleSwitch
            checked={data.fold_indent}
            ariaLabel="Fold indent"
            onChange={(v) => void update({ fold_indent: v })}
          />
        </SettingRow>

        <SettingRow title="Line numbers" description="Show line numbers in the gutter.">
          <ToggleSwitch
            checked={data.line_numbers}
            ariaLabel="Line numbers"
            onChange={(v) => void update({ line_numbers: v })}
          />
        </SettingRow>

        <SettingRow
          title="Indentation guides"
          description="Show vertical relationship lines between list items."
        >
          <ToggleSwitch
            checked={data.indentation_guides}
            ariaLabel="Indentation guides"
            onChange={(v) => void update({ indentation_guides: v })}
          />
        </SettingRow>

        <SettingRow
          title="Right-to-left (RTL)"
          description="Sets the default text direction of notes to right-to-left."
        >
          <ToggleSwitch
            checked={data.rtl}
            ariaLabel="Right-to-left"
            onChange={(v) => void update({ rtl: v })}
          />
        </SettingRow>
        </SettingsCard>

        {/* ----- Behavior ----- */}

        <SectionHeader>Behavior</SectionHeader>

        <SettingsCard>
        <SettingRow title="Spellcheck" description="Turn on the spellchecker.">
          <Cog className="w-[18px] h-[18px] text-obs-textMuted" strokeWidth={1.75} />
          <ToggleSwitch
            checked={data.spellcheck}
            ariaLabel="Spellcheck"
            onChange={(v) => void update({ spellcheck: v })}
            disabled
          />
        </SettingRow>

        <SettingRow
          title="Spellcheck languages"
          description="Choose the languages for the spellchecker to use."
        >
          <ChipPicker
            values={data.spellcheck_languages}
            options={SPELLCHECK_LANGUAGE_OPTIONS}
            ariaLabel="Spellcheck languages"
            onChange={(v) => void update({ spellcheck_languages: v })}
            disabled
          />
        </SettingRow>

        <SettingRow
          title="Auto-pair brackets"
          description="Pair brackets and quotes automatically."
        >
          <ToggleSwitch
            checked={data.auto_pair_brackets}
            ariaLabel="Auto-pair brackets"
            onChange={(v) => void update({ auto_pair_brackets: v })}
          />
        </SettingRow>

        <SettingRow
          title="Auto-pair Markdown syntax"
          description="Pair symbols automatically for bold, italic, code, and more."
        >
          <ToggleSwitch
            checked={data.auto_pair_markdown_syntax}
            ariaLabel="Auto-pair Markdown syntax"
            onChange={(v) => void update({ auto_pair_markdown_syntax: v })}
          />
        </SettingRow>

        <SettingRow
          title="Smart lists"
          description="Automatically set indentation and place list items correctly."
        >
          <ToggleSwitch
            checked={data.smart_lists}
            ariaLabel="Smart lists"
            onChange={(v) => void update({ smart_lists: v })}
          />
        </SettingRow>

        <SettingRow
          title="Indent using tabs"
          description={`Use tabs to indent by pressing the "Tab" key. Turn this off to indent using 4 spaces.`}
        >
          <ToggleSwitch
            checked={data.indent_using_tabs}
            ariaLabel="Indent using tabs"
            onChange={(v) => void update({ indent_using_tabs: v })}
          />
        </SettingRow>

        <SettingRow
          title="Indent visual width"
          description="Number of spaces a tab character will render as."
        >
          <SliderWithReset
            value={data.indent_visual_width}
            min={INDENT_WIDTH_MIN}
            max={INDENT_WIDTH_MAX}
            defaultValue={INDENT_WIDTH_DEFAULT}
            ariaLabel="Indent visual width"
            onChange={(v) => void update({ indent_visual_width: v })}
          />
        </SettingRow>
        </SettingsCard>

        {/* ----- Advanced ----- */}

        <SectionHeader>Advanced</SectionHeader>

        <SettingsCard>
        <SettingRow
          title="Convert pasted HTML to Markdown"
          description="Automatically convert HTML to Markdown when pasting and drag-and-drop from web pages. Use Ctrl/Cmd+Shift+V to paste HTML without converting."
        >
          <ToggleSwitch
            checked={data.convert_pasted_html}
            ariaLabel="Convert pasted HTML to Markdown"
            onChange={(v) => void update({ convert_pasted_html: v })}
          />
        </SettingRow>

        <SettingRow
          title="Vim key bindings"
          description="Use Vim key bindings when editing. (Coming soon — not yet implemented.)"
        >
          {/* Disabled until the Vim keymap layer ships. The persisted value is
              still rendered (`checked={data.vim_key_bindings}`) so any state
              set previously isn't silently dropped — just locked. */}
          <ToggleSwitch
            checked={data.vim_key_bindings}
            ariaLabel="Vim key bindings"
            onChange={() => undefined}
            disabled
          />
        </SettingRow>
        </SettingsCard>
      </div>
    </div>
  );
}
