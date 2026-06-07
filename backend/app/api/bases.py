"""Bases query endpoint.

Evaluates a normalized predicate tree (sent by the frontend after parsing a
`.base` file's YAML config) against vault items' YAML frontmatter and returns
matching rows. Implements a minimal subset of Obsidian's Bases query grammar
sufficient for kepano's vault.
"""

from __future__ import annotations

import re
from typing import Any

import yaml
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_active_vault_id, get_db
from app.models.vault import VaultItem
from app.schemas.bases import (
    BasesQueryRequest,
    BasesQueryResponse,
    BasesResult,
)
from app.schemas.vault import VaultItemSchema

router = APIRouter(tags=["bases"])

# Match a leading `---\n...\n---` YAML frontmatter block. Permissive about
# trailing whitespace/newlines so it covers both LF and CRLF files.
_FRONTMATTER_RE = re.compile(r"^---\r?\n([\s\S]*?)\r?\n---\r?\n?")

# Markdown body regexes used by `_file_meta`. Kept in this module so the
# bases route has no cross-module coupling on vault.py's link extractor.
# `![[X]]` and `![[X|alias]]` / `![[X#h]]` — heading/block refs trimmed.
_EMBED_RE = re.compile(r"!\[\[([^\]|#^]+)")
# `[[X]]` (NOT preceded by `!`, which is an embed) — same trim rules.
_WIKILINK_RE = re.compile(r"(?<!\!)\[\[([^\]|#^]+)")
# Inline `#tag` tokens; must not match `# heading` (heading needs a space).
_TAG_RE = re.compile(r"(?<![\w/])#([A-Za-z][\w\-/]*)")


def _all_indices(haystack: str, needle: str) -> list[int]:
    """All start indices of `needle` in `haystack`. Used by the
    `file_links_to` evaluator to disambiguate `[[Target]]` from
    `[[Target Things]]` — we need each match's position to look at the
    character that follows the target name."""
    if not needle:
        return []
    out: list[int] = []
    start = 0
    while True:
        i = haystack.find(needle, start)
        if i < 0:
            return out
        out.append(i)
        start = i + 1


def _parse_frontmatter(content: str | None) -> dict[str, Any]:
    if not content:
        return {}
    m = _FRONTMATTER_RE.match(content)
    if not m:
        return {}
    try:
        parsed = yaml.safe_load(m.group(1))
    except yaml.YAMLError:
        return {}
    return parsed if isinstance(parsed, dict) else {}


def _stringify(value: Any) -> str:
    """For `contains` checks we coerce to string. Lists join with newlines so
    `categories.contains("Trips")` matches `categories: [[[Trips]], [[Travel]]]`.
    """
    if isinstance(value, list):
        return "\n".join(_stringify(v) for v in value)
    return str(value)


def _value_equals(actual: Any, expected: Any) -> bool:
    # Lists: equality holds if `expected` appears anywhere in the list (this
    # is the convention Obsidian Bases uses for tag-style equality).
    if isinstance(actual, list):
        return any(_value_equals(v, expected) for v in actual)
    return _stringify(actual) == _stringify(expected)


def _evaluate(predicate: Any, item: VaultItem, props: dict[str, Any]) -> bool:
    kind = predicate.kind
    if kind == "and":
        return all(_evaluate(c, item, props) for c in predicate.clauses)
    if kind == "or":
        return any(_evaluate(c, item, props) for c in predicate.clauses)
    if kind == "not":
        return not _evaluate(predicate.clause, item, props)
    if kind == "file_path_contains":
        return predicate.value in item.path
    if kind == "file_name_contains":
        return predicate.value in item.name
    if kind == "file_links_to":
        # Scan the file's body for any of the link shapes that resolve to
        # `target`. We accept wikilink (`[[Target]]`, `[[Target|alt]]`,
        # `[[Target#section]]`, embed `![[Target]]`) and markdown link
        # forms (`[label](Target.md)`). Substring tests are good enough —
        # the strings aren't ambiguous and this runs once per row.
        target = predicate.target
        body = item.content or ""
        if not body:
            return False
        # Wikilink: matches `[[Target]]`, `[[Target|alt]]`, `[[Target#h]]`,
        # `[[Target.md]]`. Embed form `![[...]]` is also covered since the
        # `[[` substring still occurs.
        wiki_open = f"[[{target}"
        if wiki_open in body:
            # Confirm it's a real `[[Target]]` boundary — next char must be
            # `]`, `|`, `#`, `.` (extension) so we don't falsely match
            # `[[Target Things]]`.
            for idx in _all_indices(body, wiki_open):
                tail = body[idx + len(wiki_open) : idx + len(wiki_open) + 1]
                if tail in {"]", "|", "#", "."}:
                    return True
        # Markdown link form: `](Target.md)` is the canonical shape our
        # editor emits when wikilinks are disabled. Match by substring.
        if f"]({target}.md)" in body or f"]({target}.canvas)" in body:
            return True
        if f"]({target}.base)" in body:
            return True
        return False
    if kind == "property_equals":
        return predicate.key in props and _value_equals(props[predicate.key], predicate.value)
    if kind == "property_contains":
        if predicate.key not in props:
            return False
        return _stringify(predicate.value) in _stringify(props[predicate.key])
    # Unknown kinds (Pydantic should have rejected these): exclude.
    return False


def _outgoing_names(content: str) -> set[str]:
    """All wikilink / embed targets in one piece of markdown, bare names
    (no heading / block / alias). Used for both the per-row `file.links`
    column and to build the vault-wide backlinks reverse index."""
    out: set[str] = set()
    for m in _EMBED_RE.finditer(content):
        n = m.group(1).strip()
        if n:
            out.add(n)
    for m in _WIKILINK_RE.finditer(content):
        n = m.group(1).strip()
        if n:
            out.add(n)
    return out


def _file_meta(item: VaultItem, backlinks: list[str]) -> dict[str, Any]:
    """Per-row aggregates over the markdown body. Powers sort / group by
    `file.embeds` / `file.links` / `file.tags` / `file.size` /
    `file.backlinks` on the frontend without forcing it to fetch each
    row's content separately.

    `tags` merges inline `#tag` tokens with frontmatter `tags:` entries
    (canonicalised — leading `#` stripped). `embeds` and `links` capture
    bare target names (heading / block refs trimmed) so a Z→A sort by
    `file.embeds` orders by the first embedded note's name.
    `backlinks` is passed in from the query route, which builds a
    vault-wide reverse index of `target → [sources]` once per request
    before the per-row loop runs."""
    content = item.content or ""
    embeds = sorted(
        {m.group(1).strip() for m in _EMBED_RE.finditer(content) if m.group(1).strip()}
    )
    links = sorted(
        {m.group(1).strip() for m in _WIKILINK_RE.finditer(content) if m.group(1).strip()}
    )
    tags: set[str] = {m.group(1) for m in _TAG_RE.finditer(content)}
    front_raw: Any = None
    m = _FRONTMATTER_RE.match(content)
    if m:
        try:
            front_raw = yaml.safe_load(m.group(1))
        except yaml.YAMLError:
            front_raw = None
    if isinstance(front_raw, dict):
        front_tags = front_raw.get("tags")
        if isinstance(front_tags, list):
            for t in front_tags:
                if isinstance(t, str):
                    bare = t.lstrip("#").strip()
                    if bare:
                        tags.add(bare)
        elif isinstance(front_tags, str):
            bare = front_tags.lstrip("#").strip()
            if bare:
                tags.add(bare)
    return {
        "size": len(content),
        "embeds": embeds,
        "links": links,
        "tags": sorted(tags),
        "backlinks": backlinks,
    }


def _projection(props: dict[str, Any], _order: list[str]) -> dict[str, Any]:
    """Return every parsed frontmatter property, regardless of the
    `order` projection hint the caller sent. Earlier behaviour stripped
    `props` to only the displayed columns — which silently broke sort /
    group-by / filter on any property NOT in the visible columns. Sort
    + group + filter live entirely on the frontend (the backend only
    runs `filter`), so they need access to every property's value to
    work. The cost is small: typical kepano notes carry ~5-15 keys."""
    return props


@router.post("/bases/query", response_model=BasesQueryResponse)
def query_bases(
    payload: BasesQueryRequest,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> BasesQueryResponse:
    """Evaluate a Bases predicate against vault items' frontmatter."""

    # Only markdown items in the active vault can carry frontmatter.
    all_items: list[VaultItem] = list(
        db.execute(
            select(VaultItem).where(
                VaultItem.kind == "markdown",
                VaultItem.vault_id == active_vault_id,
            )
        ).scalars()
    )

    # Build a vault-wide `target name → [source names]` reverse index once
    # per request so each row's `file_meta.backlinks` is an O(1) lookup
    # instead of a per-row full-vault rescan. Sources are the linking
    # files' bare names (matches what `_outgoing_names` records for the
    # `file.links` column on the link side).
    backlinks_index: dict[str, list[str]] = {}
    for src in all_items:
        targets = _outgoing_names(src.content or "")
        for t in targets:
            backlinks_index.setdefault(t, []).append(src.name)
    # Deterministic sort per target so equal-backlink-count rows still
    # collate by linker name for tie-breaking under sort A→Z.
    for v in backlinks_index.values():
        v.sort()

    results: list[BasesResult] = []
    for item in all_items:
        props = _parse_frontmatter(item.content)
        if payload.filter is not None and not _evaluate(payload.filter, item, props):
            continue
        results.append(
            BasesResult(
                item=VaultItemSchema.model_validate(item, from_attributes=True),
                properties=_projection(props, payload.order),
                file_meta=_file_meta(item, backlinks_index.get(item.name, [])),
            )
        )
        if len(results) >= payload.limit:
            break

    return BasesQueryResponse(results=results)
