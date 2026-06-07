"use client";

interface PlaceholderPageProps {
  title: string;
}

export function PlaceholderPage({ title }: PlaceholderPageProps) {
  return (
    <div className="flex-1 flex items-center justify-center text-obs-textFaint text-[13px]">
      Settings for &ldquo;{title}&rdquo; are not yet implemented.
    </div>
  );
}
