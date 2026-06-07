"use client";

import { useMemo, useState } from "react";
import { Cog, Plus, Search } from "lucide-react";

import { SettingRow, SettingsCard, ToggleSwitch } from "./Controls";

/**
 * Static plugin list. None of the toggles / gear / + buttons can be activated
 * from the UI (per spec), so the values are display-only — no backend needed.
 * If you want to persist user changes later, swap this for a SWR call to a new
 * `/api/settings/core-plugins` endpoint; the rendering doesn't care where
 * `enabled`/`has_settings`/`has_add` come from.
 */
interface Plugin {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  has_settings: boolean; // gear icon when enabled
  has_add: boolean; // + (ribbon-pin) icon when enabled
}

const PLUGINS: readonly Plugin[] = [
  {
    id: "audio-recorder",
    name: "Audio recorder",
    description: "Record audio notes and save them as attachments.",
    enabled: false,
    has_settings: false,
    has_add: false,
  },
  {
    id: "backlinks",
    name: "Backlinks",
    description:
      "Show links from other files to the current file. Backlinks can be shown in a separate view or at the bottom of the note.",
    enabled: true,
    has_settings: true,
    has_add: true,
  },
  {
    id: "bases",
    name: "Bases",
    description:
      "Create custom views that let you edit, sort, and filter files using their properties.",
    enabled: true,
    has_settings: false,
    has_add: true,
  },
  {
    id: "bookmarks",
    name: "Bookmarks",
    description: "Save shortcuts to files, searches, headings, and graphs.",
    enabled: true,
    has_settings: false,
    has_add: true,
  },
  {
    id: "canvas",
    name: "Canvas",
    description: "Arrange and connect notes on an infinite canvas.",
    enabled: true,
    has_settings: true,
    has_add: true,
  },
  {
    id: "command-palette",
    name: "Command palette",
    description: "Use Cmd/Ctrl+P and begin typing to invoke a command.",
    enabled: true,
    has_settings: true,
    has_add: true,
  },
  {
    id: "daily-notes",
    name: "Daily notes",
    description: "Create or open today's daily note.",
    enabled: true,
    has_settings: true,
    has_add: true,
  },
  {
    id: "file-recovery",
    name: "File recovery",
    description:
      "Restore recent snapshots to recover from accidental data loss. Snapshots are only saved for Markdown files.",
    enabled: true,
    has_settings: true,
    has_add: true,
  },
  {
    id: "files",
    name: "Files",
    description: "Browse the files and folders in your vault.",
    enabled: true,
    has_settings: false,
    has_add: true,
  },
  {
    id: "footnotes-view",
    name: "Footnotes view",
    description: "Show a list of footnotes from the current note.",
    enabled: false,
    has_settings: false,
    has_add: false,
  },
  {
    id: "format-converter",
    name: "Format converter",
    description: "Convert Markdown from other apps to Obsidian format.",
    enabled: false,
    has_settings: false,
    has_add: false,
  },
  {
    id: "graph-view",
    name: "Graph view",
    description: "Visualize the relationships between your notes.",
    enabled: true,
    has_settings: false,
    has_add: true,
  },
  {
    id: "note-composer",
    name: "Note composer",
    description: "Merge two notes or split one into two.",
    enabled: true,
    has_settings: true,
    has_add: true,
  },
  {
    id: "outgoing-links",
    name: "Outgoing links",
    description:
      "Show outgoing links and detect unlinked mentions of other notes in the current note.",
    enabled: true,
    has_settings: false,
    has_add: false,
  },
  {
    id: "outline",
    name: "Outline",
    description: "Show the table of contents for the current note.",
    enabled: true,
    has_settings: false,
    has_add: true,
  },
  {
    id: "page-preview",
    name: "Page preview",
    description:
      "Hover an internal link to preview its content. In editor mode, press Ctrl/Cmd while hovering.",
    enabled: true,
    has_settings: true,
    has_add: true,
  },
  {
    id: "properties-view",
    name: "Properties view",
    description: "Show the metadata for your files in the sidebar.",
    enabled: true,
    has_settings: false,
    has_add: true,
  },
  {
    id: "publish",
    name: "Publish",
    description: "Host your notes online as a website, wiki or documentation.",
    enabled: false,
    has_settings: false,
    has_add: false,
  },
  {
    id: "quick-switcher",
    name: "Quick switcher",
    description: "Jump to other files with your keyboard.",
    enabled: true,
    has_settings: true,
    has_add: true,
  },
  {
    id: "random-note",
    name: "Random note",
    description: "Open a random note to rediscover or review.",
    enabled: false,
    has_settings: false,
    has_add: false,
  },
  {
    id: "search",
    name: "Search",
    description: "Search for a keyword in all the notes.",
    enabled: true,
    has_settings: false,
    has_add: true,
  },
  {
    id: "slash-commands",
    name: "Slash commands",
    description: "Trigger commands in the editor by using the forward slash key.",
    enabled: false,
    has_settings: false,
    has_add: false,
  },
  {
    id: "slides",
    name: "Slides",
    description: 'Create a presentation by using "---" to separate slides.',
    enabled: false,
    has_settings: false,
    has_add: false,
  },
  {
    id: "sync",
    name: "Sync",
    description: "Synchronize your files through Obsidian Sync.",
    enabled: true,
    has_settings: true,
    has_add: true,
  },
  {
    id: "tags-view",
    name: "Tags view",
    description: "Show a list of all tags and their number of occurrences.",
    enabled: true,
    has_settings: false,
    has_add: true,
  },
  {
    id: "templates",
    name: "Templates",
    description: "Insert template content from a folder of template files.",
    enabled: true,
    has_settings: true,
    has_add: true,
  },
  {
    id: "unique-note-creator",
    name: "Unique note creator",
    description:
      "Create notes with unique timestamp prefixes, for workflows like zettelkasten or slip box.",
    enabled: false,
    has_settings: false,
    has_add: false,
  },
  {
    id: "web-viewer",
    name: "Web viewer",
    description: "Open external links to web pages inside Obsidian.",
    enabled: false,
    has_settings: false,
    has_add: false,
  },
  {
    id: "word-count",
    name: "Word count",
    description: "Show word count in the status bar.",
    enabled: true,
    has_settings: false,
    has_add: false,
  },
  {
    id: "workspaces",
    name: "Workspaces",
    description: "Save and load workspace layouts.",
    enabled: false,
    has_settings: false,
    has_add: false,
  },
];

function IconBtn({
  Icon,
  ariaLabel,
}: {
  Icon: typeof Cog;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-disabled
      className="w-7 h-7 flex items-center justify-center rounded text-obs-textFaint cursor-not-allowed"
    >
      <Icon className="w-[15px] h-[15px]" strokeWidth={1.75} />
    </button>
  );
}

export function CorePluginsPage() {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return PLUGINS;
    return PLUGINS.filter(
      (p) =>
        p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q),
    );
  }, [query]);

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto px-8 pt-12 pb-10">
        <SettingsCard>
          <div className="py-3">
            <div className="relative">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-obs-textFaint"
                strokeWidth={1.75}
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search plugins..."
                aria-label="Search plugins"
                className="w-full h-[42px] pl-10 pr-3 rounded-md bg-obs-base00 text-obs-textNormal text-[13.5px] border-[1.5px] border-obs-base50 outline-none focus:border-obs-textMuted"
              />
            </div>
          </div>
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-obs-textFaint text-[13px]">
              No plugins match &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filtered.map((plugin) => (
              <SettingRow
                key={plugin.id}
                title={plugin.name}
                description={plugin.description}
              >
                {plugin.enabled && plugin.has_settings ? (
                  <IconBtn Icon={Cog} ariaLabel={`${plugin.name} settings`} />
                ) : null}
                {plugin.enabled && plugin.has_add ? (
                  <IconBtn Icon={Plus} ariaLabel={`Add ${plugin.name} to ribbon`} />
                ) : null}
                <ToggleSwitch
                  checked={plugin.enabled}
                  ariaLabel={`Toggle ${plugin.name}`}
                  onChange={() => undefined}
                  disabled
                />
              </SettingRow>
            ))
          )}
        </SettingsCard>
      </div>
    </div>
  );
}
