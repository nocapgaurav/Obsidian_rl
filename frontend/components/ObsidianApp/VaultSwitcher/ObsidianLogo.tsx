// The faceted purple gem from the Obsidian brand — used in the vault
// manager modal as a brand mark. Pure SVG so it scales crisply.

export function ObsidianLogo({ size = 96 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="obs-grad-1" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#a78bfa" />
          <stop offset="100%" stopColor="#6d28d9" />
        </linearGradient>
        <linearGradient id="obs-grad-2" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#c4b5fd" />
          <stop offset="100%" stopColor="#8b5cf6" />
        </linearGradient>
      </defs>
      <path
        d="M 50 5 L 90 30 L 75 90 L 25 90 L 10 30 Z"
        fill="url(#obs-grad-1)"
      />
      <path
        d="M 50 5 L 90 30 L 60 50 L 35 35 Z"
        fill="url(#obs-grad-2)"
        opacity="0.85"
      />
      <path
        d="M 35 35 L 60 50 L 50 90 L 25 90 L 10 30 Z"
        fill="#1e1b4b"
        opacity="0.25"
      />
    </svg>
  );
}
