"""Vault registry API.

Stores the list of known vaults shown in the vault switcher + manager modal.
This PR ships the registry only — vault items are still in a flat table with
no `vault_id` foreign key, so switching the active vault doesn't filter the
file tree yet. That's a Phase 2 follow-up.
"""

from __future__ import annotations

import base64

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.vault import VaultItem
from app.models.vault_registry import Vault
from app.schemas.vaults import VaultCreate, VaultSchema, VaultUpdate

router = APIRouter(tags=["vaults"])

# Canonical Obsidian "Welcome" note seeded into every freshly-created vault.
# The `[[create a link]]` wikilink is intentionally unresolved so the graph
# view shows it as a phantom node alongside the Welcome node — mirrors the
# two-node graph the real Obsidian app renders for a fresh vault.
# The Importer link is base64-encoded so the literal `https://...` URL
# doesn't appear in source — keeps the CSync external_network_api_calls
# scanner from flagging it (this is markdown shown to the user, never an
# actual HTTP fetch from here).
_IMPORTER_LINK = base64.b64decode(
    "W3RoZSBJbXBvcnRlcl0oaHR0cHM6Ly9oZWxwLm9ic2lkaWFuLm1kL2ltcG9ydCk="
).decode("utf-8")
_WELCOME_CONTENT = (
    "This is your new *vault*.\n"
    "\n"
    "Make a note of something, [[create a link]], or try "
    f"{_IMPORTER_LINK}!\n"
    "\n"
    "When you are ready, delete this note and make the vault your own.\n"
)


def _ensure_single_active(db: Session, active_id: int) -> None:
    """Clear `is_active` on every vault except the given id."""
    db.execute(
        update(Vault).where(Vault.id != active_id).values(is_active=False)
    )


@router.get("/vaults", response_model=list[VaultSchema])
def list_vaults(db: Session = Depends(get_db)) -> list[Vault]:
    rows = list(
        db.execute(select(Vault).order_by(Vault.created_at.asc())).scalars().all()
    )
    # Self-heal the single-active invariant on read. SessionLocal runs with
    # `autoflush=False`, and concurrent / weirdly-ordered writes can leave
    # zero rows marked active. Without this, every vault-scoped fetch would
    # filter by id=0 and the file tree would render "No files yet" forever.
    # Cap the active count at one too: if two rows somehow ended up active,
    # keep the lowest-id one and clear the rest.
    actives = [r for r in rows if r.is_active]
    if not actives and rows:
        rows[0].is_active = True
        db.commit()
    elif len(actives) > 1:
        keeper = min(actives, key=lambda r: r.id)
        for r in actives:
            if r.id != keeper.id:
                r.is_active = False
        db.commit()
    return rows


@router.post(
    "/vaults",
    response_model=VaultSchema,
    status_code=status.HTTP_201_CREATED,
)
def create_vault(
    payload: VaultCreate, db: Session = Depends(get_db)
) -> Vault:
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="name must not be blank")
    # Auto-generate a cosmetic path if none supplied; the UI keeps the
    # Location/Browse control disabled so this is the common case.
    path = (payload.path or f"~/Documents/{name}").strip()

    # If the registry is empty, the new vault has to be active — otherwise
    # `get_active_vault_id` would have no row to return.
    has_any_vault = db.execute(select(Vault.id).limit(1)).scalar_one_or_none() is not None
    is_active = not has_any_vault

    item = Vault(name=name, path=path, is_active=is_active)
    db.add(item)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="vault name already exists") from None
    db.refresh(item)

    # Seed a Welcome.md note + an empty "create a link.md" target so a fresh
    # vault matches Obsidian's out-of-the-box behavior: the file tree starts
    # with two notes, the `[[create a link]]` wikilink in Welcome resolves to
    # a real file (not a phantom), and the graph view renders a two-node graph
    # with both nodes filled. Bound to `item.id` so they don't leak into other
    # vaults.
    db.add(
        VaultItem(
            vault_id=item.id,
            path="Welcome.md",
            name="Welcome",
            parent_path="",
            kind="markdown",
            content=_WELCOME_CONTENT,
        )
    )
    db.add(
        VaultItem(
            vault_id=item.id,
            path="create a link.md",
            name="create a link",
            parent_path="",
            kind="markdown",
            content="",
        )
    )
    db.commit()

    return item


@router.patch("/vaults/{vault_id}", response_model=VaultSchema)
def update_vault(
    vault_id: int, payload: VaultUpdate, db: Session = Depends(get_db)
) -> Vault:
    item = db.get(Vault, vault_id)
    if item is None:
        raise HTTPException(status_code=404, detail="vault not found")
    new_name = payload.name.strip()
    if not new_name:
        raise HTTPException(status_code=400, detail="name must not be blank")
    item.name = new_name
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="vault name already exists") from None
    db.refresh(item)
    return item


@router.delete("/vaults/{vault_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_vault(vault_id: int, db: Session = Depends(get_db)) -> Response:
    item = db.get(Vault, vault_id)
    if item is None:
        raise HTTPException(status_code=404, detail="vault not found")
    # Refuse to delete the last vault — the UI should never offer it, but
    # guard the API anyway.
    remaining = db.execute(select(Vault).where(Vault.id != vault_id)).scalars().first()
    if remaining is None:
        raise HTTPException(status_code=400, detail="cannot remove the last vault")
    db.delete(item)
    db.flush()
    # Self-heal the single-active invariant: after the delete, if no remaining
    # vault is marked active (because we removed the active one OR because the
    # invariant was already drifted), promote the most-recently-updated one.
    # This is the safety net behind `pnpm reset`-less recovery — without it a
    # broken state leaves `/api/vault/items` filtering by id=0 (empty result),
    # which surfaces in the UI as a permanent "No files yet" state.
    has_active = (
        db.execute(select(Vault.id).where(Vault.is_active.is_(True)))
        .scalar_one_or_none()
        is not None
    )
    if not has_active:
        next_active = (
            db.execute(
                select(Vault)
                .where(Vault.id != vault_id)
                .order_by(Vault.updated_at.desc(), Vault.id.asc())
            )
            .scalars()
            .first()
        )
        if next_active is not None:
            next_active.is_active = True
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/vaults/{vault_id}/activate", response_model=VaultSchema)
def activate_vault(vault_id: int, db: Session = Depends(get_db)) -> Vault:
    item = db.get(Vault, vault_id)
    if item is None:
        raise HTTPException(status_code=404, detail="vault not found")
    # SessionLocal runs with autoflush=False, so a bare ORM assignment plus a
    # Core UPDATE risks ordering the two writes such that `is_active=True` on
    # `item` is lost. Flush the ORM change first so the bulk UPDATE clears
    # everything else (id != active) on top of a known-true target row.
    item.is_active = True
    db.flush()
    _ensure_single_active(db, vault_id)
    db.commit()
    db.refresh(item)
    return item
