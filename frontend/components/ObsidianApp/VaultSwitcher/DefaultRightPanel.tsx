"use client";

import { HelpCircle } from "lucide-react";

import { DISABLED_STYLE } from "@/lib/disabled";

import { ObsidianLogo } from "./ObsidianLogo";

interface DefaultRightPanelProps {
  onCreate: () => void;
}

// Default right-hand side of the manager modal: Obsidian logo, version, and
// three action rows. Only "Create new vault" is enabled in this PR; the
// other two are intentionally disabled.
export function DefaultRightPanel({ onCreate }: DefaultRightPanelProps) {
  return (
    <div className="flex flex-1 flex-col items-center px-12 py-6">
      <ObsidianLogo />
      <div className="mt-2 text-[28px] font-bold text-obs-textNormal">Obsidian</div>
      <div className="mt-1 text-[12px] text-obs-textFaint">Version 1.12.7</div>

      <div className="mt-6 w-full rounded-lg border border-white/10 bg-black/20 px-5 py-1">
        <ActionRow
          title="Create new vault"
          subtitle="Create a new Obsidian vault under a folder."
          button={
            <button
              type="button"
              onClick={onCreate}
              className="rounded-md bg-obs-accent px-3 py-1.5 text-[13px] font-medium text-white hover:bg-obs-accent/90"
            >
              Create
            </button>
          }
        />
        <Divider />
        <ActionRow
          title="Open folder as vault"
          subtitle="Choose an existing folder of Markdown files."
          button={
            <button
              type="button"
              disabled
              className={`${DISABLED_STYLE} rounded-md bg-white/[0.06] px-3 py-1.5 text-[13px] text-obs-textNormal`}
              aria-disabled="true"
            >
              Open
            </button>
          }
        />
        <Divider />
        <ActionRow
          title="Open vault from Obsidian Sync"
          subtitle="Set up a synced vault with existing remote vault."
          button={
            <button
              type="button"
              disabled
              className={`${DISABLED_STYLE} rounded-md bg-white/[0.06] px-3 py-1.5 text-[13px] text-obs-textNormal`}
              aria-disabled="true"
            >
              Sign in
            </button>
          }
        />
      </div>

      {/* Bottom row: help icon + language dropdown — cosmetic only. */}
      <div className="mt-4 flex w-full items-center gap-3">
        <button
          type="button"
          aria-label="Help"
          disabled
          className={`${DISABLED_STYLE} rounded p-1 text-obs-textFaint`}
        >
          <HelpCircle className="h-4 w-4" />
        </button>
        <select
          disabled
          className={`${DISABLED_STYLE} flex-1 rounded-md border border-white/10 bg-black/30 px-3 py-1.5 text-[13px] text-obs-textNormal`}
        >
          <option>English</option>
        </select>
      </div>
    </div>
  );
}

function ActionRow({
  title,
  subtitle,
  button,
}: {
  title: string;
  subtitle: string;
  button: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between py-3">
      <div>
        <div className="text-[14px] font-semibold text-obs-textNormal">{title}</div>
        <div className="mt-0.5 text-[12px] text-obs-textFaint">{subtitle}</div>
      </div>
      {button}
    </div>
  );
}

function Divider() {
  return <div className="border-t border-white/10" />;
}
