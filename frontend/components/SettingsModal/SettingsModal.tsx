"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { X } from "lucide-react";

import { fetcher } from "@/lib/fetcher";

import { AppearancePage } from "./AppearancePage";
import { BacklinksPage } from "./BacklinksPage";
import { CanvasPage } from "./CanvasPage";
import { CommandPalettePage } from "./CommandPalettePage";
import { CommunityPluginsPage } from "./CommunityPluginsPage";
import { CorePluginsPage } from "./CorePluginsPage";
import { DailyNotesPage } from "./DailyNotesPage";
import { EditorPage } from "./EditorPage";
import { FilesAndLinksPage } from "./FilesAndLinksPage";
import { GeneralPage } from "./GeneralPage";
import { HotkeysPage } from "./HotkeysPage";
import { PagePreviewPage } from "./PagePreviewPage";
import { PlaceholderPage } from "./PlaceholderPage";
import { QuickSwitcherPage } from "./QuickSwitcherPage";
import { SettingsNav } from "./SettingsNav";
import { SyncPage } from "./SyncPage";
import { TemplatesPage } from "./TemplatesPage";
import { labelFor } from "./navConfig";
import type { SettingsGeneral } from "./Types";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const [activeKey, setActiveKey] = useState<string>("general");
  const { data, mutate, isLoading } = useSWR<SettingsGeneral>(
    open ? "/api/settings/general" : null,
    fetcher,
    { revalidateOnFocus: false },
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onMouseDown={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      <div
        className="relative w-[1180px] max-w-[95vw] h-[820px] max-h-[92vh] flex gap-1 bg-obs-base00 rounded-lg shadow-2xl overflow-hidden border border-black/40"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <SettingsNav activeKey={activeKey} onSelect={setActiveKey} />

        <div className="flex-1 min-w-0 relative bg-obs-base10 flex flex-col">
          <button
            type="button"
            aria-label="Close settings"
            onClick={onClose}
            className="absolute top-3 right-3 z-10 w-8 h-8 flex items-center justify-center rounded text-obs-textMuted hover:text-obs-textNormal hover:bg-white/[0.067] cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>

          {activeKey === "general" ? (
            <GeneralPage data={data} mutate={mutate} isLoading={isLoading} />
          ) : activeKey === "editor" ? (
            <EditorPage />
          ) : activeKey === "files-and-links" ? (
            <FilesAndLinksPage />
          ) : activeKey === "appearance" ? (
            <AppearancePage />
          ) : activeKey === "hotkeys" ? (
            <HotkeysPage />
          ) : activeKey === "core-plugins" ? (
            <CorePluginsPage />
          ) : activeKey === "community-plugins" ? (
            <CommunityPluginsPage />
          ) : activeKey === "plugin-backlinks" ? (
            <BacklinksPage />
          ) : activeKey === "plugin-canvas" ? (
            <CanvasPage />
          ) : activeKey === "plugin-command-palette" ? (
            <CommandPalettePage />
          ) : activeKey === "plugin-daily-notes" ? (
            <DailyNotesPage />
          ) : activeKey === "plugin-page-preview" ? (
            <PagePreviewPage />
          ) : activeKey === "plugin-quick-switcher" ? (
            <QuickSwitcherPage />
          ) : activeKey === "plugin-sync" ? (
            <SyncPage />
          ) : activeKey === "plugin-templates" ? (
            <TemplatesPage />
          ) : (
            <PlaceholderPage title={labelFor(activeKey)} />
          )}
        </div>
      </div>
    </div>
  );
}