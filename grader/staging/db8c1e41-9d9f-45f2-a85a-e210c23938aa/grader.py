from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_BASE_NAME = "Token Registry"
TARGET_PARENT_PATH = "Categories"
TARGET_BASE_WITH_MOST_VIEWS = "Movies"
TARGET_VIEW_NAME = "All"
TARGET_GROUP_BY = "genre"
TARGET_OLD_PROPERTY = "tags"
TARGET_NEW_PROPERTY = "labels"
TARGET_FONT_SIZE = 20
TARGET_TEMPLATE_FOLDER = "Templates"


# --- Helpers -------------------------------------------------------------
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


# --- Evaluation Functions ------------------------------------------------
def eval_base_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target_name = _normalize_text(TARGET_BASE_NAME)
    target_parent = _normalize_text(TARGET_PARENT_PATH)
    for item in _rows(state, "vault_items"):
        if (
            _normalize_text(item.get("name")) == target_name
            and item.get("kind") == "base"
            and _normalize_text(item.get("parent_path") or "") == target_parent
        ):
            return 1.0
    return 0.0


def eval_base_group_by_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target_base = _normalize_text(TARGET_BASE_WITH_MOST_VIEWS)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target_base and item.get("kind") == "base":
            try:
                data = yaml.safe_load(item.get("content") or "") or {}
            except Exception:
                return 0.0
            for v in data.get("views", []) or []:
                if _normalize_text(v.get("name") or "") == _normalize_text(TARGET_VIEW_NAME):
                    gb = v.get("groupBy") or ""
                    return 1.0 if _normalize_text(gb) == _normalize_text(TARGET_GROUP_BY) else 0.0
            return 0.0
    return 0.0


def eval_property_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    new_found = False
    old_found = False
    for pt in _rows(state, "vault_property_types"):
        name = _normalize_text(pt.get("name"))
        if name == _normalize_text(TARGET_NEW_PROPERTY):
            new_found = True
        if name == _normalize_text(TARGET_OLD_PROPERTY):
            old_found = True
    return 1.0 if new_found and not old_found else 0.0


def eval_font_size_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    try:
        return 1.0 if int(rows[0].get("font_size")) == TARGET_FONT_SIZE else 0.0
    except (TypeError, ValueError):
        return 0.0


def eval_template_folder_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("folder")) == _normalize_text(TARGET_TEMPLATE_FOLDER) else 0.0


# --- Grader Entry Point --------------------------------------------------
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
