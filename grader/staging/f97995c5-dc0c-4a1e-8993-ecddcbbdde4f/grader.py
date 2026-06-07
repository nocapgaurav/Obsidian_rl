from __future__ import annotations

import json
import re
from typing import Any, Dict

import yaml

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_FOLDER_NAME = "Course Modules"
TARGET_OLD_PROPERTY = "aliases"
TARGET_NEW_PROPERTY = "module_code"
TARGET_BASE_ITEM_ID = 112
TARGET_VIEW_NAME = "Albums"
TARGET_COLUMN = "created"
TARGET_TIME_FORMAT = "hh:mm A"
TARGET_INLINE_TITLE = False
TARGET_FOLD_HEADING = False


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


# --- Eval Functions -----------------------------------------------------
def eval_folder_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_FOLDER_NAME)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target and item.get("kind") == "folder":
            return 1.0
    return 0.0


def eval_property_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    new_found = False
    old_found = False
    for pt in _rows(state, "vault_property_types"):
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_NEW_PROPERTY):
            new_found = True
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_OLD_PROPERTY):
            old_found = True
    return 1.0 if new_found and not old_found else 0.0


def eval_base_column_visible(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("id") == TARGET_BASE_ITEM_ID:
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


def eval_templates_time_format(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    actual = rows[0].get("time_format") or ""
    return 1.0 if str(actual).strip() == str(TARGET_TIME_FORMAT).strip() else 0.0


def eval_inline_title_disabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("inline_title") == TARGET_INLINE_TITLE else 0.0


def eval_fold_heading_disabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("fold_heading") == TARGET_FOLD_HEADING else 0.0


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
