from __future__ import annotations

import json
import re
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_FOLDER_SUSPECTS = "Suspects"
TARGET_FOLDER_CRIME_SCENES = "Crime Scenes"
TARGET_FOLDER_RED_HERRINGS = "Red Herrings"
TARGET_BOOKMARK_GROUP = "Evidence Board"
TARGET_TEMPLATE_FOLDER = "Templates"
TARGET_ACCENT_COLOR = "#c06040"
TARGET_STRICT_LINE_BREAKS = True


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


def _find_folder(state: Dict[str, Any], target_name: str) -> bool:
    """Check if a folder with the given name exists in vault_items."""
    target = _normalize_text(target_name)
    for item in _rows(state, "vault_items"):
        if item.get("kind") == "folder" and _normalize_text(item.get("name")) == target:
            return True
    return False


def eval_folder_suspects_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    return 1.0 if _find_folder(state, TARGET_FOLDER_SUSPECTS) else 0.0


def eval_folder_crime_scenes_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    return 1.0 if _find_folder(state, TARGET_FOLDER_CRIME_SCENES) else 0.0


def eval_folder_red_herrings_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    return 1.0 if _find_folder(state, TARGET_FOLDER_RED_HERRINGS) else 0.0


def eval_bookmark_group_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_BOOKMARK_GROUP)
    for grp in _rows(state, "bookmark_groups"):
        if _normalize_text(grp.get("name")) == target:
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


def eval_accent_color_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("accent_color")) == _normalize_text(TARGET_ACCENT_COLOR) else 0.0


def eval_strict_line_breaks_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("strict_line_breaks") == TARGET_STRICT_LINE_BREAKS else 0.0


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
