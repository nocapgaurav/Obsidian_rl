from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_NAME = "Voidashi"

TARGET_NOTE_PATH = "References/Blade Runner.md"
TARGET_PROPERTY_KEY = "rating"
TARGET_PROPERTY_VALUE = "9"

TARGET_OLD_NAME = "Product usage analysis"
TARGET_NEW_NAME = "Cost Per Use Analysis"
TARGET_PARENT_PATH = "Notes"

TARGET_BASE_PATH = "Templates/Bases/Everything.base"
TARGET_VIEW_NAME = "All files"
TARGET_SORT_PROPERTY = "file.mtime"

TARGET_SHOW_EXISTING_ONLY = True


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


# --- Eval Functions -----------------------------------------------------
def eval_vault_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == _normalize_text(TARGET_VAULT_NAME):
            return 0.0
    return 1.0


def eval_rating_property_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_NOTE_PATH:
            fm = _parse_frontmatter(item.get("content") or "")
            actual = fm.get(TARGET_PROPERTY_KEY)
            return (
                1.0
                if _normalize_text(actual) == _normalize_text(TARGET_PROPERTY_VALUE)
                else 0.0
            )
    return 0.0


def eval_note_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    found_new = False
    for item in _rows(state, "vault_items"):
        if (
            _normalize_text(item.get("name")) == _normalize_text(TARGET_NEW_NAME)
            and item.get("parent_path") == TARGET_PARENT_PATH
        ):
            found_new = True
            break
    if not found_new:
        return 0.0
    for item in _rows(state, "vault_items"):
        if (
            _normalize_text(item.get("name")) == _normalize_text(TARGET_OLD_NAME)
            and item.get("parent_path") == TARGET_PARENT_PATH
        ):
            return 0.0
    return 1.0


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
            for v in data.get("views", []) or []:
                if v.get("name") == TARGET_VIEW_NAME:
                    sort_list = v.get("sort", []) or []
                    for s in sort_list:
                        if isinstance(s, dict):
                            key = (
                                s.get("by")
                                or s.get("property")
                                or s.get("column")
                                or ""
                            )
                            if key == TARGET_SORT_PROPERTY:
                                return 1.0
            return 0.0
    return 0.0


def eval_quick_switcher_show_existing_only(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "quick_switcher_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("show_existing_only") == TARGET_SHOW_EXISTING_ONLY else 0.0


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
