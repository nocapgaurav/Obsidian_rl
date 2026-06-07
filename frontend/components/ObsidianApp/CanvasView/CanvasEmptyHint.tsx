"use client";

// Centered instructional pill that shows on a brand-new canvas. The wording
// and ⌘/Space iconography mirrors Obsidian's own empty-state, so first-time
// users learn the gestures without leaving the surface.
export function CanvasEmptyHint() {
  return (
    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
      <div
        className="px-5 py-4 rounded-lg text-center text-[13px] leading-6 select-none"
        style={{
          backgroundColor: "rgba(127, 109, 242, 0.18)",
          color: "var(--obs-accent, #a597f5)",
          fontWeight: 500,
        }}
      >
        <div>Drag from below or double click</div>
        <div>Space + Drag to pan</div>
        <div>
          <span aria-hidden>⌘</span> + Scroll to zoom
        </div>
      </div>
    </div>
  );
}
