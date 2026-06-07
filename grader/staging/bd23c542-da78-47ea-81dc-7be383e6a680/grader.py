from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_HUB_NOTE_PATH = "01 - Dashboard/HOME.md"
TARGET_PROPERTY_KEY = "role"
TARGET_PROPERTY_VALUE = "hub"
TARGET_CONTENT_KEYWORD = "zettelkasten"
TARGET_JOURNAL_BASE_PATH = "Templates/Bases/Journal.base"
TARGET_JOURNAL_VIEW_NAME = "Table"
TARGET_SORT_FIELD = "created"
TARGET_EVERGREEN_PATH = "Notes/Evergreen notes turn ideas into objects that you can manipulate.md"
TARGET_LINK_NAME = "Obsidian"
TARGET_EDITING_MODE = "Source mode"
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


def _find_item_by_path(state: Dict[str, Any], path: str):
    for item in _rows(state, "vault_items"):
        if item.get("path") == path:
            return item
    return None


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


def eval_hub_note_role_property(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_HUB_NOTE_PATH)
    if not item:
        return 0.0
    fm = _parse_frontmatter(item.get("content") or "")
    val = fm.get(TARGET_PROPERTY_KEY)
    if val is None:
        return 0.0
    return 1.0 if _normalize_text(val) == _normalize_text(TARGET_PROPERTY_VALUE) else 0.0


def eval_hub_note_zettelkasten_content(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_HUB_NOTE_PATH)
    if not item:
        return 0.0
    content = _normalize_text(item.get("content") or "")
    return 1.0 if _normalize_text(TARGET_CONTENT_KEYWORD) in content else 0.0


def eval_journal_base_sort_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_JOURNAL_BASE_PATH)
    if not item:
        return 0.0
    try:
        data = yaml.safe_load(item.get("content") or "") or {}
    except Exception:
        return 0.0
    for v in data.get("views", []) or []:
        if v.get("name") == TARGET_JOURNAL_VIEW_NAME:
            sort_list = v.get("sort", []) or []
            for s in sort_list:
                if isinstance(s, dict):
                    sort_by = s.get("by") or s.get("column") or s.get("property") or ""
                    if TARGET_SORT_FIELD in sort_by.lower():
                        return 1.0
            return 0.0
    return 0.0


def eval_evergreen_obsidian_wikilink(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_EVERGREEN_PATH)
    if not item:
        return 0.0
    content = item.get("content") or ""
    wikilink = f"[[{TARGET_LINK_NAME}]]"
    return 1.0 if wikilink in content else 0.0


def eval_default_editing_mode(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("default_editing_mode")) == _normalize_text(TARGET_EDITING_MODE) else 0.0


def eval_strict_line_breaks(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    val = rows[0].get("strict_line_breaks")
    if isinstance(val, bool):
        return 1.0 if val == TARGET_STRICT_LINE_BREAKS else 0.0
    if isinstance(val, int):
        return 1.0 if (val != 0) == TARGET_STRICT_LINE_BREAKS else 0.0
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
