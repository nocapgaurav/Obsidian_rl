from __future__ import annotations

import json
import re
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_BOOKMARK_PATH = "Notes/Product usage analysis.md"
TARGET_TEMPLATE_FOLDER = "Templates"
TARGET_PROPERTY_NAME = "cssclasses"
TARGET_COMMAND_ID = "workspace:close"
TARGET_ATTACHMENT_LOCATION = "Same folder as current file"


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


def eval_file_bookmark_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target_id = None
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("path")) == _normalize_text(TARGET_BOOKMARK_PATH):
            target_id = item.get("id")
            break
    if target_id is None:
        return 0.0
    for bm in _rows(state, "bookmarks"):
        if bm.get("vault_item_id") == target_id and bm.get("kind") == "file":
            return 1.0
    return 0.0


def eval_template_folder_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("folder")) == _normalize_text(TARGET_TEMPLATE_FOLDER) else 0.0


def eval_property_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for pt in _rows(state, "vault_property_types"):
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_PROPERTY_NAME):
            return 0.0
    return 1.0


def eval_hotkey_binding_removed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for ho in _rows(state, "hotkey_overrides"):
        if ho.get("command_id") == TARGET_COMMAND_ID:
            raw = ho.get("bindings_json")
            if raw is None:
                return 1.0
            try:
                bindings = json.loads(raw) if isinstance(raw, str) else raw
            except (json.JSONDecodeError, TypeError):
                return 0.0
            return 1.0 if isinstance(bindings, list) and len(bindings) == 0 else 0.0
    return 0.0


def eval_attachment_location_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("default_location_new_attachments")) == _normalize_text(TARGET_ATTACHMENT_LOCATION) else 0.0


def eval_show_existing_only_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "quick_switcher_settings")
    if not rows:
        return 0.0
    val = rows[0].get("show_existing_only")
    return 1.0 if val is True or val == 1 else 0.0


def eval_reading_view_preview_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "page_preview_settings")
    if not rows:
        return 0.0
    val = rows[0].get("reading_view")
    return 1.0 if val is True or val == 1 else 0.0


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
