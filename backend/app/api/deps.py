"""Shared FastAPI dependencies."""

from collections.abc import Generator

from fastapi import Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.vault_registry import Vault


def get_db() -> Generator[Session, None, None]:
    """Yield a database session for the request scope."""

    session: Session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


DbSession = Depends(get_db)


def get_active_vault_id(db: Session = Depends(get_db)) -> int:
    """Return the id of the currently-active vault.

    Falls back to the lowest vault id if no row is marked active (shouldn't
    happen in normal operation; the activate/delete endpoints maintain the
    invariant). Returns 0 if no vault exists at all — caller treats as empty.

    Defensive: uses `.scalars().first()` rather than `.scalar_one_or_none()`
    because the invariant can drift (e.g. multiple rows marked active, or two
    rows when the active-vault probe expects ≤1) and we'd rather pick *some*
    deterministic vault than 500 the entire read path.
    """

    active = (
        db.execute(select(Vault.id).where(Vault.is_active.is_(True)).order_by(Vault.id.asc()))
        .scalars()
        .first()
    )
    if active is not None:
        return active
    fallback = (
        db.execute(select(Vault.id).order_by(Vault.id.asc()))
        .scalars()
        .first()
    )
    if fallback is None:
        return 0
    return fallback
