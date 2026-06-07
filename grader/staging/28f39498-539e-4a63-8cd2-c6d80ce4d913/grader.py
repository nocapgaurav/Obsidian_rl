from __future__ import annotations

import json
import re
from typing import Any, Dict

import yaml

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_ITEM_PATH = "Notes/Product usage analysis.md"
TARGET_BASE_PATH = "Templates/Bases/Albums.base"
TARGET_VIEW_NAME = "Albums"
TARGET_SORT_BY = "rating"
TARGET_LINE_NUMBERS = True
TARGET_VAULT_NAME = "Sprint 13"
TARGET_TEMPLATE_LOCATION = "Templates/Daily Note Template"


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

def eval_vault_item_deleted(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_ITEM_PATH:
            return 0.0
    return 1.0


def eval_base_sort_by_rating(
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
                    sort_list = v.get("sort", []) or []
                    for s in sort_list:
                        if not isinstance(s, dict):
                            continue
                        sort_key = s.get("by") or s.get("property") or s.get("column") or ""
                        if _normalize_text(sort_key) in (
                            _normalize_text(TARGET_SORT_BY),
                            _normalize_text("note." + TARGET_SORT_BY),
                        ):
                            return 1.0
            return 0.0
    return 0.0


def eval_line_numbers_enabled(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("line_numbers") == TARGET_LINE_NUMBERS else 0.0


def eval_vault_created(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_VAULT_NAME)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == target:
            return 1.0
    return 0.0


def eval_daily_notes_template(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "daily_notes_settings")
    if not rows:
        return 0.0
    actual = _normalize_text(rows[0].get("template_file_location"))
    target = _normalize_text(TARGET_TEMPLATE_LOCATION)
    if actual.endswith(".md"):
        actual = actual[:-3]
    if target.endswith(".md"):
        target = target[:-3]
    return 1.0 if actual == target else 0.0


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
