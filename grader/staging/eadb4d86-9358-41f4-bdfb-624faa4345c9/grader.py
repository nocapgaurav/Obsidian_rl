from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_ACCENT_COLOR = "#4A90D9"
TARGET_CANVAS_NAME = "Component Hierarchy"
TARGET_ATTACHMENTS_FOLDER = "design-tokens"
TARGET_PROPERTY_NAME = "aliases"
TARGET_PROPERTY_TYPE = "tags"
TARGET_BASE_PATH = "Templates/Bases/Albums.base"
TARGET_VIEW_NAME = "Albums"
TARGET_SORT_BY = "file.name"
TARGET_SOURCE_PATH = "03 - Meta/System/Organizational Methods in Obsidian.md"
TARGET_LINK_NAME = "Obsidian"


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
    if not isinstance(value, str):
        if value is None:
            return ""
        value = str(value)
    text = re.sub(r"<[^>]+>", " ", value)
    text = text.replace("\r", " ").replace("\n", " ")
    return " ".join(text.strip().split()).lower()


# --- Evaluation functions -----------------------------------------------
def eval_accent_color_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    actual = _normalize_text(rows[0].get("accent_color"))
    return 1.0 if actual == _normalize_text(TARGET_ACCENT_COLOR) else 0.0


def eval_canvas_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_CANVAS_NAME)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target and item.get("kind") == "canvas":
            return 1.0
    return 0.0


def eval_attachments_folder_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    actual = _normalize_text(rows[0].get("new_attachments_folder"))
    return 1.0 if actual == _normalize_text(TARGET_ATTACHMENTS_FOLDER) else 0.0


def eval_property_type_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for pt in _rows(state, "vault_property_types"):
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_PROPERTY_NAME):
            return 1.0 if _normalize_text(pt.get("type")) == _normalize_text(TARGET_PROPERTY_TYPE) else 0.0
    return 0.0


def eval_base_sort_updated(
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
                            sort_by = s.get("by") or s.get("property") or s.get("column") or ""
                            if sort_by == TARGET_SORT_BY:
                                return 1.0
            return 0.0
    return 0.0


def eval_mention_promoted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_SOURCE_PATH:
            content = item.get("content") or ""
            wikilink = f"[[{TARGET_LINK_NAME}]]"
            return 1.0 if wikilink in content else 0.0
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
