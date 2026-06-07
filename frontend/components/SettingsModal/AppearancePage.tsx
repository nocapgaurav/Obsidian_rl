"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FolderOpen } from "lucide-react";

import { mutationFetcher } from "@/lib/fetcher";
import { useAppearance } from "@/hooks/useAppearance";
import {
  ColorPicker,
  Dropdown,
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
  SettingRow,
  SettingsCard,
  SliderWithReset,
  ToggleSwitch,
} from "./Controls";
import type {
  AppearanceSettings,
  AppearanceUpdate,
  BaseColorScheme,
  WindowFrameStyle,
} from "./Types";

const ENDPOINT = "/api/settings/appearance";
const DEFAULT_ACCENT = "#7f6df2";

const BASE_SCHEME_OPTIONS: readonly BaseColorScheme[] = [
  "Dark",
  "Light",
  "Adapt to system",
];
const THEME_OPTIONS: readonly string[] = ["Default"];
const WINDOW_FRAME_OPTIONS: readonly WindowFrameStyle[] = [
  "Hidden (default)",
  "Native",
  "Native with window controls",
];

export function AppearancePage() {
  const { data, mutate, isLoading } = useAppearance();

  const update = useCallback(
    async (patch: AppearanceUpdate) => {
      if (!data) return;
      const optimistic: AppearanceSettings = { ...data, ...patch };
      await mutate(
        async () =>
          mutationFetcher<AppearanceSettings, AppearanceUpdate>(
            ENDPOINT,
            { arg: patch },
            "PATCH",
          ),
        { optimisticData: optimistic, revalidate: false, rollbackOnError: true },
      );
    },
    [data, mutate],
  );

  // Zoom uses a draft-then-commit pattern to keep the app stable during
  // slider drag. Live `onChange` events update only the local `draftZoom`
  // state — so the thumb position + "%" readout move smoothly while the
  // ACTUAL app zoom (which triggers layout reflows + dimension recompute
  // on the root div) stays parked. On `mouseup` / `keyup`, `onCommit`
  // fires: optimistic cache update so the consumer re-renders ONCE with
  // the final value, then a debounced PATCH for the network write.
  //
  // Without this split, dragging the slider thrashed the layout 60× per
  // second (each step reflowed `width`/`height` + repainted at a new
  // `zoom` factor) which produced visible flicker / "screen breaking".
  const [draftZoom, setDraftZoom] = useState<number>(data?.zoom_level ?? 100);
  // Re-sync the draft when the persisted value changes from outside this
  // component — e.g. on first SWR load, when the modal reopens, or when
  // a sibling tab updates the setting. Without this the slider would
  // stick on a stale draft after an external mutation.
  useEffect(() => {
    if (data?.zoom_level !== undefined) {
      setDraftZoom(data.zoom_level);
    }
  }, [data?.zoom_level]);
  const zoomDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (zoomDebounceRef.current) clearTimeout(zoomDebounceRef.current);
    };
  }, []);
  const commitZoom = useCallback(
    (next: number) => {
      if (!data) return;
      // Optimistic cache update — ONE re-render with the final value,
      // not 60 during the drag.
      void mutate({ ...data, zoom_level: next }, { revalidate: false });
      // Debounce the network PATCH so a quick reset-then-drag doesn't
      // race two writes against each other.
      if (zoomDebounceRef.current) clearTimeout(zoomDebounceRef.current);
      zoomDebounceRef.current = setTimeout(() => {
        void update({ zoom_level: next });
      }, 250);
    },
    [data, mutate, update],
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
        {/* ----- Top (functional) ----- */}

        <SettingsCard>
        <SettingRow
          title="Base color scheme"
          description="Choose Obsidian's default color scheme."
        >
          <Dropdown<BaseColorScheme>
            value={data.base_color_scheme}
            options={BASE_SCHEME_OPTIONS}
            ariaLabel="Base color scheme"
            onChange={(v) => void update({ base_color_scheme: v })}
          />
        </SettingRow>

        <SettingRow
          title="Accent color"
          description="Choose the accent color used throughout the app."
        >
          <ColorPicker
            value={data.accent_color}
            defaultValue={DEFAULT_ACCENT}
            ariaLabel="Accent color"
            onChange={(v) => void update({ accent_color: v })}
          />
        </SettingRow>

        <SettingRow
          title="Themes"
          description="Manage installed themes and browse community themes."
        >
          <FolderOpen
            className="w-[18px] h-[18px] text-obs-textMuted cursor-not-allowed"
            strokeWidth={1.75}
          />
          <Dropdown
            value={data.theme}
            options={THEME_OPTIONS}
            ariaLabel="Theme"
            onChange={() => undefined}
            disabled
          />
          <PrimaryButton disabled>Manage</PrimaryButton>
        </SettingRow>

        <div className="py-4 border-b border-white/[0.04] last:border-b-0">
          <div className="text-[14px] text-obs-textNormal">Current community themes</div>
          <div className="text-[12.5px] text-obs-textMuted mt-1">
            You currently have 0 themes installed.
          </div>
        </div>
        </SettingsCard>

        {/* ----- Interface (disabled) ----- */}

        <SectionHeader>Interface</SectionHeader>

        <SettingsCard>
        <SettingRow
          title="Inline title"
          description="Display the filename as an editable title inline with the file contents."
        >
          <ToggleSwitch
            checked={data.inline_title}
            ariaLabel="Inline title"
            onChange={(v) => void update({ inline_title: v })}
          />
        </SettingRow>

        <SettingRow
          title="Show tab title bar"
          description="Display the header at the top of every tab."
        >
          <ToggleSwitch
            checked={data.show_tab_title_bar}
            ariaLabel="Show tab title bar"
            onChange={(v) => void update({ show_tab_title_bar: v })}
          />
        </SettingRow>

        <SettingRow
          title="Show ribbon"
          description="Display vertical toolbar on the side of the window."
        >
          <ToggleSwitch
            checked={data.show_ribbon}
            ariaLabel="Show ribbon"
            onChange={(v) => void update({ show_ribbon: v })}
          />
        </SettingRow>

        <SettingRow
          title="Ribbon menu configuration"
          description="Configure what commands appear in the ribbon menu."
        >
          <SecondaryButton disabled>Manage</SecondaryButton>
        </SettingRow>
        </SettingsCard>

        {/* ----- Font (disabled) ----- */}

        <SectionHeader>Font</SectionHeader>

        <SettingsCard>
        <SettingRow title="Interface font" description="Set base font for all of Obsidian.">
          <SecondaryButton disabled>Manage</SecondaryButton>
        </SettingRow>

        <SettingRow title="Text font" description="Set font for editing and reading views.">
          <SecondaryButton disabled>Manage</SecondaryButton>
        </SettingRow>

        <SettingRow
          title="Monospace font"
          description="Set font for places like code blocks and frontmatter."
        >
          <SecondaryButton disabled>Manage</SecondaryButton>
        </SettingRow>

        <SettingRow
          title="Font size"
          description="Font size in pixels that affects editing and reading views."
        >
          <SliderWithReset
            value={data.font_size}
            min={10}
            max={24}
            defaultValue={16}
            ariaLabel="Font size"
            onChange={(v) => void update({ font_size: v })}
          />
        </SettingRow>

        <SettingRow
          title="Quick font size adjustment"
          description="Adjust the font size using Ctrl + Scroll, or using the trackpad pinch-zoom gesture."
        >
          <ToggleSwitch
            checked={data.quick_font_size_adjustment}
            ariaLabel="Quick font size adjustment"
            onChange={(v) => void update({ quick_font_size_adjustment: v })}
          />
        </SettingRow>
        </SettingsCard>

        {/* ----- Advanced (disabled) ----- */}

        <SectionHeader>Advanced</SectionHeader>

        <SettingsCard>
        <SettingRow title="Zoom level" description="Controls the overall zoom level of the app.">
          <SliderWithReset
            value={draftZoom}
            min={50}
            max={200}
            defaultValue={100}
            ariaLabel="Zoom level"
            valueLabel={`${draftZoom}%`}
            onChange={setDraftZoom}
            onCommit={commitZoom}
          />
        </SettingRow>

        <SettingRow
          title="Native menus"
          description="Menus throughout the app will match the operating system. They will not be affected by your theme."
        >
          <ToggleSwitch
            checked={data.native_menus}
            ariaLabel="Native menus"
            onChange={() => undefined}
            disabled
          />
        </SettingRow>

        <SettingRow
          title="Window frame style"
          description="Determines the styling of the title bar of Obsidian windows. Requires a full restart to take effect."
        >
          <Dropdown<WindowFrameStyle>
            value={data.window_frame_style}
            options={WINDOW_FRAME_OPTIONS}
            ariaLabel="Window frame style"
            onChange={() => undefined}
            disabled
          />
        </SettingRow>

        <SettingRow title="Custom app icon" description="Set a custom icon for the app">
          <SecondaryButton disabled>Choose</SecondaryButton>
        </SettingRow>

        <SettingRow
          title="Hardware acceleration"
          description={
            <>
              Turns on Hardware Acceleration, which uses your GPU to make Obsidian smoother.
              <br />
              <span className="text-obs-red">
                If you turn this off, app performance will be severely degraded.
              </span>
            </>
          }
        >
          <ToggleSwitch
            checked={data.hardware_acceleration}
            ariaLabel="Hardware acceleration"
            onChange={() => undefined}
            disabled
          />
        </SettingRow>

        <div className="py-4 border-b border-white/[0.04] last:border-b-0">
          <div className="text-[14px] text-obs-textNormal">CSS snippets</div>
          <div className="text-[12.5px] text-obs-textMuted mt-1">No CSS snippets found.</div>
        </div>
        </SettingsCard>
      </div>
    </div>
  );
}
