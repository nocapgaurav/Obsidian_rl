from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_DELETE_NAME = "68 Bits of Unsolicited Advice"
TARGET_VAULT_NAME = "Q3 Project Notes"
TARGET_DAILY_NOTES_TEMPLATE = "Templates/Journal Template"
TARGET_LINE_NUMBERS = True
TARGET_SHOW_TAB_TITLE_BAR = False
TARGET_EDITING_VIEW = False
TARGET_BASE_PATH = "Templates/Bases/Podcasts.base"
TARGET_VIEW_NAME = "Table"
TARGET_SORT_PROPERTY = "host"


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


def _to_bool(value: Any) -> bool:
    """Convert various boolean representations to Python bool."""
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    if isinstance(value, str):
        return value.lower() in ("true", "1", "yes")
    return False


def _find_item_by_path(state: Dict[str, Any], path: str) -> dict:
    """Find a vault item by its path."""
    for item in _rows(state, "vault_items"):
        if item.get("path") == path:
            return item
    return {}


# --- Evaluation Functions -----------------------------------------------
def eval_clipping_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == _normalize_text(TARGET_DELETE_NAME):
            return 0.0
    return 1.0


def eval_vault_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_VAULT_NAME)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == target:
            return 1.0
    return 0.0


def eval_daily_notes_template(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "daily_notes_settings")
    if not rows:
        return 0.0
    actual = _normalize_text(rows[0].get("template_file_location"))
    expected = _normalize_text(TARGET_DAILY_NOTES_TEMPLATE)
    return 1.0 if actual == expected else 0.0


def eval_line_numbers_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if _to_bool(rows[0].get("line_numbers")) else 0.0


def eval_tab_title_bar_hidden(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if not _to_bool(rows[0].get("show_tab_title_bar")) else 0.0


def eval_editing_view_preview_off(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "page_preview_settings")
    if not rows:
        return 0.0
    return 1.0 if not _to_bool(rows[0].get("editing_view")) else 0.0


def eval_podcasts_base_sorted(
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
            sort_list = v.get("sort", []) or []
            for s in sort_list:
                if isinstance(s, dict):
                    sort_by = s.get("by") or s.get("column") or s.get("property") or ""
                    if TARGET_SORT_PROPERTY in _normalize_text(sort_by):
                        return 1.0
            return 0.0
    return 0.0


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
