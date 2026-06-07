"""Per-file grouped backlinks, outgoing links, and unlinked mentions.

Powers the upgraded Backlinks and Outgoing-Links right-sidebar panes:
- `backlinks_grouped`     — files that link TO the active note, with per-mention snippets
- `outgoing_grouped`      — files the active note links to, grouped with the mentions in the active body
- `backlinks_unlinked`    — files that mention the active note's name or aliases as plain text
- `outgoing_unlinked`     — text in the active note that matches another note's name or aliases but isn't linked
- `promote_mention`       — convert a plain-text unlinked mention into a real `[[wikilink]]`

The detection rules mirror Obsidian:
- Aliases (`aliases:` in frontmatter) count as valid mention targets.
- Plain-text matches inside `[[...]]`, `[...](...)`, fenced code blocks, or
  `#tag` tokens are NOT counted as unlinked — those positions are already
  consumed by other syntax.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Iterable
from urllib.parse import unquote

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.vault import VaultItem
from app.services.markdown_parser import (
    MDLINK_RE,
    TAG_RE,
    WIKILINK_RE,
    parse_aliases,
    split_frontmatter,
    strip_code_blocks,
)

# --------------------------------------------------------------------------- #
# Helpers                                                                     #
# --------------------------------------------------------------------------- #


def _line_for_offset(content: str, offset: int) -> int:
    """0-based line index of `offset` in `content`."""
    return content.count("\n", 0, offset)


def _snippet(content: str, start: int, end: int) -> str:
    """Single-line snippet containing the wikilink/match.

    Real Obsidian's "Linked mentions" panel shows the SINGLE LINE that the
    wikilink appears on — not a windowed character range. The previous
    implementation took ±60 chars and replaced newlines with spaces, which
    would bleed neighboring lines into the snippet and (in source notes
    longer than ~120 chars) make every mention look like a wall of text.
    Switching to line-bounded extraction matches Obsidian's UI exactly and
    keeps multi-line source notes readable.

    Returns the trimmed line containing `start`. If the match crosses a
    newline (rare — wikilinks don't span lines, but defensive), we still
    return just the line containing `start`.
    """
    line_start = content.rfind("\n", 0, start)
    line_start = 0 if line_start < 0 else line_start + 1
    line_end = content.find("\n", start)
    line_end = len(content) if line_end < 0 else line_end
    return content[line_start:line_end].strip()


def _paragraph(content: str, start: int) -> str:
    """Full paragraph containing the offset — used by the 'Show more context' toggle."""
    # Walk back to the previous blank line (or BOF).
    left = content.rfind("\n\n", 0, start)
    left = 0 if left < 0 else left + 2
    right = content.find("\n\n", start)
    right = len(content) if right < 0 else right
    return content[left:right].strip()


def _wikilink_target(match_text: str) -> str:
    """`[[Note|Alias]]` -> `Note`. `[[Note]]` -> `Note`."""
    inner = match_text[2:-2]
    if "|" in inner:
        inner = inner.split("|", 1)[0]
    return inner.strip()


def _mdlink_target_name(target: str) -> str | None:
    target = target.strip()
    if target.startswith("http://") or target.startswith("https://"):
        return None
    last = target.rsplit("/", 1)[-1]
    try:
        last = unquote(last)
    except Exception:  # noqa: BLE001 — URL-decode is best-effort
        pass
    if "." in last:
        last = last.rsplit(".", 1)[0]
    return last or None


def _build_excluded_ranges(content: str) -> list[tuple[int, int]]:
    """Return start/end offsets of every wikilink, mdlink, code fence, frontmatter
    block, and tag token.

    These ranges are off-limits for unlinked-mention detection — text inside them
    is already syntactically meaningful and shouldn't be flagged as "you could
    link this." Frontmatter values in particular are property data, not prose,
    so matching aliases against them produces noisy false positives.
    """
    ranges: list[tuple[int, int]] = []
    # Frontmatter block — anchored to the start of file.
    fm_match = re.match(r"^---\r?\n[\s\S]*?\r?\n---\r?\n?", content)
    if fm_match:
        ranges.append((fm_match.start(), fm_match.end()))
    for rx in (WIKILINK_RE, MDLINK_RE, TAG_RE):
        for m in rx.finditer(content):
            ranges.append((m.start(), m.end()))
    # Code fences (full multi-line blocks).
    for m in re.finditer(r"```[\s\S]*?```", content):
        ranges.append((m.start(), m.end()))
    # Inline code spans.
    for m in re.finditer(r"`[^`\n]+`", content):
        ranges.append((m.start(), m.end()))
    ranges.sort()
    return ranges


def _is_excluded(pos: int, ranges: list[tuple[int, int]]) -> bool:
    # Linear scan is fine for typical note sizes; ranges are pre-sorted so we
    # short-circuit as soon as we pass `pos`.
    for s, e in ranges:
        if pos < s:
            return False
        if s <= pos < e:
            return True
    return False


def _load_markdown_rows(db: Session, vault_id: int) -> list[VaultItem]:
    rows: Iterable[VaultItem] = db.execute(
        select(VaultItem).where(
            VaultItem.kind == "markdown",
            VaultItem.content.is_not(None),
            VaultItem.vault_id == vault_id,
        )
    ).scalars()
    return list(rows)


def _get_item(db: Session, vault_id: int, item_id: int) -> VaultItem | None:
    return db.execute(
        select(VaultItem).where(
            VaultItem.id == item_id,
            VaultItem.vault_id == vault_id,
        )
    ).scalar_one_or_none()


def _needles_for(item: VaultItem) -> list[str]:
    """Search needles for a note = its name plus every alias from frontmatter."""
    needles = [item.name]
    fm, _ = split_frontmatter(item.content or "")
    needles.extend(parse_aliases(fm))
    # De-dup while preserving order so the first-seen casing wins.
    seen: set[str] = set()
    unique: list[str] = []
    for n in needles:
        key = n.lower()
        if key in seen or not n:
            continue
        seen.add(key)
        unique.append(n)
    return unique


# --------------------------------------------------------------------------- #
# Linked mentions                                                             #
# --------------------------------------------------------------------------- #


def _find_linked_mentions(
    candidate_content: str,
    target_names_lower: set[str],
    target_paths: set[str],
) -> list[dict[str, Any]]:
    """Return mention dicts where a wikilink or markdown link points at the target."""
    mentions: list[dict[str, Any]] = []
    for m in WIKILINK_RE.finditer(candidate_content):
        target = _wikilink_target(m.group(0))
        if target.lower() in target_names_lower:
            mentions.append(_mention_at(candidate_content, m.start(), m.end()))
    for m in MDLINK_RE.finditer(candidate_content):
        name = _mdlink_target_name(m.group(2))
        if name is None:
            continue
        if name.lower() in target_names_lower or m.group(2) in target_paths:
            mentions.append(_mention_at(candidate_content, m.start(), m.end()))
    return mentions


def _mention_at(content: str, start: int, end: int) -> dict[str, Any]:
    return {
        "line": _line_for_offset(content, start),
        "snippet": _snippet(content, start, end),
        "context": _paragraph(content, start),
    }


def backlinks_grouped(
    db: Session, vault_id: int, item_id: int
) -> list[dict[str, Any]]:
    """Files that link TO `item_id`, grouped per file with mention details."""
    target = _get_item(db, vault_id, item_id)
    if target is None:
        return []
    needles = _needles_for(target)
    needles_lower = {n.lower() for n in needles}
    target_paths = {target.path}

    out: list[dict[str, Any]] = []
    for row in _load_markdown_rows(db, vault_id):
        if row.id == target.id:
            continue
        mentions = _find_linked_mentions(row.content or "", needles_lower, target_paths)
        if mentions:
            out.append({"item": row, "mentions": mentions})
    # Sort groups by file name for consistency; UI re-sorts if needed.
    out.sort(key=lambda g: g["item"].name.lower())
    return out


def outgoing_grouped(
    db: Session, vault_id: int, item_id: int
) -> list[dict[str, Any]]:
    """Items the active note links to, grouped by target with mentions in the active body."""
    active = _get_item(db, vault_id, item_id)
    if active is None or not active.content:
        return []

    # Build a name->item index for the vault so we resolve link targets.
    all_rows = _load_markdown_rows(db, vault_id)
    items_by_name: dict[str, VaultItem] = {r.name.lower(): r for r in all_rows}
    items_by_path: dict[str, VaultItem] = {r.path: r for r in all_rows}

    groups: dict[int, dict[str, Any]] = {}

    def _push(target: VaultItem, start: int, end: int) -> None:
        if target.id == active.id:
            return  # self-links don't belong in outgoing
        grp = groups.setdefault(target.id, {"item": target, "mentions": []})
        grp["mentions"].append(_mention_at(active.content or "", start, end))

    for m in WIKILINK_RE.finditer(active.content):
        target_name = _wikilink_target(m.group(0)).lower()
        target = items_by_name.get(target_name)
        if target:
            _push(target, m.start(), m.end())
    for m in MDLINK_RE.finditer(active.content):
        path = m.group(2)
        target = items_by_path.get(path)
        if target is None:
            name = _mdlink_target_name(path)
            if name:
                target = items_by_name.get(name.lower())
        if target:
            _push(target, m.start(), m.end())

    out = list(groups.values())
    out.sort(key=lambda g: g["item"].name.lower())
    return out


# --------------------------------------------------------------------------- #
# Unlinked mentions                                                           #
# --------------------------------------------------------------------------- #


def _word_boundary_pattern(needle: str) -> re.Pattern[str]:
    """Word-boundary-anchored, case-insensitive regex for a multi-word needle."""
    # `re.escape` handles whitespace, parens, etc. Word boundaries on both ends
    # avoid matching "foo" inside "foobar".
    return re.compile(rf"(?<![\w]){re.escape(needle)}(?![\w])", re.IGNORECASE)


def _find_unlinked_in(
    content: str,
    needles: list[str],
    excluded: list[tuple[int, int]],
) -> list[dict[str, Any]]:
    mentions: list[dict[str, Any]] = []
    seen_offsets: set[int] = set()
    for needle in needles:
        if not needle.strip():
            continue
        for m in _word_boundary_pattern(needle).finditer(content):
            if _is_excluded(m.start(), excluded):
                continue
            if m.start() in seen_offsets:
                continue
            seen_offsets.add(m.start())
            mentions.append(_mention_at(content, m.start(), m.end()))
    mentions.sort(key=lambda x: x["line"])
    return mentions


def backlinks_unlinked(
    db: Session, vault_id: int, item_id: int
) -> list[dict[str, Any]]:
    """Other notes that mention `item_id`'s name or aliases as plain text."""
    target = _get_item(db, vault_id, item_id)
    if target is None:
        return []
    needles = _needles_for(target)
    if not needles:
        return []

    out: list[dict[str, Any]] = []
    for row in _load_markdown_rows(db, vault_id):
        if row.id == target.id or not row.content:
            continue
        excluded = _build_excluded_ranges(row.content)
        mentions = _find_unlinked_in(row.content, needles, excluded)
        if mentions:
            out.append({"item": row, "mentions": mentions})
    out.sort(key=lambda g: g["item"].name.lower())
    return out


# --------------------------------------------------------------------------- #
# Promote an unlinked mention into a wikilink                                 #
# --------------------------------------------------------------------------- #


def promote_mention(
    db: Session,
    vault_id: int,
    source_id: int,
    target_id: int,
    line: int,
) -> dict[str, Any] | None:
    """Convert the first plain-text occurrence of `target`'s name or aliases on
    `line` of `source`'s content into `[[target.name]]` (or `[[target.name|alias]]`
    when the matched text differs from the canonical name).

    Returns a summary dict on success, or `None` when no eligible match is
    found (e.g. the source content has since changed, or the line is empty).
    """
    source = _get_item(db, vault_id, source_id)
    target = _get_item(db, vault_id, target_id)
    if source is None or target is None or not source.content:
        return None

    needles = _needles_for(target)
    excluded = _build_excluded_ranges(source.content)

    lines = source.content.split("\n")
    if line < 0 or line >= len(lines):
        return None

    line_text = lines[line]
    # Absolute offset of this line's first char in the full content. We need
    # this to consult `excluded`, which is computed on the full content.
    line_start = sum(len(l) + 1 for l in lines[:line])

    # Prefer the longest needle so multi-word aliases beat single-word names.
    for needle in sorted(needles, key=len, reverse=True):
        if not needle.strip():
            continue
        for m in _word_boundary_pattern(needle).finditer(line_text):
            abs_pos = line_start + m.start()
            if _is_excluded(abs_pos, excluded):
                continue
            matched = line_text[m.start() : m.end()]
            if matched.lower() == target.name.lower():
                replacement = f"[[{target.name}]]"
            else:
                # Preserve the displayed text via alias syntax.
                replacement = f"[[{target.name}|{matched}]]"
            lines[line] = line_text[: m.start()] + replacement + line_text[m.end() :]
            source.content = "\n".join(lines)
            source.updated_at = datetime.utcnow()
            db.commit()
            return {
                "source_id": source.id,
                "target_id": target.id,
                "line": line,
                "replaced": matched,
                "with": replacement,
            }

    return None


def outgoing_unlinked(
    db: Session, vault_id: int, item_id: int
) -> list[dict[str, Any]]:
    """Text in the active note that names another vault item but isn't linked yet."""
    active = _get_item(db, vault_id, item_id)
    if active is None or not active.content:
        return []

    excluded = _build_excluded_ranges(active.content)

    # Build name→item and gather aliases for every other vault item so we know
    # which strings to scan for.
    other_rows = [
        r
        for r in _load_markdown_rows(db, vault_id)
        if r.id != active.id and r.content is not None
    ]

    # Use the strip_code_blocks helper for the active note so #tag-looking
    # text inside fences doesn't interfere with name matching either.
    scan_target = strip_code_blocks(active.content)

    groups: dict[int, dict[str, Any]] = {}
    for r in other_rows:
        needles = _needles_for(r)
        for needle in needles:
            if not needle.strip():
                continue
            for m in _word_boundary_pattern(needle).finditer(scan_target):
                if _is_excluded(m.start(), excluded):
                    continue
                grp = groups.setdefault(r.id, {"item": r, "mentions": []})
                grp["mentions"].append(_mention_at(active.content, m.start(), m.end()))
                # One needle is enough — don't double-count if multiple
                # aliases match the same offset.
                break

    out = list(groups.values())
    out.sort(key=lambda g: g["item"].name.lower())
    return out
