"use client";

type Props = {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
};

/**
 * Minimal Obsidian-style toggle pill (~32px wide). Local fresh implementation —
 * rl_components ships a Radix-based Switch which requires @radix-ui/react-switch
 * that isn't in this project's deps.
 */
export function Switch({ checked, onChange, ariaLabel }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[16px] w-[32px] shrink-0 rounded-full transition-colors ${
        checked ? "bg-obs-accent" : "bg-white/[0.12]"
      }`}
    >
      <span
        className={`absolute top-[2px] h-[12px] w-[12px] rounded-full bg-white transition-transform ${
          checked ? "translate-x-[18px]" : "translate-x-[2px]"
        }`}
      />
    </button>
  );
}
