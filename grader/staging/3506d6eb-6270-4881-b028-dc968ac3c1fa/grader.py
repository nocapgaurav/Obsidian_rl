from __future__ import annotations

import re
from typing import Any, Dict

import yaml
from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_NEW_NAME = "CARDIO-7 Protocol Summary"
TARGET_DAILY_LOCATION = "Daily"
TARGET_PROPERTY_NAME = "cssclasses"
TARGET_LINE_NUMBERS = True
TARGET_SEARCH_MORE_CONTEXT = True
TARGET_ACCENT_COLOR = "#4a90d9"
TARGET_BASE_PATH = "Templates/Bases/Meetings.base"
TARGET_VIEW_NAME = "Meetings"
TARGET_COLUMN = "org"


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


# --- Eval functions -----------------------------------------------------
def eval_vault_item_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if (
            _normalize_text(item.get("name")) == _normalize_text(TARGET_NEW_NAME)
            and item.get("parent_path") == ""
            and item.get("vault_id") == 1
        ):
            return 1.0
    return 0.0


def eval_daily_notes_location(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "daily_notes_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("new_file_location"))
        == _normalize_text(TARGET_DAILY_LOCATION)
        else 0.0
    )


def eval_property_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for pt in _rows(state, "vault_property_types"):
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_PROPERTY_NAME):
            return 0.0
    return 1.0


def eval_line_numbers_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("line_numbers") == TARGET_LINE_NUMBERS else 0.0


def eval_search_show_more_context(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "search_preferences")
    if not rows:
        return 0.0
    return (
        1.0 if rows[0].get("show_more_context") == TARGET_SEARCH_MORE_CONTEXT else 0.0
    )


def eval_accent_color_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("accent_color"))
        == _normalize_text(TARGET_ACCENT_COLOR)
        else 0.0
    )


def eval_base_view_column_added(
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
                    order = v.get("order", []) or []
                    return 1.0 if TARGET_COLUMN in order else 0.0
            return 0.0
    return 0.0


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
