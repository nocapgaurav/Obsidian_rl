from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_ID = 2
TARGET_PROPERTY_NAME = "aliases"
TARGET_PROPERTY_TYPE = "number"
TARGET_BASE_PATH = "Templates/Bases/Projects.base"
TARGET_VIEW_NAME = "Table"
TARGET_LIMIT = 10
TARGET_TEMPLATE_LOCATION = "Templates/Daily Note Template"
TARGET_ACCENT_COLOR = "#e6a835"
TARGET_DEFAULT_VIEW = "Reading view"
TARGET_SEARCH_MORE_CONTEXT = True
TARGET_SHOW_EXISTING_ONLY = True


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


# --- Eval Functions -----------------------------------------------------

def eval_vault_deleted(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if v.get("id") == TARGET_VAULT_ID:
            return 0.0
    return 1.0


def eval_property_type_changed(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    for pt in _rows(state, "vault_property_types"):
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_PROPERTY_NAME):
            return 1.0 if _normalize_text(pt.get("type")) == _normalize_text(TARGET_PROPERTY_TYPE) else 0.0
    return 0.0


def eval_base_view_limit_set(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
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


def eval_daily_notes_template_set(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "daily_notes_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("template_file_location")) == _normalize_text(TARGET_TEMPLATE_LOCATION) else 0.0


def eval_accent_color_changed(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("accent_color")) == _normalize_text(TARGET_ACCENT_COLOR) else 0.0


def eval_default_view_new_tabs(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("default_view_new_tabs")) == _normalize_text(TARGET_DEFAULT_VIEW) else 0.0


def eval_search_show_more_context(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "search_preferences")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("show_more_context") == TARGET_SEARCH_MORE_CONTEXT else 0.0


def eval_quick_switcher_show_existing_only(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "quick_switcher_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("show_existing_only") == TARGET_SHOW_EXISTING_ONLY else 0.0


# --- Entry Point --------------------------------------------------------

def grader_fn(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> Dict[str, Any]:
    return run_evaluation_criteria(
        model_response=model_response,
        current_state=current_state,
        eval_globals=globals(),
        **kwargs,
    )


__all__ = ["grader_fn"]
