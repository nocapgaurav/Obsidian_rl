"""Aggregate API router."""

from fastapi import APIRouter

from app.api import (
    appearance_settings,
    backlinks_settings,
    bases,
    canvas_settings,
    command_palette_settings,
    daily_notes_settings,
    dbchangelog,
    editor_settings,
    files_links_settings,
    grade,
    health,
    hotkey_overrides,
    links_extra,
    page_preview_settings,
    properties,
    quick_switcher_settings,
    schema,
    search_history,
    search_preferences,
    seed,
    settings,
    sql,
    state,
    state_v2,
    tags_extra,
    templates_settings,
    vault,
    vaults,
    web_viewer_settings,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(health.status_router)
api_router.include_router(state.router)
api_router.include_router(state_v2.router)
api_router.include_router(seed.router)
api_router.include_router(dbchangelog.router)
api_router.include_router(grade.router)
api_router.include_router(sql.router)
api_router.include_router(schema.router)
api_router.include_router(settings.router)
api_router.include_router(editor_settings.router)
api_router.include_router(files_links_settings.router)
api_router.include_router(appearance_settings.router)
api_router.include_router(daily_notes_settings.router)
api_router.include_router(page_preview_settings.router)
api_router.include_router(quick_switcher_settings.router)
api_router.include_router(web_viewer_settings.router)
api_router.include_router(canvas_settings.router)
api_router.include_router(hotkey_overrides.router)
api_router.include_router(search_preferences.router)
api_router.include_router(search_history.router)
api_router.include_router(templates_settings.router)
api_router.include_router(backlinks_settings.router)
api_router.include_router(command_palette_settings.router)
api_router.include_router(vault.router)
api_router.include_router(vaults.router)
api_router.include_router(bases.router)
api_router.include_router(properties.router)
api_router.include_router(links_extra.router)
api_router.include_router(tags_extra.router)
