// Minimal app-wide toast system.
//
// Anywhere in the frontend can call `dispatchNotice("…")` to surface a
// transient top-right banner. The single renderer lives in ObsidianApp,
// listens for `obs:notice` window events, queues nothing — newer notices
// replace older ones — and auto-dismisses after a short window.
//
// We use a CustomEvent so deep-in-the-tree components don't need a context
// or prop drill, matching the existing `obs:command` / `obs:wikilink-click`
// bus pattern.

export type NoticeDetail = {
  message: string;
};

export const NOTICE_EVENT = "obs:notice" as const;

export function dispatchNotice(message: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<NoticeDetail>(NOTICE_EVENT, { detail: { message } }),
  );
}
