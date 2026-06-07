from __future__ import annotations

import json
import re
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_NAME = "Platform Engineering"
TARGET_CONTENT_KEYWORDS = ["architecture decisions", "runbooks", "onboarding checklists"]
TARGET_DAILY_NOTES_LOCATION = "Standups"
TARGET_TEMPLATE_FOLDER = "Team Templates"
TARGET_INDENT_WIDTH = 2
TARGET_SHOW_TAB_TITLE_BAR = False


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
    if not text:
        return False
    normalized = _normalize_text(text)
    return all(_normalize_text(kw) in normalized for kw in keywords)


def _find_target_vault(state: Dict[str, Any]) -> Any:
    target = _normalize_text(TARGET_VAULT_NAME)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == target:
            return v
    return None


def _find_welcome_note(state: Dict[str, Any], vault: Any) -> Any:
    if not vault:
        return None
    vault_id = vault.get("id")
    for item in _rows(state, "vault_items"):
        if item.get("vault_id") == vault_id and _normalize_text(item.get("name")) == "welcome":
            return item
    return None


def eval_vault_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    return 1.0 if _find_target_vault(state) is not None else 0.0


def eval_welcome_note_content(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    vault = _find_target_vault(state)
    note = _find_welcome_note(state, vault)
    if not note:
        return 0.0
    return 1.0 if _contains_keywords(note.get("content"), TARGET_CONTENT_KEYWORDS) else 0.0


def eval_welcome_note_bookmarked(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    vault = _find_target_vault(state)
    note = _find_welcome_note(state, vault)
    if not note:
        return 0.0
    note_id = note.get("id")
    for bm in _rows(state, "bookmarks"):
        if bm.get("vault_item_id") == note_id and bm.get("kind") == "file":
            return 1.0
    return 0.0


def eval_daily_notes_location(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "daily_notes_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("new_file_location")) == _normalize_text(TARGET_DAILY_NOTES_LOCATION) else 0.0


def eval_template_folder_location(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("folder")) == _normalize_text(TARGET_TEMPLATE_FOLDER) else 0.0


def eval_indent_visual_width(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    try:
        return 1.0 if int(rows[0].get("indent_visual_width")) == TARGET_INDENT_WIDTH else 0.0
    except (TypeError, ValueError):
        return 0.0


def eval_tab_title_bar_hidden(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("show_tab_title_bar") == TARGET_SHOW_TAB_TITLE_BAR else 0.0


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
