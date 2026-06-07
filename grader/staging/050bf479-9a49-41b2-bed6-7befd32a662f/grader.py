from __future__ import annotations

import json
import re
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_NAME = "Voidashi"
TARGET_HOME_ITEM_ID = 144
TARGET_HOME_NEW_NAME = "HOME - ar"
TARGET_DAILY_ITEM_ID = 155
TARGET_DAILY_NEW_NAME = "(TEMPLATE) Daily - ar"
TARGET_RTL = True
TARGET_STRICT_LINE_BREAKS = True
TARGET_TIME_FORMAT = "hh:mm A"
TARGET_DAILY_TEMPLATE = "03 - Meta/Templates/(TEMPLATE) Daily - ar"
TARGET_READING_VIEW = True
TARGET_SHOW_MORE_CONTEXT = True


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
    """Convert various truthy representations to bool."""
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        return value.lower().strip() in ("true", "1", "yes", "on")
    return False


# --- Eval Functions -----------------------------------------------------
def eval_vault_switched(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == _normalize_text(TARGET_VAULT_NAME):
            return 1.0 if v.get("is_active") else 0.0
    return 0.0


def eval_home_item_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("id") == TARGET_HOME_ITEM_ID:
            return 1.0 if _normalize_text(item.get("name")) == _normalize_text(TARGET_HOME_NEW_NAME) else 0.0
    return 0.0


def eval_daily_template_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("id") == TARGET_DAILY_ITEM_ID:
            return 1.0 if _normalize_text(item.get("name")) == _normalize_text(TARGET_DAILY_NEW_NAME) else 0.0
    return 0.0


def eval_rtl_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if _to_bool(rows[0].get("rtl")) == TARGET_RTL else 0.0


def eval_strict_line_breaks_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if _to_bool(rows[0].get("strict_line_breaks")) == TARGET_STRICT_LINE_BREAKS else 0.0


def eval_time_format_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    actual = rows[0].get("time_format") or ""
    return 1.0 if str(actual).strip() == str(TARGET_TIME_FORMAT).strip() else 0.0


def eval_daily_notes_template_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "daily_notes_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("template_file_location")) == _normalize_text(TARGET_DAILY_TEMPLATE) else 0.0


def eval_reading_view_preview_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "page_preview_settings")
    if not rows:
        return 0.0
    return 1.0 if _to_bool(rows[0].get("reading_view")) == TARGET_READING_VIEW else 0.0


def eval_search_show_more_context_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "search_preferences")
    if not rows:
        return 0.0
    return 1.0 if _to_bool(rows[0].get("show_more_context")) == TARGET_SHOW_MORE_CONTEXT else 0.0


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
