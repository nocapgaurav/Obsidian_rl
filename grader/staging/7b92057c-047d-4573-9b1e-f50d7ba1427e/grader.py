from __future__ import annotations

import json
import re
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_NAME = "Platform Engineering"
TARGET_CONTENT_KEYWORDS = ["weekly standup process", "shared templates library"]
TARGET_HOTKEY_COMMAND = "templates:insert"
TARGET_DAILY_NOTES_LOCATION = "Daily"
TARGET_TEMPLATE_FOLDER = "Playbooks"
TARGET_TAB_TITLE_BAR = False
TARGET_INDENT_WIDTH = 2


# --- Helpers (mandatory) ------------------------------------------------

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


# --- Domain helpers ------------------------------------------------------

def _contains_keywords(text: Any, keywords: list) -> bool:
    if not text:
        return False
    normalized = _normalize_text(text)
    return all(_normalize_text(kw) in normalized for kw in keywords)


def _find_vault_by_name(state: Dict[str, Any], name: str):
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == _normalize_text(name):
            return v
    return None


def _find_welcome_note(state: Dict[str, Any], vault_id: int):
    for item in _rows(state, "vault_items"):
        if item.get("vault_id") == vault_id and _normalize_text(item.get("name")) == "welcome":
            return item
    return None


# --- Eval Functions (one per criterion) ----------------------------------

def eval_vault_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    vault = _find_vault_by_name(state, TARGET_VAULT_NAME)
    return 1.0 if vault else 0.0


def eval_welcome_note_content(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    vault = _find_vault_by_name(state, TARGET_VAULT_NAME)
    if not vault:
        return 0.0
    note = _find_welcome_note(state, vault.get("id"))
    if not note:
        return 0.0
    return 1.0 if _contains_keywords(note.get("content"), TARGET_CONTENT_KEYWORDS) else 0.0


def eval_welcome_note_bookmarked(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    vault = _find_vault_by_name(state, TARGET_VAULT_NAME)
    if not vault:
        return 0.0
    note = _find_welcome_note(state, vault.get("id"))
    if not note:
        return 0.0
    note_id = note.get("id")
    for bm in _rows(state, "bookmarks"):
        if bm.get("vault_item_id") == note_id and bm.get("kind") == "file":
            return 1.0
    return 0.0


def eval_hotkey_binding_added(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for ho in _rows(state, "hotkey_overrides"):
        if ho.get("command_id") == TARGET_HOTKEY_COMMAND:
            raw = ho.get("bindings_json")
            if raw is None:
                return 0.0
            try:
                bindings = json.loads(raw) if isinstance(raw, str) else raw
            except (json.JSONDecodeError, TypeError):
                return 0.0
            return 1.0 if isinstance(bindings, list) and len(bindings) > 0 else 0.0
    return 0.0


def eval_daily_notes_location_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "daily_notes_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("new_file_location")) == _normalize_text(TARGET_DAILY_NOTES_LOCATION) else 0.0


def eval_template_folder_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("folder")) == _normalize_text(TARGET_TEMPLATE_FOLDER) else 0.0


def eval_tab_title_bar_hidden(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("show_tab_title_bar") == TARGET_TAB_TITLE_BAR else 0.0


def eval_indent_width_changed(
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


# --- Entry Point ---------------------------------------------------------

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
