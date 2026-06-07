from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_NAME = "Voidashi"
TARGET_FOLDER_NAME = "Wiki"
TARGET_STRICT_LINE_BREAKS = True
TARGET_READING_VIEW = True
TARGET_DATE_FORMAT = "DD-MM-YYYY"
TARGET_ACCENT_COLOR = "#e93147"
TARGET_NOTE_PATH = "Notes/Evergreen notes turn ideas into objects that you can manipulate.md"
TARGET_PROPERTY_KEY = "status"


def _unwrap_state(current_state: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(current_state, dict):
        return {}
    state = current_state.get("state")
    if isinstance(state, dict):
        return state
    return current_state


def _rows(state: Dict[str, Any], table: str) -> list:
    return state.get(table) or []


def _normalize_text(value: Any) -> str:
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


def eval_vault_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == _normalize_text(TARGET_VAULT_NAME):
            return 0.0
    return 1.0


def eval_folder_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if (
            _normalize_text(item.get("name")) == _normalize_text(TARGET_FOLDER_NAME)
            and item.get("kind") == "folder"
        ):
            return 1.0
    return 0.0


def eval_strict_line_breaks_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("strict_line_breaks") == TARGET_STRICT_LINE_BREAKS else 0.0


def eval_reading_view_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "page_preview_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("reading_view") == TARGET_READING_VIEW else 0.0


def eval_date_format_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    actual = rows[0].get("date_format") or ""
    return 1.0 if str(actual).strip() == str(TARGET_DATE_FORMAT).strip() else 0.0


def eval_accent_color_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("accent_color")) == _normalize_text(TARGET_ACCENT_COLOR)
        else 0.0
    )


def eval_property_removed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_NOTE_PATH:
            fm = _parse_frontmatter(item.get("content") or "")
            return 1.0 if TARGET_PROPERTY_KEY not in fm else 0.0
    return 0.0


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
