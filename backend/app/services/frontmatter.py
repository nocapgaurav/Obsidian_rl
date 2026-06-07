"""YAML frontmatter mutation that round-trips comments, key order, quoting,
and multi-line string styles.

Used by the properties PATCH endpoint to apply per-key updates without
touching the body or any unrelated YAML keys.

Frontmatter recognition mirrors `frontend/lib/frontmatter.ts` exactly so the
two ends agree on whether a given note has a frontmatter block.

Public API:
    split(content)              -> (frontmatter_map_or_None, body)
    serialize(fm, body)         -> full content string
    update_properties(content,  -> new content string
        set_=, remove=, rename=)
"""

from __future__ import annotations

import re
from io import StringIO
from typing import Any

from ruamel.yaml import YAML
from ruamel.yaml.comments import CommentedMap

# Anchored at start. Trailing newline after the closing `---` is optional —
# matches /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/ from frontend.
_FRONTMATTER_RE = re.compile(r"^---\r?\n(.*?)\r?\n---\r?\n?", re.DOTALL)


def _yaml() -> YAML:
    y = YAML(typ="rt")  # round-trip: preserves comments, key order, quotes
    y.preserve_quotes = True
    y.indent(mapping=2, sequence=4, offset=2)
    # Don't wrap long scalars — Obsidian frontmatter URLs and aliases can be
    # arbitrarily long and the user expects them on a single line.
    y.width = 1_000_000
    return y


def split(content: str) -> tuple[CommentedMap | None, str]:
    """Split content into (frontmatter_map, body).

    Returns (None, content) if there's no parseable frontmatter block.
    A frontmatter block exists when the content starts with `---\\n`,
    is followed by at least one line of YAML, and is closed by `\\n---` on
    its own line. `---\\n---\\n` (zero YAML lines) is treated as body text —
    same as Obsidian and the frontend regex in `frontmatter.ts`.
    """
    if not content:
        return None, content

    match = _FRONTMATTER_RE.match(content)
    if not match:
        return None, content

    yaml_text = match.group(1)
    body = content[match.end():]

    try:
        fm = _yaml().load(yaml_text)
    except Exception:
        # Malformed YAML — defer to the user. Treat as no frontmatter so we
        # don't silently destroy their text on a property write.
        return None, content

    if fm is None:
        return CommentedMap(), body
    if not isinstance(fm, CommentedMap):
        # Top-level YAML was a list/scalar, not a mapping — not valid
        # Obsidian-style properties. Refuse to mutate.
        return None, content

    return fm, body


def _normalize_empty_for_yaml(fm: CommentedMap) -> None:
    """In-place: replace empty-string / empty-list / empty-dict values with
    None so YAML emits ``key:`` (matches Obsidian's source-mode output)
    instead of ``key: ''`` or ``key: []``.

    Numeric ``0`` and boolean ``False`` are *not* normalized — they're
    semantically distinct from "empty" and Obsidian preserves them as
    written.
    """
    for k in list(fm.keys()):
        v = fm[k]
        if isinstance(v, str) and v == "":
            fm[k] = None
        elif isinstance(v, list) and len(v) == 0:
            fm[k] = None
        elif isinstance(v, dict) and len(v) == 0:
            fm[k] = None


def serialize(fm: CommentedMap | None, body: str) -> str:
    """Combine frontmatter + body into the full content string.

    Empty or None frontmatter drops the block entirely.
    Exactly one `\\n` separates the closing `---` from the body.
    """
    if fm is None or len(fm) == 0:
        # No frontmatter to write — strip a single leading newline if present
        # so we don't accumulate blanks on repeated remove-all cycles.
        return body.lstrip("\n") if body else ""

    # Match Obsidian: `tags: []` / `aliases: ''` look unfinished in source
    # mode, so collapse empty containers/strings to a bare `key:` (which
    # round-trips as null and is treated as empty by the frontend).
    _normalize_empty_for_yaml(fm)

    buf = StringIO()
    buf.write("---\n")
    _yaml().dump(fm, buf)
    buf.write("---\n")

    if body:
        # ruamel already wrote a trailing newline after the YAML dump, so the
        # `---\n` above is followed immediately by the body's first char.
        # Strip leading newlines from body to keep a consistent single-blank
        # separation.
        buf.write(body.lstrip("\n"))

    return buf.getvalue()


def update_properties(
    content: str,
    set_: dict[str, Any] | None = None,
    remove: list[str] | None = None,
    rename: dict[str, str] | None = None,
) -> str:
    """Apply property updates to the note content and return new content.

    Operation order (when multiple ops touch overlapping keys):
        1. remove specified keys (clears slots so renames can target them)
        2. rename old keys → new keys (position preserved)
        3. set/upsert remaining keys (new keys append at the end)

    Comments, key order, quoting style, and the body are all preserved.
    If the input has no frontmatter block but updates are non-empty, a new
    block is created at the start of the document.

    Raises:
        ValueError: rename target collides with an existing key after the
            remove pass — caller must explicitly remove the target first.
    """
    fm, body = split(content)
    if fm is None:
        # Either no frontmatter or top-level wasn't a mapping. We only create
        # a fresh block if the caller is adding keys; pure remove/rename on
        # missing frontmatter is a no-op.
        if not set_:
            return content
        fm = CommentedMap()

    # 1. Remove (do first so renames can target the freed slots).
    if remove:
        for k in remove:
            fm.pop(k, None)

    # 2. Rename (preserve position so the property pane order is stable).
    if rename:
        for old, new in rename.items():
            if old == new or old not in fm:
                continue
            if new in fm:
                raise ValueError(
                    f"rename target '{new}' already exists; remove it first"
                )
            keys = list(fm.keys())
            idx = keys.index(old)
            val = fm.pop(old)
            fm.insert(idx, new, val)

    # 3. Set / upsert.
    if set_:
        for k, v in set_.items():
            fm[k] = v

    return serialize(fm, body)
