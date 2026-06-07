from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_CANVAS_NAME = "Q3 Roadmap"
TARGET_NOTE_PATH = "Notes/Minimal Theme.md"
TARGET_PROPERTY_KEY = "phase"
TARGET_COLOR_SCHEME = "Light"
TARGET_DEFAULT_VIEW = "Reading view"
TARGET_BASE_PATH = "Templates/Bases/Projects.base"
TARGET_VIEW_NAME = "Table"
TARGET_SORT_FIELD = "type"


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


def _parse_frontmatter(content: str) -> dict:
    if not content or not content.startswith("---"):
        return {}
    parts = content.split("---", 2)
    if len(parts) < 3:
        return {}
    try:
        return yaml.safe_load(parts[1]) or {}
    except Exception:
        return {}


def _find_item_by_path(state: Dict[str, Any], path: str) -> dict:
    for item in _rows(state, "vault_items"):
        if item.get("path") == path:
            return item
    return {}


# --- Evaluation Functions -----------------------------------------------
def eval_canvas_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_CANVAS_NAME)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target and item.get("kind") == "canvas":
            return 1.0
    return 0.0


def eval_property_added(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_NOTE_PATH)
    if not item:
        return 0.0
    fm = _parse_frontmatter(item.get("content") or "")
    return 1.0 if TARGET_PROPERTY_KEY in fm else 0.0


def eval_base_color_scheme(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("base_color_scheme")) == _normalize_text(TARGET_COLOR_SCHEME) else 0.0


def eval_default_view_new_tabs(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("default_view_new_tabs")) == _normalize_text(TARGET_DEFAULT_VIEW) else 0.0


def eval_base_sort_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_BASE_PATH)
    if not item:
        return 0.0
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
                key = (s.get("by") or s.get("column") or s.get("property") or "")
                key_normalized = key.lower().replace("note.", "").strip()
                if key_normalized == TARGET_SORT_FIELD:
                    return 1.0
            return 0.0
    return 0.0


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
