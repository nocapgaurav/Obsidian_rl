"""Seed vault items from one or more bundled on-disk Obsidian vaults.

Walks `backend/seed_data/vaults/<vault_name>/` and inserts one `VaultItem`
row per folder / markdown / base file, tagged with the provided `vault_id`.
Binary attachments (images, PDFs) are shipped on disk but NOT loaded into
the DB — see ATTRIBUTION.md.

Run via `scripts/seed.py` which calls `seed_vault(db)` (loops the canonical
seed set) — or `seed_one_vault(db, name, vault_id)` for a single vault.
"""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

from app.models import VaultItem
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from scripts.seeds.seed_vaults import VAULT_SEEDS

# Map disk extensions to VaultItem.kind values used by the API/UI.
_EXT_KIND: dict[str, str] = {
    ".md": "markdown",
    ".base": "base",
    ".canvas": "canvas",
}

# Top-level files in the vault folder that are metadata about the bundle
# itself, not vault content. They live next to the vault on disk but should
# not appear in the file tree.
_BUNDLE_FILES = {"LICENSE", "ATTRIBUTION.md"}

VAULTS_ROOT: Path = Path(__file__).resolve().parents[2] / "seed_data" / "vaults"


def _kind_for(path: Path) -> str | None:
    """Return the VaultItem.kind for a file, or None if it should be skipped."""
    return _EXT_KIND.get(path.suffix.lower())


def _iter_vault_entries(
    root: Path,
) -> Iterator[tuple[str, str, str | None]]:
    """Yield (rel_path, kind, content) tuples for every folder/file we want to seed.

    Folders are yielded before their children so FK-style parent_path lookups
    in consumers stay valid (we don't have a real FK, but it keeps inserts
    deterministic and the file tree builds top-down). Empty folders — and
    folders that contain only empty subfolders — are skipped, so a starter
    template's placeholder scaffold doesn't clutter the file tree.
    """
    # First pass: walk the tree, decide which folders have any file in them
    # (transitively). We materialize the walk so the second pass can emit
    # the entries in the same deterministic order.
    walk = list(_sorted_walk(root))
    populated: set[str] = set()
    for dirpath, _dirnames, filenames in walk:
        has_real_file = any(
            (not f.startswith("."))
            and (f not in _BUNDLE_FILES)
            and (_kind_for(dirpath / f) is not None)
            for f in filenames
        )
        if not has_real_file:
            continue
        # Mark this folder and every ancestor up to the root as populated.
        rel = dirpath.relative_to(root)
        if rel == Path("."):
            continue
        cur = rel
        while True:
            populated.add(cur.as_posix())
            if cur.parent == Path("."):
                break
            cur = cur.parent

    for dirpath, _dirnames, filenames in walk:
        dir_rel = dirpath.relative_to(root)

        # Yield the directory itself (skip the vault root, and skip folders
        # that have no files anywhere underneath them).
        if dir_rel != Path(".") and dir_rel.as_posix() in populated:
            yield dir_rel.as_posix(), "folder", None

        for fname in filenames:
            if fname.startswith(".") or fname in _BUNDLE_FILES:
                continue
            fpath = dirpath / fname
            kind = _kind_for(fpath)
            if kind is None:
                # Attachments (images/pdfs) and anything else we don't model yet.
                continue
            try:
                content = fpath.read_text(encoding="utf-8")
            except UnicodeDecodeError:
                continue
            rel = (dir_rel / fname).as_posix() if dir_rel != Path(".") else fname
            yield rel, kind, content


def _sorted_walk(
    root: Path,
) -> Iterator[tuple[Path, list[str], list[str]]]:
    """Deterministic os.walk that skips dotted directories at every level."""
    stack: list[Path] = [root]
    while stack:
        current = stack.pop()
        try:
            entries = sorted(current.iterdir(), key=lambda p: p.name.lower())
        except FileNotFoundError:
            continue
        dirs = [p for p in entries if p.is_dir() and not p.name.startswith(".")]
        files = [p.name for p in entries if p.is_file()]
        yield current, [p.name for p in dirs], files
        # Push in reverse so popping yields alphabetical order.
        for d in reversed(dirs):
            stack.append(d)


def seed_one_vault(db: Session, dirname: str, vault_id: int) -> dict[str, int]:
    """Seed a single vault's items from `backend/seed_data/vaults/<dirname>/`.

    Returns per-kind counts. The `dirname` is the on-disk folder name (lower-
    case to match upstream repos); the registry's `name` field can differ.
    """
    source = VAULTS_ROOT / dirname
    if not source.is_dir():
        print(f"    ⚠ Source vault not found at {source}; nothing to seed")
        return {}

    counts: dict[str, int] = {"folder": 0, "markdown": 0, "base": 0, "canvas": 0}

    for rel_path, kind, content in _iter_vault_entries(source):
        parts = rel_path.split("/")
        basename = parts[-1]
        parent_path = "/".join(parts[:-1])  # "" when at root
        # Match the create endpoint's convention: name is the basename WITHOUT
        # extension (path keeps the extension). Backlinks/outgoing match by
        # name.in_(extracted_link_targets), and those targets never include the
        # extension — so storing name with `.md` here would break the join.
        if kind == "folder":
            name = basename
        else:
            name = basename.rsplit(".", 1)[0] if "." in basename else basename
        db.add(
            VaultItem(
                vault_id=vault_id,
                path=rel_path,
                name=name,
                parent_path=parent_path,
                kind=kind,
                content=content,
            )
        )
        counts[kind] = counts.get(kind, 0) + 1

    return counts


def seed_vault(db: Session) -> None:
    """Insert every canonical vault's items into vault_items.

    Idempotent at the table level: if vault_items already has rows, the whole
    operation is skipped (use --reset to re-seed).
    """

    print("  → Seeding Vault items...")

    try:
        if db.query(VaultItem).count() > 0:
            print("    ⚠ vault_items already populated; skipping (use --reset to re-seed)")
            return
    except OperationalError as e:
        if "no such table" in str(e).lower():
            print("    ⚠ vault_items table does not exist; run migrations first")
            return
        raise

    for v in VAULT_SEEDS:
        counts = seed_one_vault(db, v["dirname"], v["id"])
        if not counts:
            continue
        summary = ", ".join(f"{n} {k}" for k, n in counts.items() if n)
        print(f"    ✓ {v['name']} (vault_id={v['id']}) — {summary}")
