"""Pydantic schemas for the Appearance tab of the Settings modal."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

BaseColorScheme = Literal["Dark", "Light", "Adapt to system"]
WindowFrameStyle = Literal["Hidden (default)", "Native", "Native with window controls"]


class AppearanceSettingsResponse(BaseModel):
    """Full payload powering the Appearance page."""

    base_color_scheme: BaseColorScheme
    accent_color: str
    theme: str

    inline_title: bool
    show_tab_title_bar: bool
    show_ribbon: bool

    font_size: int
    quick_font_size_adjustment: bool

    zoom_level: int
    native_menus: bool
    window_frame_style: WindowFrameStyle
    hardware_acceleration: bool

    model_config = ConfigDict(from_attributes=True)


class AppearanceSettingsUpdate(BaseModel):
    """Partial update — any subset of mutable fields."""

    base_color_scheme: Optional[BaseColorScheme] = None
    accent_color: Optional[str] = Field(
        default=None,
        pattern=r"^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$",
    )
    theme: Optional[str] = Field(default=None, max_length=80)

    inline_title: Optional[bool] = None
    show_tab_title_bar: Optional[bool] = None
    show_ribbon: Optional[bool] = None

    font_size: Optional[int] = Field(default=None, ge=8, le=48)
    quick_font_size_adjustment: Optional[bool] = None

    zoom_level: Optional[int] = Field(default=None, ge=50, le=300)
    native_menus: Optional[bool] = None
    window_frame_style: Optional[WindowFrameStyle] = None
    hardware_acceleration: Optional[bool] = None
