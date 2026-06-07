from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_NOTE_NAME = "Quick Capture Log"
TARGET_PROPERTY_NAME = "cssclasses"
TARGET_PROPERTY_TYPE = "text"
TARGET_BASE_PATH = "Templates/Bases/Journal.base"
TARGET_VIEW_NAME = "Table"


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


def eval_strict_line_breaks_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("strict_line_breaks") == 1 or rows[0].get("strict_line_breaks") is True else 0.0


def eval_auto_updates_disabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "user_settings")
    if not rows:
        return 0.0
    val = rows[0].get("auto_updates_enabled")
    return 1.0 if val == 0 or val is False else 0.0


def eval_property_type_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for pt in _rows(state, "vault_property_types"):
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_PROPERTY_NAME):
            return 1.0 if _normalize_text(pt.get("type")) == _normalize_text(TARGET_PROPERTY_TYPE) else 0.0
    return 0.0


def eval_base_view_sort_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_BASE_PATH:
            try:
                data = yaml.safe_load(item.get("content") or "") or {}
            except Exception:
                return 0.0
            for v in data.get("views") or []:
                if v.get("name") == TARGET_VIEW_NAME:
                    sort_list = v.get("sort") or []
                    for s in sort_list:
                        if not isinstance(s, dict):
                            continue
                        sort_by = s.get("by") or s.get("property") or s.get("column") or ""
                        direction = str(s.get("direction") or "").upper()
                        if sort_by in ("created", "note.created") and direction == "DESC":
                            return 1.0
            return 0.0
    return 0.0


def eval_search_explain_terms_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "search_preferences")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("explain_search_terms") == 1 or rows[0].get("explain_search_terms") is True else 0.0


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
