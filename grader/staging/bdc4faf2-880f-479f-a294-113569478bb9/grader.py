from __future__ import annotations

import json
import re
from typing import Any, Dict

import yaml

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_NOTE_NAME = "General guide"
TARGET_CONTENT_KEYWORDS = [
    "welcome to the team knowledge base",
    "review all sections before your first week ends",
]

TARGET_OLD_PROPERTY = "aliases"
TARGET_NEW_PROPERTY = "alternate_names"

TARGET_BASE_NAME = "Recipes"
TARGET_VIEW_NAME = "Recipes"
TARGET_LIMIT = 10

TARGET_FONT_SIZE = 18

TARGET_ATTACHMENTS_FOLDER = "Workshop/Resources"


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


def _contains_keywords(text: Any, keywords: list) -> bool:
    """Check if text contains all specified keyword phrases."""
    if not text:
        return False
    normalized = _normalize_text(text)
    return all(_normalize_text(kw) in normalized for kw in keywords)


# --- Eval Functions -----------------------------------------------------
def eval_note_content_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if (
            _normalize_text(item.get("name")) == _normalize_text(TARGET_NOTE_NAME)
            and item.get("kind") == "markdown"
        ):
            return 1.0 if _contains_keywords(item.get("content"), TARGET_CONTENT_KEYWORDS) else 0.0
    return 0.0


def eval_property_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    new_found = False
    old_found = False
    for pt in _rows(state, "vault_property_types"):
        name_norm = _normalize_text(pt.get("name"))
        if name_norm == _normalize_text(TARGET_NEW_PROPERTY):
            new_found = True
        if name_norm == _normalize_text(TARGET_OLD_PROPERTY):
            old_found = True
    return 1.0 if new_found and not old_found else 0.0


def eval_base_view_limit(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if (
            item.get("kind") == "base"
            and _normalize_text(item.get("name")) == _normalize_text(TARGET_BASE_NAME)
        ):
            try:
                data = yaml.safe_load(item.get("content") or "") or {}
            except Exception:
                return 0.0
            for v in data.get("views", []) or []:
                if v.get("name") == TARGET_VIEW_NAME:
                    return 1.0 if v.get("limit") == TARGET_LIMIT else 0.0
            return 0.0
    return 0.0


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


def eval_attachments_folder_path(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("new_attachments_folder"))
        == _normalize_text(TARGET_ATTACHMENTS_FOLDER)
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
