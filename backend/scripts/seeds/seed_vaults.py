"""Seed the vault registry.

Inserts the canonical vaults (kepano + voidashi) on a fresh DB. Both rows are
created with explicit ids so the rest of the seed pipeline (which inserts
vault_items with hard-coded vault_id values) stays in sync.
"""

from __future__ import annotations

from typing import TypedDict

from app.models.vault_registry import Vault
from sqlalchemy import select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session


class VaultSeed(TypedDict):
    id: int
    # Display name shown in the switcher / manager modal. Capitalized.
    name: str
    # On-disk directory name under backend/seed_data/vaults/. Lowercase
    # because upstream repos use those names — we don't rename the folders.
    dirname: str
    # Cosmetic display path shown in the Vault Manager modal. Kept as a
    # portable string (no machine-specific absolute path) so it reads
    # consistently across contributors' checkouts. The actual on-disk
    # source dir is resolved separately in seed_vault.py via `dirname`.
    path: str
    is_active: bool


# Portable parent path for the bundled seed vaults. This is metadata-only
# (the modal label); resolution to the real on-disk source happens via
# `dirname` against backend/seed_data/vaults/.
_PORTABLE_PARENT = "<repo>/backend/seed_data/vaults"


# Order matters: id values are referenced by seed_vault.py + the alembic
# backfill migration. Don't reorder without updating those.
VAULT_SEEDS: list[VaultSeed] = [
    {
        "id": 1,
        "name": "Kepano",
        "dirname": "kepano",
        "path": f"{_PORTABLE_PARENT}/kepano",
        "is_active": True,
    },
    {
        "id": 2,
        "name": "Voidashi",
        "dirname": "voidashi",
        "path": f"{_PORTABLE_PARENT}/voidashi",
        "is_active": False,
    },
]


def seed_vaults(db: Session) -> None:
    """Upsert the canonical vault registry rows.

    Per-row idempotent and upsert-style. The migration inserts a lowercase
    'kepano' row at id=1 to make the backfill happy; this seeder upgrades
    the display name to the canonical capitalized form and ensures every
    canonical vault exists. Safe to run repeatedly.
    """

    print("  → Seeding Vault registry...")

    try:
        existing: dict[int, Vault] = {
            v.id: v for v in db.execute(select(Vault)).scalars().all()
        }
    except OperationalError as e:
        if "no such table" in str(e).lower():
            print("    ⚠ vaults table does not exist; run migrations first")
            return
        raise

    actions: list[str] = []
    for v in VAULT_SEEDS:
        row = existing.get(v["id"])
        if row is None:
            db.add(
                Vault(
                    id=v["id"],
                    name=v["name"],
                    path=v["path"],
                    is_active=v["is_active"],
                )
            )
            actions.append(f"+{v['name']}")
        else:
            changes = []
            if row.name != v["name"]:
                row.name = v["name"]
                changes.append("name")
            if row.path != v["path"]:
                row.path = v["path"]
                changes.append("path")
            if changes:
                actions.append(f"~{v['name']} ({','.join(changes)})")

    db.flush()
    if actions:
        print(f"    ✓ Vault registry: {', '.join(actions)}")
    else:
        print("    ⚠ Vault registry already in canonical state")
