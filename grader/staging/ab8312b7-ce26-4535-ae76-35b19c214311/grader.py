from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_NOTE_PATH = "Readme.md"
TARGET_PROPERTY_KEY = "note-type"
TARGET_PROPERTY_VALUE = "moc"
TARGET_CONTENT_KEYWORD = "zettelkasten"
TARGET_LINK_NAME = "Obsidian"
TARGET_BASE_PATH = "Templates/Bases/Albums.base"
TARGET_VIEW_NAME = "Albums"
TARGET_SORT_FIELD = "created"
TARGET_EDITING_MODE = "Source mode"
TARGET_STRICT_LINE_BREAKS = True
TARGET_ZOOM_LEVEL = 110
TARGET_SEARCH_CONTEXT = True
TARGET_HOTKEY_COMMAND = "editor:toggle-highlight"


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
    """Find a vault item by its exact path."""
    for item in _rows(state, "vault_items"):
        if item.get("path") == path:
            return item
    return None


def _parse_frontmatter(content: str) -> dict:
    """Extract YAML frontmatter from note content."""
    if not content or not content.startswith("---"):
        return {}
    parts = content.split("---", 2)
    if len(parts) < 3:
        return {}
    try:
        return yaml.safe_load(parts[1]) or {}
    except Exception:
        return {}


def _to_bool(val: Any) -> bool:
    """Convert various truthy representations to bool."""
    if isinstance(val, bool):
        return val
    if isinstance(val, int):
        return val != 0
    if isinstance(val, str):
        return val.lower() in ("true", "1", "yes")
    return False


# --- Eval Functions (one per criterion) ---------------------------------

def eval_readme_note_type_property(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_NOTE_PATH)
    if not item:
        return 0.0
    fm = _parse_frontmatter(item.get("content") or "")
    val = fm.get(TARGET_PROPERTY_KEY)
    if val is None:
        return 0.0
    return 1.0 if _normalize_text(val) == _normalize_text(TARGET_PROPERTY_VALUE) else 0.0


def eval_readme_zettelkasten_content(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_NOTE_PATH)
    if not item:
        return 0.0
    content = _normalize_text(item.get("content") or "")
    return 1.0 if _normalize_text(TARGET_CONTENT_KEYWORD) in content else 0.0


def eval_readme_obsidian_wikilink(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_NOTE_PATH)
    if not item:
        return 0.0
    content = item.get("content") or ""
    wikilink = f"[[{TARGET_LINK_NAME}]]"
    return 1.0 if wikilink in content else 0.0


def eval_albums_base_sort_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_BASE_PATH)
    if not item:
        return 0.0
    try:
        data = yaml.safe_load(item.get("content") or "") or {}
    except Exception:
        return 0.0
    for v in data.get("views", []) or []:
        if v.get("name") == TARGET_VIEW_NAME:
            sort_list = v.get("sort", []) or []
            for s in sort_list:
                if isinstance(s, dict):
                    sort_by = s.get("by") or s.get("column") or s.get("property") or ""
                    if TARGET_SORT_FIELD in sort_by.lower():
                        return 1.0
            return 0.0
    return 0.0


def eval_default_editing_mode_source(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("default_editing_mode")) == _normalize_text(TARGET_EDITING_MODE) else 0.0


def eval_strict_line_breaks_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    val = rows[0].get("strict_line_breaks")
    return 1.0 if _to_bool(val) == TARGET_STRICT_LINE_BREAKS else 0.0


def eval_zoom_level_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    try:
        return 1.0 if int(rows[0].get("zoom_level")) == TARGET_ZOOM_LEVEL else 0.0
    except (TypeError, ValueError):
        return 0.0


def eval_search_show_more_context(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "search_preferences")
    if not rows:
        return 0.0
    val = rows[0].get("show_more_context")
    return 1.0 if _to_bool(val) == TARGET_SEARCH_CONTEXT else 0.0


def eval_highlight_hotkey_bound(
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
