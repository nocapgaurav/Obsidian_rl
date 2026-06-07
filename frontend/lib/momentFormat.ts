/**
 * Minimal moment-style token formatter.
 *
 * Supports the moment.js tokens Obsidian's Templates / Daily-notes plugins
 * document most prominently — enough for users to format dates and times
 * in their templates and see a matching preview in Settings.
 *
 * Kept dependency-free (no `moment` or `date-fns` bundle) because the set
 * of supported tokens here is small and stable.
 */
export function formatMoment(date: Date, pattern: string): string {
  const pad = (n: number, w = 2): string => String(n).padStart(w, "0");
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hour24 = date.getHours();
  const hour12 = ((hour24 + 11) % 12) + 1;
  const minute = date.getMinutes();
  const second = date.getSeconds();
  const ampm = hour24 < 12 ? "AM" : "PM";

  // Longer tokens MUST come before their shorter prefixes (YYYY before YY,
  // HH before H, etc.) — otherwise the shorter regex consumes part of the
  // longer one and emits garbage.
  const tokens: Array<[RegExp, string]> = [
    [/YYYY/g, String(year)],
    [/YY/g, pad(year % 100)],
    [/MM/g, pad(month)],
    [/M/g, String(month)],
    [/DD/g, pad(day)],
    [/D/g, String(day)],
    [/HH/g, pad(hour24)],
    [/H/g, String(hour24)],
    [/hh/g, pad(hour12)],
    [/h/g, String(hour12)],
    [/mm/g, pad(minute)],
    [/m/g, String(minute)],
    [/ss/g, pad(second)],
    [/s/g, String(second)],
    [/A/g, ampm],
    [/a/g, ampm.toLowerCase()],
  ];

  let out = pattern;
  for (const [re, val] of tokens) out = out.replace(re, val);
  return out;
}
