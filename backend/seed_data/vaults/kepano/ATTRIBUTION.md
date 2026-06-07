# Attribution

This vault is bundled as seed data for `rl_obsidian` and is sourced from:

- **Project:** kepano-obsidian
- **Author:** Steph Ango (@kepano)
- **Upstream:** https://github.com/kepano/kepano-obsidian
- **License:** MIT (see `LICENSE` in this folder)

We use it as a demo/seed dataset so first-launch users see a populated vault
with realistic notes, folders, wikilinks, and frontmatter. All credit for the
content goes to the original author.

## What we changed

- Removed the `.git/`, `.obsidian/`, and `.gitignore` from the upstream copy.
- No other modifications to the markdown / `.base` / attachment content.

## What we skip during seeding

- The `Attachments/` folder is shipped on disk for future use but is **not**
  loaded into the database — our backend has no attachment serving subsystem
  yet. Notes that reference the image will render as broken embeds, which
  matches Obsidian's behavior when an attachment is missing.
