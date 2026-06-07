"""/api/search/history endpoints — backs the recent-queries list in SearchPanel.

Behaviour mirrors the previous localStorage store: newest-first ordering,
dedupe by exact query string, cap at HISTORY_MAX entries. The cap is enforced
on the write path so reads stay cheap.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.search_history import SearchHistoryEntry
from app.schemas.search_history import SearchHistoryCreate, SearchHistoryEntryResponse

router = APIRouter(prefix="/search/history", tags=["search"])

HISTORY_MAX = 12


@router.get("", response_model=list[SearchHistoryEntryResponse])
def list_search_history(
    db: Session = Depends(get_db),
) -> list[SearchHistoryEntry]:
    rows = (
        db.execute(
            select(SearchHistoryEntry).order_by(SearchHistoryEntry.created_at.desc())
        )
        .scalars()
        .all()
    )
    return list(rows)


@router.post("", response_model=list[SearchHistoryEntryResponse])
def add_search_history_entry(
    payload: SearchHistoryCreate,
    db: Session = Depends(get_db),
) -> list[SearchHistoryEntry]:
    """Add a query to the front of the history. Dedupe + cap to HISTORY_MAX."""
    query = payload.query.strip()
    if not query:
        return list_search_history(db)

    # Dedupe: drop any existing rows with the same query text so the
    # new row floats to the top.
    db.execute(
        delete(SearchHistoryEntry).where(SearchHistoryEntry.query == query)
    )
    db.add(SearchHistoryEntry(query=query))
    db.commit()

    # Enforce the cap by trimming the oldest entries.
    rows = (
        db.execute(
            select(SearchHistoryEntry).order_by(SearchHistoryEntry.created_at.desc())
        )
        .scalars()
        .all()
    )
    overflow = list(rows[HISTORY_MAX:])
    if overflow:
        ids = [r.id for r in overflow]
        db.execute(
            delete(SearchHistoryEntry).where(SearchHistoryEntry.id.in_(ids))
        )
        db.commit()
        rows = rows[:HISTORY_MAX]

    return list(rows)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
def clear_search_history(db: Session = Depends(get_db)) -> Response:
    """Wipe every history entry."""
    db.execute(delete(SearchHistoryEntry))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/{entry_id}", response_model=list[SearchHistoryEntryResponse])
def delete_search_history_entry(
    entry_id: int,
    db: Session = Depends(get_db),
) -> list[SearchHistoryEntry]:
    """Remove a single history entry. Idempotent."""
    db.execute(
        delete(SearchHistoryEntry).where(SearchHistoryEntry.id == entry_id)
    )
    db.commit()
    return list_search_history(db)
