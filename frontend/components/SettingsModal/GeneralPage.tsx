"use client";

import { useCallback, useEffect, useRef } from "react";
import type { KeyedMutator } from "swr";
import { Timer } from "lucide-react";

import { mutationFetcher } from "@/lib/fetcher";
import { DISABLED_BUTTON_STYLE } from "@/lib/disabled";
import {
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
  SettingRow,
  SettingsCard,
  ToggleSwitch,
} from "./Controls";
import type { SettingsGeneral, SettingsGeneralUpdate } from "./Types";

const LANGUAGES = [
  "English",
  "Español",
  "Deutsch",
  "Français",
  "Italiano",
  "日本語",
  "한국어",
  "中文",
  "Português",
  "हिन्दी",
] as const;

interface GeneralPageProps {
  data: SettingsGeneral | undefined;
  mutate: KeyedMutator<SettingsGeneral>;
  isLoading: boolean;
}

export function GeneralPage({ data, mutate, isLoading }: GeneralPageProps) {
  const initialLanguageRef = useRef<string | null>(null);

  useEffect(() => {
    if (data && initialLanguageRef.current === null) {
      initialLanguageRef.current = data.language;
    }
  }, [data]);

  const languageChanged =
    !!data &&
    initialLanguageRef.current !== null &&
    data.language !== initialLanguageRef.current;

  const patch = useCallback(
    async (update: SettingsGeneralUpdate) => {
      if (!data) return;
      const optimistic: SettingsGeneral = {
        ...data,
        ...("auto_updates_enabled" in update
          ? { auto_updates_enabled: update.auto_updates_enabled as boolean }
          : {}),
        ...("language" in update ? { language: update.language as string } : {}),
        ...("name" in update || "email" in update
          ? {
              account: {
                name: update.name ?? data.account.name,
                email: update.email ?? data.account.email,
              },
            }
          : {}),
        ...("skip_delete_confirm" in update
          ? { skip_delete_confirm: update.skip_delete_confirm as boolean }
          : {}),
      };
      await mutate(
        async () => {
          const updated = await mutationFetcher<SettingsGeneral, SettingsGeneralUpdate>(
            "/api/settings/general",
            { arg: update },
            "PATCH",
          );
          return updated;
        },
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

  const { app, auto_updates_enabled, language, account, license } = data;

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto px-8 pt-6 pb-10">
        <SettingsCard>
        <SettingRow
          title={`Version ${app.version}`}
          description={
            <div className="space-y-1">
              <div>Installer version: {app.installer_version}</div>
              <span
                aria-disabled="true"
                className="text-obs-accent/60 cursor-not-allowed select-none"
              >
                Read the changelog.
              </span>
            </div>
          }
        >
          <PrimaryButton disabled>Check for updates</PrimaryButton>
        </SettingRow>

        <SettingRow
          title="Automatic updates"
          description="Turn this off to prevent the app from checking for updates."
        >
          <ToggleSwitch
            checked={auto_updates_enabled}
            ariaLabel="Toggle automatic updates"
            onChange={(next) => void patch({ auto_updates_enabled: next })}
          />
        </SettingRow>

        <SettingRow
          title="Language"
          description={
            <div className="space-y-1">
              <div>Change the display language.</div>
              <span
                aria-disabled="true"
                className="text-obs-accent/60 cursor-not-allowed select-none"
              >
                Learn how to add a new language to Obsidian.
              </span>
            </div>
          }
        >
          {languageChanged ? (
            <PrimaryButton disabled>Relaunch</PrimaryButton>
          ) : null}
          <select
            value="English"
            onChange={() => {
              // Stubbed — only English is available. Drop `disabled` +
              // restore the patch handler when more locales ship.
            }}
            disabled
            className={`h-[30px] px-2.5 pr-8 rounded-md bg-obs-base30 text-obs-textNormal text-[13px] border border-white/[0.06] outline-none ${DISABLED_BUTTON_STYLE}`}
            aria-label="Display language"
          >
            <option value="English" className="bg-obs-base20">
              English
            </option>
          </select>
        </SettingRow>

        <SettingRow
          title="Help"
          description="Learn how to use Obsidian and get help from the community."
        >
          <SecondaryButton disabled>Open</SecondaryButton>
        </SettingRow>
        </SettingsCard>

        <SectionHeader>Account</SectionHeader>

        <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-5 py-4 mt-2 flex items-center gap-4">
          <div className="flex-1 min-w-0">
            <div className="text-[14px] text-obs-textNormal">Your account</div>
            <div className="text-[12.5px] text-obs-textMuted mt-1">
              You&rsquo;re currently signed in as {account.name} ({account.email}).
            </div>
          </div>
          <SecondaryButton disabled>Manage</SecondaryButton>
          <SecondaryButton disabled>Log out</SecondaryButton>
        </div>

        <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-5 py-4 mt-3 flex items-start gap-4">
          <div className="flex-1 min-w-0">
            <div className="text-[14px] text-obs-textNormal">Catalyst license</div>
            <div className="text-[12.5px] text-obs-textMuted mt-1 leading-snug">
              {license.has_catalyst
                ? "You have an active Catalyst license. Thanks for supporting Obsidian!"
                : "You don't have a Catalyst license. Catalyst is a one-time donation that helps Obsidian remain 100% user-supported and gives you early access to new features."}
              <br />
              <span
                aria-disabled="true"
                className="text-obs-accent/60 cursor-not-allowed select-none"
              >
                Learn more
              </span>
            </div>
          </div>
          <PrimaryButton disabled>Purchase</PrimaryButton>
        </div>

        <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-5 py-4 mt-3 flex items-start gap-4">
          <div className="flex-1 min-w-0">
            <div className="text-[14px] text-obs-textNormal">Commercial license</div>
            <div className="text-[12.5px] text-obs-textMuted mt-1 leading-snug">
              Help keep Obsidian 100% user-supported.
              <br />
              <span
                aria-disabled="true"
                className="text-obs-accent/60 cursor-not-allowed select-none"
              >
                Learn more
              </span>
            </div>
          </div>
          <SecondaryButton disabled>Activate</SecondaryButton>
          <PrimaryButton disabled>Purchase</PrimaryButton>
        </div>

        <SectionHeader>Advanced</SectionHeader>

        <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] mt-2 overflow-hidden">
          <div className="flex items-start gap-6 px-5 py-4 border-b border-white/[0.06]">
            <div className="flex-1 min-w-0">
              <div className="text-[14px] text-obs-textNormal">
                Notify if startup takes longer than expected
              </div>
              <div className="text-[12.5px] text-obs-textMuted mt-1 leading-snug">
                Diagnose issues with your app by seeing what is causing the app to load slowly.
              </div>
            </div>
            <div className="flex-shrink-0 flex items-center gap-2">
              <Timer className="w-[18px] h-[18px] text-obs-textMuted" strokeWidth={1.75} />
              <ToggleSwitch
                checked={false}
                ariaLabel="Notify if startup takes longer than expected"
                onChange={() => undefined}
                disabled
              />
            </div>
          </div>

          <div className="flex items-start gap-6 px-5 py-4">
            <div className="flex-1 min-w-0">
              <div className="text-[14px] text-obs-textNormal">Command line interface</div>
              <div className="text-[12.5px] text-obs-textMuted mt-1 leading-snug">
                Allow interactions with Obsidian from the command line.
              </div>
            </div>
            <div className="flex-shrink-0 flex items-center gap-2">
              <ToggleSwitch
                checked={false}
                ariaLabel="Command line interface"
                onChange={() => undefined}
                disabled
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}