from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_NAME = "Q3 Metrics Review"
TARGET_DELETE_PATH = "Notes/Product usage analysis.md"
TARGET_OLD_PROPERTY = "tags"
TARGET_NEW_PROPERTY = "kpi_labels"
TARGET_BASE_PATH = "Templates/Bases/Albums.base"
TARGET_VIEW_NAME = "Albums"
TARGET_SORT_BY = "rating"
TARGET_LINE_NUMBERS = True
TARGET_READING_VIEW = True
TARGET_AUTO_UPDATES = False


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


def eval_vault_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_VAULT_NAME)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == target:
            return 1.0
    return 0.0


def eval_vault_item_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_DELETE_PATH:
            return 0.0
    return 1.0


def eval_property_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    new_found = False
    old_found = False
    for pt in _rows(state, "vault_property_types"):
        name_n = _normalize_text(pt.get("name"))
        if name_n == _normalize_text(TARGET_NEW_PROPERTY):
            new_found = True
        if name_n == _normalize_text(TARGET_OLD_PROPERTY):
            old_found = True
    return 1.0 if new_found and not old_found else 0.0


def _sort_has_property(sort_list: list, target_prop: str) -> bool:
    target_n = _normalize_text(target_prop)
    for s in sort_list:
        if not isinstance(s, dict):
            continue
        for key in ("by", "property", "column"):
            val = s.get(key)
            if val:
                val_n = _normalize_text(str(val))
                if val_n == target_n or val_n.endswith("." + target_n):
                    return True
    return False


def eval_base_sort_updated(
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
                    sort_list = v.get("sort", []) or []
                    if _sort_has_property(sort_list, TARGET_SORT_BY):
                        return 1.0
            return 0.0
    return 0.0


def eval_line_numbers(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("line_numbers") == TARGET_LINE_NUMBERS else 0.0


def eval_reading_view_preview(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "page_preview_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("reading_view") == TARGET_READING_VIEW else 0.0


def eval_auto_updates(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "user_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("auto_updates_enabled") == TARGET_AUTO_UPDATES else 0.0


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
