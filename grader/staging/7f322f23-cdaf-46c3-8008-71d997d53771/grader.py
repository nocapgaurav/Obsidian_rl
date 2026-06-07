from __future__ import annotations

import json
import re
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_FOLDER_NAME = "Salvaged"
TARGET_BOOKMARK_GROUP_NAME = "Preserved"
TARGET_PROPERTY_NAME = "cssclasses"
TARGET_ATTACHMENTS_FOLDER = "Clean-Assets"
TARGET_ACCENT_COLOR = "#e6a02f"
TARGET_VAULT_ID = 2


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

def eval_folder_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_FOLDER_NAME)
    for item in _rows(state, "vault_items"):
        if (
            _normalize_text(item.get("name")) == target
            and item.get("kind") == "folder"
        ):
            return 1.0
    return 0.0


def eval_bookmark_group_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_BOOKMARK_GROUP_NAME)
    for grp in _rows(state, "bookmark_groups"):
        if _normalize_text(grp.get("name")) == target:
            return 1.0
    return 0.0


def eval_property_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_PROPERTY_NAME)
    for pt in _rows(state, "vault_property_types"):
        if _normalize_text(pt.get("name")) == target:
            return 0.0
    return 1.0


def eval_attachments_folder_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_ATTACHMENTS_FOLDER)
    for row in _rows(state, "files_links_settings"):
        if _normalize_text(row.get("new_attachments_folder")) == target:
            return 1.0
    return 0.0


def eval_accent_color_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_ACCENT_COLOR)
    for row in _rows(state, "appearance_settings"):
        if _normalize_text(row.get("accent_color")) == target:
            return 1.0
    return 0.0


def eval_vault_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if v.get("id") == TARGET_VAULT_ID:
            return 0.0
    return 1.0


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
