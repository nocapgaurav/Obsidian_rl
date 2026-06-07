"use client";

import { SecondaryButton, SettingRow, SettingsCard } from "./Controls";

export function SyncPage() {
  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto px-8 pt-12 pb-10">
        <SettingsCard>
          <SettingRow
            title="Remote vault"
            description="Currently not connected to any remote vault."
          >
            <SecondaryButton disabled>Choose</SecondaryButton>
          </SettingRow>
        </SettingsCard>
      </div>
    </div>
  );
}
