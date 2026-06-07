from __future__ import annotations

import json
import re
from typing import Any, Dict

import yaml

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_NOTE_NAME = "Q3 2026 Strategic Objectives"
TARGET_VAULT_ID = 2
TARGET_VAULT_NAME = "Q3-2026 Sandbox"
TARGET_NOTES_FOLDER = "Q3-Work"
TARGET_DATE_FORMAT = "DD/MM/YYYY"
TARGET_ZOOM_LEVEL = 150
TARGET_COLLAPSE_RESULTS = True
TARGET_BASE_ITEM_ID = 128
TARGET_VIEW_NAME = "All"
TARGET_SORT_BY = "year"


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


def eval_markdown_note_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_NOTE_NAME)
    for item in _rows(state, "vault_items"):
        if (
            _normalize_text(item.get("name")) == target
            and item.get("kind") == "markdown"
        ):
            return 1.0
    return 0.0


def eval_vault_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if v.get("id") == TARGET_VAULT_ID:
            return (
                1.0
                if _normalize_text(v.get("name"))
                == _normalize_text(TARGET_VAULT_NAME)
                else 0.0
            )
    return 0.0


def eval_new_notes_folder(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("new_notes_folder"))
        == _normalize_text(TARGET_NOTES_FOLDER)
        else 0.0
    )


def eval_templates_date_format(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    actual = rows[0].get("date_format") or ""
    return 1.0 if str(actual).strip() == str(TARGET_DATE_FORMAT).strip() else 0.0


def eval_zoom_level(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    try:
        return 1.0 if int(rows[0].get("zoom_level")) == TARGET_ZOOM_LEVEL else 0.0
    except (TypeError, ValueError):
        return 0.0


def eval_search_collapse_results(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "search_preferences")
    if not rows:
        return 0.0
    return (
        1.0 if rows[0].get("collapse_results") == TARGET_COLLAPSE_RESULTS else 0.0
    )


def eval_base_sort_updated(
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
                    sort_list = v.get("sort", []) or []
                    for s in sort_list:
                        if isinstance(s, dict) and s.get("property") == TARGET_SORT_BY:
                            return 1.0
            return 0.0
    return 0.0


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
