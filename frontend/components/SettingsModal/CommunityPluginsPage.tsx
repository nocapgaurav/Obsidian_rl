"use client";

import type { LucideIcon } from "lucide-react";
import { Bug, ClipboardList, GitFork, Users } from "lucide-react";

import { PrimaryButton, SettingsCard } from "./Controls";

interface SecurityPoint {
  Icon: LucideIcon;
  title: string;
  description: string;
}

const SECURITY_POINTS: readonly SecurityPoint[] = [
  {
    Icon: ClipboardList,
    title: "Initial code review",
    description:
      "Plugins in the official community directory undergo an initial code review by our team before they are listed.",
  },
  {
    Icon: GitFork,
    title: "Open source",
    description:
      "Most plugins are open source on GitHub, so you can inspect the code yourself.",
  },
  {
    Icon: Users,
    title: "Peer audit",
    description:
      "We have a large community of developers who watch out for each other.",
  },
  {
    Icon: Bug,
    title: "Report mechanism",
    description: "We follow up and remove faulty plugins upon user report.",
  },
];

export function CommunityPluginsPage() {
  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto px-8 pt-12 pb-10">
        <SettingsCard>
          <div className="py-6">
            <p className="text-[13.5px] text-obs-textNormal leading-relaxed">
              Community plugins, like any other software you install, could potentially cause
              data integrity and security issues.
            </p>
            <p className="text-[13.5px] text-obs-textNormal leading-relaxed mt-4">
              Plugin security is important to us. Here&rsquo;s what we do:
            </p>

            <ul className="mt-5 space-y-4">
              {SECURITY_POINTS.map(({ Icon, title, description }) => (
                <li key={title} className="flex items-start gap-3">
                  <Icon
                    className="w-[18px] h-[18px] mt-0.5 text-obs-textMuted flex-shrink-0"
                    strokeWidth={1.75}
                  />
                  <div className="min-w-0">
                    <div className="text-[13.5px] text-obs-textNormal">{title}</div>
                    <div className="text-[12.5px] text-obs-textMuted mt-0.5 leading-snug">
                      {description}
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            <p className="text-[13.5px] text-obs-textNormal leading-relaxed mt-6">
              Would you like to exit Restricted Mode to enable community plugins? We strongly
              recommend making backups of your data before doing so.
            </p>
          </div>
        </SettingsCard>

        <div className="mt-6">
          <PrimaryButton disabled>Turn on community plugins</PrimaryButton>
        </div>

        <span
          aria-disabled="true"
          className="inline-block mt-4 text-[13px] text-obs-accent/60 cursor-not-allowed select-none"
        >
          Learn more about plugin security
        </span>
      </div>
    </div>
  );
}
