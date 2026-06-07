from __future__ import annotations

import json
import re
from typing import Any, Dict

import yaml

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_NAME = "Voidashi"
TARGET_ORIGINAL_ITEM_NAME = "Untitled"
TARGET_NEW_ITEM_NAME = "Quick Notes"
TARGET_DEFAULT_FILE_TO_OPEN = "New note"
TARGET_BASE_PATH = "Templates/Bases/Journal.base"
TARGET_VIEW_NAME = "Table"
TARGET_SORT_BY_VARIANTS = ("created", "note.created")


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


# --- Eval functions (one per criterion) ---------------------------------

def eval_vault_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == _normalize_text(TARGET_VAULT_NAME):
            return 0.0
    return 1.0


def eval_vault_item_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    found_new = False
    found_old = False
    for item in _rows(state, "vault_items"):
        if item.get("vault_id") != 1:
            continue
        if _normalize_text(item.get("parent_path")) != "":
            continue
        name = _normalize_text(item.get("name"))
        if name == _normalize_text(TARGET_NEW_ITEM_NAME):
            found_new = True
        if name == _normalize_text(TARGET_ORIGINAL_ITEM_NAME):
            found_old = True
    return 1.0 if found_new and not found_old else 0.0


def eval_show_existing_only(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "quick_switcher_settings")
    if not rows:
        return 0.0
    val = rows[0].get("show_existing_only")
    if isinstance(val, bool):
        return 1.0 if val else 0.0
    if isinstance(val, int):
        return 1.0 if val == 1 else 0.0
    return 0.0


def eval_default_file_to_open(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("default_file_to_open"))
        == _normalize_text(TARGET_DEFAULT_FILE_TO_OPEN)
        else 0.0
    )


def eval_base_sort_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("path")) != _normalize_text(TARGET_BASE_PATH):
            continue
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
                    sort_key = (
                        s.get("by") or s.get("property") or s.get("column") or ""
                    )
                    if sort_key in TARGET_SORT_BY_VARIANTS:
                        return 1.0
        return 0.0
    return 0.0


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
