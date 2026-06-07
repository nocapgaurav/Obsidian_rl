"""Grouped backlinks / outgoing links and unlinked-mention endpoints.

Sits alongside the existing flat `/api/backlinks/{id}` and `/api/outgoing/{id}`
endpoints in `vault.py` rather than replacing them — the older endpoints are
kept for any consumer (or test) that hasn't migrated to the grouped shape.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_active_vault_id, get_db
from app.schemas.right_sidebar import (
    BacklinkGroupSchema,
    PromoteMentionRequest,
    PromoteMentionResult,
)
from app.services import link_service

router = APIRouter(tags=["links"])


def _to_groups(rows: list[dict]) -> list[BacklinkGroupSchema]:
    return [BacklinkGroupSchema.model_validate(r) for r in rows]


@router.get(
    "/backlinks/{item_id}/grouped",
    response_model=list[BacklinkGroupSchema],
)
def backlinks_grouped(
    item_id: int,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> list[BacklinkGroupSchema]:
    return _to_groups(link_service.backlinks_grouped(db, active_vault_id, item_id))


@router.get(
    "/backlinks/{item_id}/unlinked",
    response_model=list[BacklinkGroupSchema],
)
def backlinks_unlinked(
    item_id: int,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> list[BacklinkGroupSchema]:
    return _to_groups(link_service.backlinks_unlinked(db, active_vault_id, item_id))


@router.get(
    "/outgoing/{item_id}/grouped",
    response_model=list[BacklinkGroupSchema],
)
def outgoing_grouped(
    item_id: int,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> list[BacklinkGroupSchema]:
    return _to_groups(link_service.outgoing_grouped(db, active_vault_id, item_id))


@router.get(
    "/outgoing/{item_id}/unlinked",
    response_model=list[BacklinkGroupSchema],
)
def outgoing_unlinked(
    item_id: int,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> list[BacklinkGroupSchema]:
    return _to_groups(link_service.outgoing_unlinked(db, active_vault_id, item_id))


@router.post(
    "/links/promote-mention",
    response_model=PromoteMentionResult,
)
def promote_mention(
    body: PromoteMentionRequest,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> PromoteMentionResult:
    """Convert an unlinked plain-text mention into a real `[[wikilink]]`.

    The source file's content is rewritten in place — the first eligible
    occurrence on the given line is replaced. 404 if no match (e.g. the file
    has changed since the unlinked-mention list was returned).
    """
    result = link_service.promote_mention(
        db, active_vault_id, body.source_item_id, body.target_item_id, body.line
    )
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No eligible mention found on that line",
        )
    return PromoteMentionResult.model_validate(result)
