"""Shared markdown parsing helpers used by the right-sidebar services.

Single source of truth for frontmatter split / re-serialize, heading extraction
(with fenced-code-block exclusion), alias parsing, and the regexes used to
detect wikilinks, markdown links, and `#tag` tokens. Right-sidebar services
(`property_service`, `link_service`, `tag_service`) all read from here so the
parsing rules stay consistent across panes.
"""

from __future__ import annotations

import re
from datetime import date, datetime
from typing import Any

import yaml

# Matches a frontmatter block at the very start of the content.
_FRONTMATTER_RE = re.compile(r"^---\r?\n([\s\S]*?)\r?\n---\r?\n?")

# ATX heading. We strip fenced code blocks before applying this so a `# ...`
# line inside a ``` ``` block doesn't get picked up.
_HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*$", re.MULTILINE)

# Fenced code block. We replace fences with same-length blanks (preserving line
# count) so heading line indices stay correct.
_FENCE_RE = re.compile(r"```[\s\S]*?```", re.MULTILINE)

# `#tag` inline. Must not match `# heading` (heading needs a space after #).
TAG_RE = re.compile(r"(?<![\w/])#([A-Za-z][\w\-/]*)")

# `[[Note]]` or `[[Note|alias]]`.
WIKILINK_RE = re.compile(r"\[\[([^\]|]+)(?:\|[^\]]*)?\]\]")

# `[text](target)` — but not `![embed](target)`.
MDLINK_RE = re.compile(r"(?<!\!)\[([^\]]+)\]\(([^)\s]+)\)")


def split_frontmatter(content: str | None) -> tuple[dict[str, Any], str]:
    """Return `(frontmatter_dict, body)`.

    Returns `({}, content)` when no frontmatter block is present or the YAML is
    malformed — the body is preserved unchanged so the user keeps what they
    wrote.
    """
    if not content:
        return {}, content or ""
    m = _FRONTMATTER_RE.match(content)
    if not m:
        return {}, content
    try:
        parsed = yaml.safe_load(m.group(1))
    except yaml.YAMLError:
        return {}, content
    if not isinstance(parsed, dict):
        # `---\n---\n` (empty) or YAML produced a list — treat as no frontmatter
        # but still strip the block so the body view is consistent.
        return {}, content[m.end() :]
    return parsed, content[m.end() :]


def serialize_frontmatter(data: dict[str, Any], body: str) -> str:
    """Re-emit `---\\nYAML\\n---\\n` followed by the body.

    When `data` is empty the frontmatter block is dropped entirely — matches
    Obsidian's behavior when the user removes every property.
    """
    if not data:
        return body
    yaml_str = yaml.safe_dump(
        data,
        sort_keys=False,
        default_flow_style=False,
        allow_unicode=True,
    ).rstrip("\n")
    return f"---\n{yaml_str}\n---\n{body}"


def _frontmatter_block(content: str | None) -> tuple[re.Match[str] | None, str]:
    """Return `(match, inner_block_text)` for the leading frontmatter, else `(None, "")`."""
    if not content:
        return None, ""
    m = _FRONTMATTER_RE.match(content)
    if not m:
        return None, ""
    return m, m.group(1)


def has_raw_frontmatter_key(content: str | None, key: str) -> bool:
    """True if the raw frontmatter block has `key` as a top-level line.

    Line-based (no YAML parse) so it still detects keys in frontmatter that
    fails to parse as YAML — e.g. Templater `{{placeholder}}` values.
    """
    m, block = _frontmatter_block(content)
    if m is None:
        return False
    key_re = re.compile(rf"^{re.escape(key)}[ \t]*:")
    return any(key_re.match(line) for line in block.split("\n"))


def strip_frontmatter_key_raw(content: str | None, key: str) -> str:
    """Remove a top-level `key:` line (and its indented children) from the raw
    frontmatter block, leaving the body and other keys untouched.

    Fallback for `delete_property` when the block fails YAML parse: we edit the
    raw lines instead of re-serializing. Returns `content` unchanged when there
    is no frontmatter block or no matching top-level line.
    """
    if content is None:
        return content  # type: ignore[return-value]
    m, block = _frontmatter_block(content)
    if m is None:
        return content
    key_re = re.compile(rf"^{re.escape(key)}[ \t]*:")
    lines = block.split("\n")
    out: list[str] = []
    removed = False
    i = 0
    while i < len(lines):
        if key_re.match(lines[i]):
            removed = True
            i += 1
            # Drop indented continuation lines (block/list children of this key).
            while i < len(lines) and lines[i][:1] in (" ", "\t"):
                i += 1
            continue
        out.append(lines[i])
        i += 1
    if not removed:
        return content
    return content[: m.start(1)] + "\n".join(out) + content[m.end(1) :]


def rename_frontmatter_key_raw(content: str | None, old: str, new: str) -> str:
    """Rename a top-level `old:` key to `new:` in the raw frontmatter block,
    preserving its value and indented children.

    Fallback for `rename_property` when the block fails YAML parse. Returns
    `content` unchanged when there is no frontmatter block or no matching
    top-level line.
    """
    if content is None:
        return content  # type: ignore[return-value]
    m, block = _frontmatter_block(content)
    if m is None:
        return content
    key_re = re.compile(rf"^{re.escape(old)}[ \t]*:")
    out: list[str] = []
    changed = False
    for line in block.split("\n"):
        if key_re.match(line):
            out.append(new + line[len(old) :])  # swap key token, keep `: value`
            changed = True
        else:
            out.append(line)
    if not changed:
        return content
    return content[: m.start(1)] + "\n".join(out) + content[m.end(1) :]


def parse_aliases(frontmatter: dict[str, Any]) -> list[str]:
    """Return the note's aliases list. Accepts list or comma-separated string."""
    raw = frontmatter.get("aliases")
    if raw is None:
        raw = frontmatter.get("alias")
    if not raw:
        return []
    if isinstance(raw, list):
        return [str(a).strip() for a in raw if a is not None and str(a).strip()]
    if isinstance(raw, str):
        return [a.strip() for a in raw.split(",") if a.strip()]
    return []


def strip_code_blocks(content: str) -> str:
    """Replace fenced code blocks with same-length blanks so line indices stay aligned.

    Used before applying TAG_RE / heading detection so `#tag`-looking text inside
    a code block doesn't pollute results.
    """
    def _blank(match: re.Match[str]) -> str:
        return "".join("\n" if ch == "\n" else " " for ch in match.group(0))

    return _FENCE_RE.sub(_blank, content)


def extract_headings(content: str | None) -> list[dict[str, Any]]:
    """Return ATX headings as `[{level, text, line}]`, skipping fenced code blocks."""
    if not content:
        return []
    cleaned = strip_code_blocks(content)
    out: list[dict[str, Any]] = []
    for i, line in enumerate(cleaned.split("\n")):
        m = _HEADING_RE.match(line)
        if m:
            out.append({"level": len(m.group(1)), "text": m.group(2), "line": i})
    return out


def infer_property_type(value: Any) -> str:
    """Mirror the frontend's `inferPropertyType` for a parsed YAML value."""
    if isinstance(value, bool):
        return "checkbox"
    if isinstance(value, (int, float)):
        return "number"
    if isinstance(value, list):
        return "list"
    if isinstance(value, datetime):
        return "datetime"
    if isinstance(value, date):
        return "date"
    if isinstance(value, str):
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?", value):
            return "datetime"
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            return "date"
    return "text"
