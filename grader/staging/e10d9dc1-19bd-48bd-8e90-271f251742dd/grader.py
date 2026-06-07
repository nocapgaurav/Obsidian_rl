from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_MOVE_ITEM_NAME = "Product usage analysis"
TARGET_PARENT_PATH = "References"

TARGET_BOOKMARK_ITEM_PATH = "References/Obsidian.md"

TARGET_PROPERTY_NOTE_PATH = "References/Obsidian.md"
TARGET_PROPERTY_KEY = "market_segment"
TARGET_PROPERTY_VALUE = "PKM Tools"

TARGET_SEARCH_QUERY = "competitive landscape"

TARGET_VAULT_NAME = "Voidashi"

TARGET_BASE_VIEW_PATH = "Templates/Bases/Companies.base"
TARGET_VIEW_NAME = "Companies"
TARGET_LIMIT = 10

TARGET_SHOW_RIBBON = False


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
    text = str(value or "").strip()
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text.lower()


def _find_item_by_path(state: Dict[str, Any], path: str) -> dict | None:
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("path")) == _normalize_text(path):
            return item
    return None


def _find_item_by_name(state: Dict[str, Any], name: str) -> dict | None:
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == _normalize_text(name):
            return item
    return None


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


# --- Eval functions (one per criterion) ---------------------------------

def eval_vault_item_moved(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_name(state, TARGET_MOVE_ITEM_NAME)
    if not item:
        return 0.0
    return 1.0 if _normalize_text(item.get("parent_path")) == _normalize_text(TARGET_PARENT_PATH) else 0.0


def eval_file_bookmark_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target_item = _find_item_by_path(state, TARGET_BOOKMARK_ITEM_PATH)
    if not target_item:
        return 0.0
    target_id = target_item.get("id")
    for bm in _rows(state, "bookmarks"):
        if bm.get("vault_item_id") == target_id and bm.get("kind") == "file":
            return 1.0
    return 0.0


def eval_property_added(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_PROPERTY_NOTE_PATH)
    if not item:
        return 0.0
    fm = _parse_frontmatter(item.get("content") or "")
    actual = fm.get(TARGET_PROPERTY_KEY)
    if actual is None:
        return 0.0
    return 1.0 if _normalize_text(actual) == _normalize_text(TARGET_PROPERTY_VALUE) else 0.0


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
            return 1.0 if v.get("is_active") in (True, 1) else 0.0
    return 0.0


def eval_base_limit_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_BASE_VIEW_PATH)
    if not item:
        return 0.0
    try:
        data = yaml.safe_load(item.get("content") or "") or {}
    except Exception:
        return 0.0
    for v in data.get("views", []) or []:
        if _normalize_text(v.get("name")) == _normalize_text(TARGET_VIEW_NAME):
            return 1.0 if v.get("limit") == TARGET_LIMIT else 0.0
    return 0.0


def eval_show_ribbon(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("show_ribbon") == TARGET_SHOW_RIBBON else 0.0


# --- Entry point --------------------------------------------------------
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
