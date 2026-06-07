"""Filesystem-backed Obsidian vault reader.

The vault lives at backend/data/vault/. Files keep their extensions on disk
(.md, .canvas, .base, etc.) and the service exposes them through a tree that
matches the shape Obsidian uses in its file explorer.
"""

from __future__ import annotations

from pathlib import Path
from typing import Optional

from app.config import settings
from app.schemas.vault import FileKind, NoteResponse, VaultEntry, VaultTreeResponse

# Root for the on-disk vault.
VAULT_ROOT: Path = settings.database_path.parent / "vault"


# Map file extensions to the typed kinds the frontend renders differently.
_EXT_KIND: dict[str, FileKind] = {
    "md": "note",
    "markdown": "note",
    "canvas": "canvas",
    "base": "base",
    "png": "image",
    "jpg": "image",
    "jpeg": "image",
    "gif": "image",
    "webp": "image",
    "svg": "image",
    "pdf": "pdf",
}


def _classify(path: Path) -> tuple[FileKind, Optional[str]]:
    if path.is_dir():
        return "folder", None
    ext = path.suffix.lstrip(".").lower()
    kind = _EXT_KIND.get(ext, "other")
    return kind, ext or None


def _entry_for(path: Path, root: Path, *, with_children: bool) -> VaultEntry:
    rel = path.relative_to(root).as_posix() if path != root else ""
    kind, ext = _classify(path)
    stat = path.stat()

    children: Optional[list[VaultEntry]] = None
    if with_children and path.is_dir():
        children = []
        for child in sorted(
            path.iterdir(),
            # Folders first, then alphabetic — matches Obsidian's default.
            key=lambda p: (not p.is_dir(), p.name.lower()),
        ):
            if child.name.startswith("."):
                continue
            children.append(_entry_for(child, root, with_children=True))

    return VaultEntry(
        name=path.name if rel else "/",
        path=rel,
        type=kind,
        extension=ext,
        size=None if path.is_dir() else stat.st_size,
        modified=stat.st_mtime,
        children=children,
    )


def ensure_vault() -> Path:
    """Guarantee the vault directory exists and return its absolute path."""

    VAULT_ROOT.mkdir(parents=True, exist_ok=True)
    return VAULT_ROOT


def get_tree() -> VaultTreeResponse:
    """Return the entire vault tree rooted at the vault directory."""

    root = ensure_vault()
    return VaultTreeResponse(root=_entry_for(root, root, with_children=True))


def _resolve_safe(rel_path: str) -> Path:
    """Resolve `rel_path` inside the vault, rejecting traversal attempts."""

    if not rel_path or rel_path.startswith("/") or ".." in Path(rel_path).parts:
        raise ValueError("Invalid vault path.")
    root = ensure_vault().resolve()
    target = (root / rel_path).resolve()
    if root not in target.parents and target != root:
        raise ValueError("Path escapes vault root.")
    return target


def get_note(rel_path: str) -> NoteResponse:
    """Return the content + metadata for a single note."""

    target = _resolve_safe(rel_path)
    if not target.exists():
        raise FileNotFoundError(rel_path)
    if target.is_dir():
        raise IsADirectoryError(rel_path)

    kind, ext = _classify(target)
    stat = target.stat()
    try:
        content = target.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        # Binary files — return empty string; the frontend can fetch the raw
        # bytes from a separate endpoint when we add it.
        content = ""

    return NoteResponse(
        path=rel_path,
        name=target.name,
        type=kind,
        extension=ext,
        content=content,
        size=stat.st_size,
        modified=stat.st_mtime,
        created=stat.st_ctime,
    )


def save_note(rel_path: str, content: str) -> NoteResponse:
    """Overwrite a text note's contents. Creates the file if missing."""

    target = _resolve_safe(rel_path)
    if target.exists() and target.is_dir():
        raise IsADirectoryError(rel_path)

    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content, encoding="utf-8")
    return get_note(rel_path)


def rename_note(rel_path: str, new_name: str) -> NoteResponse:
    """Rename the file at `rel_path` to `new_name` within its current folder.

    The new name must be a bare filename (no slashes), non-empty, and may not
    point outside the vault root. Returns metadata for the renamed file.
    """

    target = _resolve_safe(rel_path)
    if not target.exists():
        raise FileNotFoundError(rel_path)
    if target.is_dir():
        raise IsADirectoryError(rel_path)

    name = new_name.strip()
    if not name or "/" in name or "\\" in name or name in (".", ".."):
        raise ValueError("Invalid filename.")

    new_target = target.parent / name
    root = ensure_vault().resolve()
    new_resolved = new_target.resolve()
    if root != new_resolved and root not in new_resolved.parents:
        raise ValueError("Path escapes vault root.")
    if new_target.exists() and new_target.resolve() != target.resolve():
        raise FileExistsError(name)

    target.rename(new_target)
    new_rel = new_target.relative_to(root).as_posix()
    return get_note(new_rel)
