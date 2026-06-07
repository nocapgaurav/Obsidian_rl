from __future__ import annotations

import json
import re
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_NAME = "Field Notes"
TARGET_COLOR_SCHEME = "Light"
TARGET_EDITING_MODE = "Source mode"
TARGET_SEARCH_EXPLAIN_TERMS = True
TARGET_BACKLINKS_AT_BOTTOM = False
TARGET_PROPERTY_NAME = "aliases"
TARGET_OLD_ITEM_NAME = "Well Made"
TARGET_NEW_ITEM_NAME = "Podcast Archive"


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


# --- Evaluation Functions -----------------------------------------------

def eval_vault_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_VAULT_NAME)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == target:
            return 1.0
    return 0.0


def eval_color_scheme_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("base_color_scheme")) == _normalize_text(TARGET_COLOR_SCHEME) else 0.0


def eval_editing_mode_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("default_editing_mode")) == _normalize_text(TARGET_EDITING_MODE) else 0.0


def eval_search_explain_terms_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "search_preferences")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("explain_search_terms") == TARGET_SEARCH_EXPLAIN_TERMS else 0.0


def eval_backlinks_at_bottom_disabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "backlinks_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("show_at_bottom_of_notes") == TARGET_BACKLINKS_AT_BOTTOM else 0.0


def eval_property_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for pt in _rows(state, "vault_property_types"):
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_PROPERTY_NAME):
            return 0.0
    return 1.0


def eval_vault_item_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    items = _rows(state, "vault_items")
    old_exists = any(
        _normalize_text(item.get("name")) == _normalize_text(TARGET_OLD_ITEM_NAME)
        for item in items
    )
    new_exists = any(
        _normalize_text(item.get("name")) == _normalize_text(TARGET_NEW_ITEM_NAME)
        for item in items
    )
    return 1.0 if (not old_exists and new_exists) else 0.0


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
