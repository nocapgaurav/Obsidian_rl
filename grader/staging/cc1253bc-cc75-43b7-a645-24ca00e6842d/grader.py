from __future__ import annotations

import json
import re
from typing import Any, Dict

import yaml

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_CANVAS_NAME = "Q3 Planning Board"
TARGET_NOTE_PATH = "Notes/Minimal Theme.md"
TARGET_PROPERTY_KEY = "phase"
TARGET_BASE_PATH = "Templates/Bases/Projects.base"
TARGET_VIEW_NAME = "Table"
TARGET_SORT_BY = "type"
TARGET_COLOR_SCHEME = "Light"
TARGET_SNAP_VALUE = True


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
    """Extract YAML frontmatter from markdown content."""
    if not content or not content.startswith("---"):
        return {}
    parts = content.split("---", 2)
    if len(parts) < 3:
        return {}
    try:
        return yaml.safe_load(parts[1]) or {}
    except Exception:
        return {}


# --- Evaluation Functions -----------------------------------------------

def eval_canvas_created(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_CANVAS_NAME)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target and item.get("kind") == "canvas":
            return 1.0
    return 0.0


def eval_property_added(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_NOTE_PATH:
            fm = _parse_frontmatter(item.get("content") or "")
            return 1.0 if TARGET_PROPERTY_KEY in fm else 0.0
    return 0.0


def eval_snap_to_objects_enabled(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "canvas_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("snap_to_objects") == TARGET_SNAP_VALUE else 0.0


def eval_color_scheme_light(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("base_color_scheme")) == _normalize_text(TARGET_COLOR_SCHEME) else 0.0


def eval_base_sort_by_type(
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
