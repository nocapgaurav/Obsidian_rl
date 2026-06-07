"""All Properties pane backend.

Endpoints:
  GET    /api/properties                 — vault-wide aggregate
  GET    /api/properties/{name}/values   — distinct values seen for autocomplete
  PATCH  /api/properties/{name}/type     — change the user-set type
  PATCH  /api/properties/{name}/rename   — atomic global rename
  DELETE /api/properties/{name}          — strip from every note's frontmatter
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_active_vault_id, get_db
from app.schemas.right_sidebar import (
    PropertyRenameRequest,
    PropertySchema,
    PropertyTypeUpdateRequest,
)
from app.services import property_service

router = APIRouter(tags=["properties"])


@router.get("/properties", response_model=list[PropertySchema])
def list_properties(
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> list[PropertySchema]:
    return [
        PropertySchema.model_validate(p)
        for p in property_service.list_properties(db, active_vault_id)
    ]


@router.get("/properties/{name}/values", response_model=list[str])
def list_property_values(
    name: str,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> list[str]:
    """Distinct stringified values seen for property `name` across the vault.

    Drives the autocomplete dropdown in the inline property editor: as the
    user types a new value, the frontend suggests existing values from other
    notes so the same string is reused (avoids accidental near-duplicates
    like `Sci-Fi` vs `sci-fi`).
    """
    return property_service.list_property_values(db, active_vault_id, name)


@router.patch("/properties/{name}/type", response_model=PropertySchema)
def update_property_type(
    name: str,
    body: PropertyTypeUpdateRequest,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> PropertySchema:
    return PropertySchema.model_validate(
        property_service.set_property_type(db, active_vault_id, name, body.type)
    )


@router.patch("/properties/{name}/rename", response_model=PropertySchema)
def rename_property(
    name: str,
    body: PropertyRenameRequest,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> PropertySchema:
    return PropertySchema.model_validate(
        property_service.rename_property(db, active_vault_id, name, body.new_name)
    )


@router.delete("/properties/{name}", status_code=status.HTTP_204_NO_CONTENT)
def delete_property(
    name: str,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> Response:
    property_service.delete_property(db, active_vault_id, name)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
