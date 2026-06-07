from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_NOTE_NAME = "Algorithm_complexity"
TARGET_PARENT_PATH = "Notes"
TARGET_PROPERTY_KEY = "last_updated"
TARGET_SOURCE_PATH = "Notes/Evergreen notes turn ideas into objects that you can manipulate.md"
TARGET_LINK_NAME = "Obsidian"
TARGET_BASE_PATH = "Templates/Bases/Albums.base"
TARGET_VIEW_NAME = "Albums"
TARGET_COLUMN = "created"
TARGET_SEARCH_QUERY = "orphan"


def _unwrap_state(current_state: Dict[str, Any]) -> Dict[str, Any]:
    """Handle both wrapped {"state": {...}} and flat state dicts."""
    if not isinstance(current_state, dict):
        return {}
    state = current_state.get("state")
    if isinstance(state, dict):
        return state
    return current_state


def _rows(state: Dict[str, Any], table: str) -> list:
    """Get rows from a state table, returning empty list if missing."""
    return state.get(table) or []


def _normalize_text(value: Any) -> str:
    """Normalize text for case-insensitive, whitespace-tolerant comparison."""
    text = str(value or "").strip()
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text.lower()


def _find_item_by_name(state: Dict[str, Any], name: str) -> dict:
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == _normalize_text(name):
            return item
    return {}


def _find_item_by_path(state: Dict[str, Any], path: str) -> dict:
    for item in _rows(state, "vault_items"):
        if item.get("path") == path:
            return item
    return {}


def _parse_frontmatter(content: str) -> dict:
    if not content or not content.startswith("---"):
        return {}
    parts = content.split("---", 2)
    if len(parts) < 3:
        return {}
    try:
        return yaml.safe_load(parts[1]) or {}
    except Exception:
        return {}


def eval_vault_item_moved(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_name(state, TARGET_NOTE_NAME)
    if not item:
        return 0.0
    return 1.0 if _normalize_text(item.get("parent_path")) == _normalize_text(TARGET_PARENT_PATH) else 0.0


def eval_property_removed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_name(state, TARGET_NOTE_NAME)
    if not item:
        return 0.0
    fm = _parse_frontmatter(item.get("content") or "")
    return 1.0 if TARGET_PROPERTY_KEY not in fm else 0.0


def eval_mention_promoted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_SOURCE_PATH)
    if not item:
        return 0.0
    content = item.get("content") or ""
    wikilink = f"[[{TARGET_LINK_NAME}]]"
    return 1.0 if wikilink in content else 0.0


def eval_base_column_visible(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_BASE_PATH)
    if not item:
        return 0.0
    try:
        data = yaml.safe_load(item.get("content") or "") or {}
    except Exception:
        return 0.0
    for v in data.get("views", []) or []:
        if v.get("name") == TARGET_VIEW_NAME:
            order = v.get("order", []) or []
            return 1.0 if TARGET_COLUMN in order else 0.0
    return 0.0


def eval_search_bookmark_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_SEARCH_QUERY)
    for bm in _rows(state, "bookmarks"):
        if bm.get("kind") == "search" and _normalize_text(bm.get("query")) == target:
            return 1.0
    return 0.0


def grader_fn(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> Dict[str, Any]:
    return run_evaluation_criteria(
        model_response=model_response,
        current_state=current_state,
        eval_globals=globals(),
        **kwargs,
    )


__all__ = ["grader_fn"]
