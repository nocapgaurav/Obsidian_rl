from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_NOTE_PATH = "References/Obsidian.md"
TARGET_NOTE_NAME = "Obsidian"
TARGET_PROPERTY_KEY = "market_segment"
TARGET_PROPERTY_VALUE = "productivity"
TARGET_MOVED_NOTE_NAME = "Product usage analysis"
TARGET_MOVED_PARENT_PATH = "References"
TARGET_SEARCH_QUERY = "competitive landscape"
TARGET_VAULT_NAME = "Voidashi"
TARGET_SNAP_TO_GRID = False
TARGET_PROPERTIES_VIEW = False


# --- Helpers ------------------------------------------------------------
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
    if not isinstance(value, str):
        if value is None:
            return ""
        value = str(value)
    text = re.sub(r"<[^>]+>", " ", value)
    text = text.replace("\r", " ").replace("\n", " ")
    return " ".join(text.strip().split()).lower()


def _parse_frontmatter(content: str) -> dict:
    """Parse YAML frontmatter from a note's content."""
    if not content or not content.startswith("---"):
        return {}
    parts = content.split("---", 2)
    if len(parts) < 3:
        return {}
    try:
        return yaml.safe_load(parts[1]) or {}
    except Exception:
        return {}


def _find_item_by_path(state: Dict[str, Any], path: str) -> dict:
    """Find a vault item by its path."""
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("path")) == _normalize_text(path):
            return item
    return {}


def _find_item_by_name(state: Dict[str, Any], name: str, vault_id: int = None) -> dict:
    """Find a vault item by name, optionally in a specific vault."""
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == _normalize_text(name):
            if vault_id is None or item.get("vault_id") == vault_id:
                return item
    return {}


# --- Eval Functions -----------------------------------------------------

def eval_property_added(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_NOTE_PATH)
    if not item:
        item = _find_item_by_name(state, TARGET_NOTE_NAME, vault_id=1)
    if not item:
        return 0.0
    fm = _parse_frontmatter(item.get("content") or "")
    actual = fm.get(TARGET_PROPERTY_KEY)
    if actual is None:
        return 0.0
    return 1.0 if _normalize_text(actual) == _normalize_text(TARGET_PROPERTY_VALUE) else 0.0


def eval_file_bookmark_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_NOTE_PATH)
    if not item:
        item = _find_item_by_name(state, TARGET_NOTE_NAME, vault_id=1)
    if not item:
        return 0.0
    item_id = item.get("id")
    for bm in _rows(state, "bookmarks"):
        if bm.get("vault_item_id") == item_id and bm.get("kind") == "file":
            return 1.0
    return 0.0


def eval_vault_item_moved(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == _normalize_text(TARGET_MOVED_NOTE_NAME):
            if item.get("vault_id") == 1:
                return 1.0 if _normalize_text(item.get("parent_path")) == _normalize_text(TARGET_MOVED_PARENT_PATH) else 0.0
    return 0.0


def eval_search_history_added(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_SEARCH_QUERY)
    for entry in _rows(state, "search_history"):
        if _normalize_text(entry.get("query")) == target:
            return 1.0
    return 0.0


def eval_vault_activated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == _normalize_text(TARGET_VAULT_NAME):
            return 1.0 if v.get("is_active") else 0.0
    return 0.0


def eval_snap_to_grid_disabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "canvas_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("snap_to_grid") == TARGET_SNAP_TO_GRID else 0.0


def eval_properties_view_preview_disabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "page_preview_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("properties_view") == TARGET_PROPERTIES_VIEW else 0.0


# --- Entry Point --------------------------------------------------------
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
