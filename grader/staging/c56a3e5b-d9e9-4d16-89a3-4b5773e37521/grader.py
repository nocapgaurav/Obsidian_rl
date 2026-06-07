from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_BOOKMARK_NOTE_PATH = "References/Out of Control.md"
TARGET_PROPERTY_NOTE_PATH = "References/Out of Control.md"
TARGET_PROPERTY_KEY = "status"
TARGET_SEARCH_QUERY = "emergence"
TARGET_MOVE_ITEM_NAME = "Product usage analysis"
TARGET_PARENT_PATH = "References"
TARGET_BASE_PATH = "Templates/Bases/Companies.base"
TARGET_VIEW_NAME = "Companies"
TARGET_LIMIT = 25
TARGET_VAULT_NAME = "Voidashi"
TARGET_SHOW_RIBBON = False
TARGET_SMART_LISTS = False
TARGET_FOLD_INDENT = False
TARGET_PROPERTIES_VIEW = False
TARGET_SNAP_TO_GRID = False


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


def _find_vault_item_id_by_path(state: Dict[str, Any], path: str) -> Any:
    for item in _rows(state, "vault_items"):
        if item.get("path") == path:
            return item.get("id")
    return None


# --- Evaluation Functions -----------------------------------------------

def eval_file_bookmark_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item_id = _find_vault_item_id_by_path(state, TARGET_BOOKMARK_NOTE_PATH)
    if item_id is None:
        return 0.0
    for bm in _rows(state, "bookmarks"):
        if bm.get("vault_item_id") == item_id and bm.get("kind") == "file":
            return 1.0
    return 0.0


def eval_property_added(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_PROPERTY_NOTE_PATH:
            fm = _parse_frontmatter(item.get("content") or "")
            return 1.0 if TARGET_PROPERTY_KEY in fm else 0.0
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


def eval_vault_item_moved(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == _normalize_text(TARGET_MOVE_ITEM_NAME):
            return 1.0 if _normalize_text(item.get("parent_path")) == _normalize_text(TARGET_PARENT_PATH) else 0.0
    return 0.0


def eval_base_view_result_limit(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_BASE_PATH:
            try:
                data = yaml.safe_load(item.get("content") or "") or {}
            except Exception:
                return 0.0
            for v in data.get("views", []) or []:
                if v.get("name") == TARGET_VIEW_NAME:
                    return 1.0 if v.get("limit") == TARGET_LIMIT else 0.0
            return 0.0
    return 0.0


def eval_vault_switched(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == _normalize_text(TARGET_VAULT_NAME):
            return 1.0 if v.get("is_active") else 0.0
    return 0.0


def eval_show_ribbon(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("show_ribbon") == TARGET_SHOW_RIBBON else 0.0


def eval_smart_lists(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("smart_lists") == TARGET_SMART_LISTS else 0.0


def eval_fold_indent(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("fold_indent") == TARGET_FOLD_INDENT else 0.0


def eval_properties_view_preview(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "page_preview_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("properties_view") == TARGET_PROPERTIES_VIEW else 0.0


def eval_snap_to_grid(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "canvas_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("snap_to_grid") == TARGET_SNAP_TO_GRID else 0.0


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
