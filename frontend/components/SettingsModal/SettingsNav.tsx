"use client";

import { OPTIONS_ITEMS, CORE_PLUGIN_ITEMS, type IconedItem } from "./navConfig";

// Nav entries that route to PlaceholderPage ("not yet implemented") and so
// are rendered visibly inactive — clicking them does nothing. Each entry
// stays in the catalog so the visual list still mirrors Obsidian's settings
// shell; remove the key here the same commit you wire the page up.
//
// `plugin-backlinks` was previously listed — now it has a real settings
// page (BacklinksPage) and is fully clickable.
const DISABLED_KEYS: ReadonlySet<string> = new Set([
  "keychain",
  "plugin-file-recovery",
  "plugin-note-composer",
]);

interface SettingsNavProps {
  activeKey: string;
  onSelect: (key: string) => void;
}

function NavRow({
  item,
  active,
  disabled,
  onClick,
}: {
  item: IconedItem;
  active: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const { Icon, label } = item;
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      aria-disabled={disabled || undefined}
      aria-current={active ? "page" : undefined}
      className={[
        "w-full flex items-center gap-2.5 px-3 h-[30px] rounded-md text-[13px] leading-normal text-left transition-colors",
        disabled
          ? "text-obs-textMuted cursor-not-allowed"
          : active
            ? "bg-white/[0.08] text-obs-textNormal cursor-pointer"
            : "text-obs-textMuted hover:bg-white/[0.04] hover:text-obs-textNormal cursor-pointer",
      ].join(" ")}
    >
      <Icon className="w-[15px] h-[15px] flex-shrink-0" strokeWidth={1.75} />
      <span className="truncate">{label}</span>
    </button>
  );
}

export function SettingsNav({ activeKey, onSelect }: SettingsNavProps) {
  return (
    <nav
      aria-label="Settings sections"
      className="w-[260px] flex-shrink-0 bg-obs-base05 overflow-y-auto py-2 [&::-webkit-scrollbar]:hidden [scrollbar-width:none]"
    >
      <div className="px-4 pt-2 pb-1 text-[11px] uppercase tracking-wide text-obs-textFaint font-medium">
        Options
      </div>
      <div className="px-1.5 flex flex-col gap-px">
        {OPTIONS_ITEMS.map((item) => (
          <NavRow
            key={item.key}
            item={item}
            active={activeKey === item.key}
            disabled={DISABLED_KEYS.has(item.key)}
            onClick={() => onSelect(item.key)}
          />
        ))}
      </div>

      <div className="px-4 pt-5 pb-1 text-[11px] uppercase tracking-wide text-obs-textFaint font-medium">
        Core plugins
      </div>
      <div className="px-1.5 flex flex-col gap-px">
        {CORE_PLUGIN_ITEMS.map((item) => (
          <NavRow
            key={item.key}
            item={item}
            active={activeKey === item.key}
            disabled={DISABLED_KEYS.has(item.key)}
            onClick={() => onSelect(item.key)}
          />
        ))}
      </div>
    </nav>
  );
}