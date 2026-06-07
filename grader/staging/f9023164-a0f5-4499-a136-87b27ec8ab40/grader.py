from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_NAME = "Voidashi"
TARGET_ITEM_NAME = "Minimal Theme"
TARGET_NEW_PARENT_PATH = "References"
TARGET_BOOKMARK_ITEM_NAME = "Blade Runner"
TARGET_OLD_PROPERTY_NAME = "cssclasses"
TARGET_NEW_PROPERTY_NAME = "styles"
TARGET_BASE_PATH = "Templates/Bases/Albums.base"
TARGET_VIEW_NAME = "Albums"
TARGET_GROUP_BY = "artist"
TARGET_ACCENT_COLOR = "#059669"
TARGET_DEFAULT_FILE = "New note"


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
def eval_vault_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == _normalize_text(TARGET_VAULT_NAME):
            return 0.0
    return 1.0


def eval_vault_item_moved(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == _normalize_text(TARGET_ITEM_NAME):
            return (
                1.0
                if _normalize_text(item.get("parent_path"))
                == _normalize_text(TARGET_NEW_PARENT_PATH)
                else 0.0
            )
    return 0.0


def eval_file_bookmark_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target_item_id = None
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == _normalize_text(
            TARGET_BOOKMARK_ITEM_NAME
        ):
            target_item_id = item.get("id")
            break
    if target_item_id is None:
        return 0.0
    for bm in _rows(state, "bookmarks"):
        if bm.get("vault_item_id") == target_item_id and bm.get("kind") == "file":
            return 1.0
    return 0.0


def eval_property_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    new_found = False
    old_found = False
    for pt in _rows(state, "vault_property_types"):
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_NEW_PROPERTY_NAME):
            new_found = True
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_OLD_PROPERTY_NAME):
            old_found = True
    return 1.0 if new_found and not old_found else 0.0


def eval_base_group_by_set(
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
                    return (
                        1.0
                        if _normalize_text(v.get("groupBy"))
                        == _normalize_text(TARGET_GROUP_BY)
                        else 0.0
                    )
            return 0.0
    return 0.0


def eval_accent_color_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("accent_color"))
        == _normalize_text(TARGET_ACCENT_COLOR)
        else 0.0
    )


def eval_default_file_on_startup(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("default_file_to_open"))
        == _normalize_text(TARGET_DEFAULT_FILE)
        else 0.0
    )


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
