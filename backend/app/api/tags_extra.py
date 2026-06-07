"""Nested tag tree endpoint for the Tags right-sidebar pane.

The flat `/api/tags` endpoint still lives in `vault.py` and is what the UI
falls back to when the user toggles off the nested view.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_active_vault_id, get_db
from app.schemas.right_sidebar import TagNodeSchema
from app.services import tag_service

router = APIRouter(tags=["tags"])


@router.get("/tags/tree", response_model=list[TagNodeSchema])
def tag_tree(
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> list[TagNodeSchema]:
    return [
        TagNodeSchema.model_validate(n)
        for n in tag_service.tag_tree(db, active_vault_id)
    ]
