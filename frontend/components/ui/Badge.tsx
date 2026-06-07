// Adapted from rl_components/docs/components/ui/badge.tsx.
// Dropped `class-variance-authority` (not installed; only two variants needed)
// and restyled for Obsidian's soft chip aesthetic — mixed case, low weight,
// faded purple accent. Original was uppercase tracking-wide bold.

import * as React from "react";

import { cn } from "@/lib/utils";

type BadgeVariant = "tag" | "neutral";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const VARIANTS: Record<BadgeVariant, string> = {
  // Obsidian's tag pills: faded purple background, indigo text.
  tag: "bg-[color:var(--obs-tag-bg,rgba(139,92,246,0.18))] text-[color:var(--obs-tag-fg,#c4b5fd)]",
  // Generic neutral chip for plain-string list values. Kept subtle — light
  // text on a very faint background so it blends with the body, matching
  // Obsidian's understated chip styling rather than a hard box outline.
  neutral: "bg-white/[0.04] text-[color:var(--obs-text-muted,#a3a3a3)]",
};

export const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className, variant = "tag", ...props }, ref) => (
    <span
      ref={ref}
      className={cn(
        "inline-flex items-center rounded px-1.5 py-0.5 text-[12px] font-normal leading-tight",
        VARIANTS[variant],
        className,
      )}
      {...props}
    />
  ),
);
Badge.displayName = "Badge";
