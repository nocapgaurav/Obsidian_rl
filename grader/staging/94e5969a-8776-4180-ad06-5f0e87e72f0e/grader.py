from __future__ import annotations

import json
import re
from typing import Any, Dict

import yaml

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_ITEM_NAME = "Algorithm_complexity"
TARGET_PARENT_PATH = "Notes"
TARGET_PROPERTY_KEY = "last_updated"
TARGET_SOURCE_NAME = "Evergreen notes turn ideas into objects that you can manipulate"
TARGET_LINK_NAME = "Obsidian"
TARGET_SEARCH_QUERY = "orphan"
TARGET_ZOOM_LEVEL = 110
TARGET_STRICT_LINE_BREAKS = True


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
    target = _normalize_text(name)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target:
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


# --- Evaluation Functions -----------------------------------------------

def eval_vault_item_moved(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_name(state, TARGET_ITEM_NAME)
    if not item:
        return 0.0
    return 1.0 if _normalize_text(item.get("parent_path")) == _normalize_text(TARGET_PARENT_PATH) else 0.0


def eval_property_removed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_name(state, TARGET_ITEM_NAME)
    if not item:
        return 0.0
    fm = _parse_frontmatter(item.get("content") or "")
    return 1.0 if TARGET_PROPERTY_KEY not in fm else 0.0


def eval_mention_promoted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target_name = _normalize_text(TARGET_SOURCE_NAME)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target_name:
            content = item.get("content") or ""
            wikilink = f"[[{TARGET_LINK_NAME}]]"
            return 1.0 if wikilink in content else 0.0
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


def eval_zoom_level_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    try:
        return 1.0 if int(rows[0].get("zoom_level")) == TARGET_ZOOM_LEVEL else 0.0
    except (TypeError, ValueError):
        return 0.0


def eval_strict_line_breaks_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("strict_line_breaks") == TARGET_STRICT_LINE_BREAKS else 0.0


# --- Grader Entry Point -------------------------------------------------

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
