"use client";

import { useCanvasSettings } from "../ObsidianApp/CanvasView/useCanvasSettings";
import {
  Dropdown,
  SettingRow,
  SettingsCard,
  Slider,
  ToggleSwitch,
} from "./Controls";

const CANVAS_LOCATION_OPTIONS = [
  "Vault folder",
  "Same folder as current file",
  "In the folder specified below",
] as const;
type CanvasLocation = (typeof CANVAS_LOCATION_OPTIONS)[number];

const MOUSE_WHEEL_OPTIONS = ["Pan", "Zoom"] as const;
type MouseWheelBehavior = (typeof MOUSE_WHEEL_OPTIONS)[number];

const CTRL_DRAG_OPTIONS = ["Show menu", "Multi-select", "Pan"] as const;
type CtrlDragBehavior = (typeof CTRL_DRAG_OPTIONS)[number];

const SHOW_CARD_NAMES_OPTIONS = ["Always", "On hover", "Never"] as const;
type ShowCardNames = (typeof SHOW_CARD_NAMES_OPTIONS)[number];

export function CanvasPage() {
  // Snap toggles share state with the in-canvas gear menu via the same SWR
  // key; flipping either surface immediately updates the other.
  const [canvasSettings, setCanvasSettings] = useCanvasSettings();

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto px-8 pt-12 pb-10">
        <SettingsCard>
          <SettingRow title="Default location for new canvas files">
            <Dropdown<CanvasLocation>
              value="Vault folder"
              options={CANVAS_LOCATION_OPTIONS}
              ariaLabel="Default location for new canvas files"
              onChange={() => undefined}
              disabled
            />
          </SettingRow>

          <SettingRow title="Default mouse wheel behavior">
            <Dropdown<MouseWheelBehavior>
              value="Pan"
              options={MOUSE_WHEEL_OPTIONS}
              ariaLabel="Default mouse wheel behavior"
              onChange={() => undefined}
              disabled
            />
          </SettingRow>

          <SettingRow title="Default Ctrl + Drag behavior">
            <Dropdown<CtrlDragBehavior>
              value="Show menu"
              options={CTRL_DRAG_OPTIONS}
              ariaLabel="Default Ctrl + Drag behavior"
              onChange={() => undefined}
              disabled
            />
          </SettingRow>

          <SettingRow title="Show card names">
            <Dropdown<ShowCardNames>
              value="Always"
              options={SHOW_CARD_NAMES_OPTIONS}
              ariaLabel="Show card names"
              onChange={() => undefined}
              disabled
            />
          </SettingRow>

          <SettingRow
            title="Snap to grid"
            description="Snap cards to the background grid when moving and resizing."
          >
            <ToggleSwitch
              checked={canvasSettings.snapToGrid}
              ariaLabel="Snap to grid"
              onChange={(next) =>
                setCanvasSettings({ ...canvasSettings, snapToGrid: next })
              }
            />
          </SettingRow>

          <SettingRow
            title="Snap to objects"
            description="Snap cards to nearby objects when moving and resizing."
          >
            <ToggleSwitch
              checked={canvasSettings.snapToObjects}
              ariaLabel="Snap to objects"
              onChange={(next) =>
                setCanvasSettings({ ...canvasSettings, snapToObjects: next })
              }
            />
          </SettingRow>

          <SettingRow
            title="Zoom threshold for hiding card content"
            description="Lower values will increase performance but hide card content sooner when zooming out."
          >
            <Slider
              value={30}
              min={0}
              max={100}
              ariaLabel="Zoom threshold for hiding card content"
              onChange={() => undefined}
              disabled
            />
          </SettingRow>
        </SettingsCard>
      </div>
    </div>
  );
}
