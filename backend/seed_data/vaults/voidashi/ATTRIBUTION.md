# Attribution

This vault is bundled as seed data for `rl_obsidian` and is sourced from:

- **Project:** obsidian-vault-template
- **Author:** voidashi (jeff)
- **Upstream:** https://github.com/voidashi/obsidian-vault-template
- **License:** MIT (see `LICENSE` in this folder)

We use it as a secondary demo vault — a PARA-style starter with `00 - Dashboard`,
`01 - Personal`, `02 - Knowledge`, `03 - Projects`, `04 - References`, `99 - Meta`
folders. It complements the primary `kepano` vault by demonstrating a
different organizational style. All credit goes to the original author.

## What we changed

- Removed the `.git/`, `.obsidian/`, `.gitignore`, and stray `.gitkeep` files.
- Renamed the two populated top-level folders so the visible numbering reads
  `01`, `02`, `03` instead of the upstream `00`, `02`, `99`:
  - `00 - Dashboard` → `01 - Dashboard`
  - `99 - Meta` → `03 - Meta`
- Removed empty placeholder folders from the upstream scaffold so the
  on-disk vault is portable as-is into a real Obsidian client without
  ghost folders. Removed:
  - `01 - Personal/` (and subfolders Daily, Fleeting, Health, Plans, Reflections)
  - `03 - Projects/` (and Project1, Project2, Project3)
  - `04 - References/` (and Articles, Books, Courses, Tutorials)
  - Empty subfolders under `02 - Knowledge/`: Health, History, Literature, Philosophy
- No modifications to the markdown content of individual notes.

## Known visual limitations in our clone

- Callouts (`> [!quote]`, `> [!warning]`, `> [!info]`) render as plain
  blockquotes — the colored card UI isn't wired up yet.
- Templater placeholders (`{{date}}`, `{{title}}`) render as literal text in
  the `(TEMPLATE) *.md` files; the Templates plugin's runtime expansion isn't
  implemented.
- The 3 small `dataviewjs` blocks (in HOME.md and a couple of others) render
  as code fences since we don't ship a Dataview equivalent.
