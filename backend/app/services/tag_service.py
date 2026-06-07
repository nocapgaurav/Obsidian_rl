"""Tag tree builder for the Tags right-sidebar pane.

The existing `/api/tags` endpoint returns a flat list. This service folds the
same data into a `parent/child/leaf` tree so the UI can render chevrons per
level and roll up descendant counts onto each parent (matching Obsidian).
"""

from __future__ import annotations

from collections import Counter
from typing import Any, Iterable

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.vault import VaultItem
from app.services.markdown_parser import TAG_RE, parse_aliases, split_frontmatter, strip_code_blocks


def _collect_tags(content: str) -> set[str]:
    """All tag names referenced by a note, from inline `#tag` AND frontmatter `tags:`."""
    seen: set[str] = set()
    fm, body = split_frontmatter(content)
    # Frontmatter tags can be a list or a comma-separated string. Reuse the
    # alias parser since the shape is identical.
    raw_tags = fm.get("tags")
    if raw_tags is not None:
        # `parse_aliases` accepts either form; we just pass `{"aliases": ...}`.
        for t in parse_aliases({"aliases": raw_tags}):
            seen.add(t.lstrip("#").strip())
    # Inline tags: ignore matches inside fenced code blocks.
    for m in TAG_RE.finditer(strip_code_blocks(body)):
        seen.add(m.group(1))
    return {t for t in seen if t}


def list_tags(db: Session, vault_id: int) -> list[dict[str, Any]]:
    """Flat tag list — same shape as the existing `/api/tags` endpoint."""
    counter: Counter[str] = Counter()
    rows: Iterable[VaultItem] = db.execute(
        select(VaultItem).where(
            VaultItem.kind == "markdown",
            VaultItem.content.is_not(None),
            VaultItem.vault_id == vault_id,
        )
    ).scalars()
    for row in rows:
        for tag in _collect_tags(row.content or ""):
            counter[tag] += 1
    return [{"name": name, "count": count} for name, count in sorted(counter.items())]


def build_tag_tree(flat: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Convert flat `[{name, count}]` into a nested tree.

    Each node's `count` is the sum of its own count plus every descendant's
    count, matching Obsidian's parent-count behavior.
    """
    nodes: dict[str, dict[str, Any]] = {}
    raw_counts: dict[str, int] = {t["name"]: t["count"] for t in flat}

    # Create a node for every prefix path so parents without their own tag
    # still appear in the tree (e.g. there's #obsidian/ui but no plain #obsidian).
    for tag in flat:
        parts = tag["name"].split("/")
        for i in range(1, len(parts) + 1):
            full = "/".join(parts[:i])
            if full not in nodes:
                nodes[full] = {
                    "name": parts[i - 1],
                    "full_path": full,
                    "count": 0,  # populated below
                    "children": [],
                }

    # Link parents to children.
    roots: list[dict[str, Any]] = []
    for full, node in nodes.items():
        parts = full.split("/")
        if len(parts) == 1:
            roots.append(node)
        else:
            parent = "/".join(parts[:-1])
            nodes[parent]["children"].append(node)

    # Roll up counts via post-order traversal.
    def assign(node: dict[str, Any]) -> int:
        own = raw_counts.get(node["full_path"], 0)
        children_total = sum(assign(c) for c in node["children"])
        total = own + children_total
        node["count"] = total
        return total

    for r in roots:
        assign(r)

    # Stable alphabetical order at every level.
    def sort_recursive(items: list[dict[str, Any]]) -> None:
        items.sort(key=lambda n: n["name"].lower())
        for it in items:
            sort_recursive(it["children"])

    sort_recursive(roots)
    return roots


def tag_tree(db: Session, vault_id: int) -> list[dict[str, Any]]:
    return build_tag_tree(list_tags(db, vault_id))
