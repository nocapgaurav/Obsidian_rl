"use client";

import { useEffect, useState } from "react";

import { NOTICE_EVENT, type NoticeDetail } from "@/lib/notice";

/**
 * Single top-right toast renderer. Listens for `obs:notice` window events
 * and shows the latest message in a dark rounded card for ~4 seconds.
 * Newer notices replace whatever's currently visible — keeps the UI calm
 * vs. stacking a queue that users have to wait through.
 *
 * Click the card to dismiss early; otherwise it fades after the timer.
 */
export function NoticeOverlay() {
  const [message, setMessage] = useState<string | null>(null);
  // Token bumps on each notice so older timers don't dismiss a newer one.
  const [token, setToken] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onNotice = (e: Event) => {
      const detail = (e as CustomEvent<NoticeDetail>).detail;
      if (!detail?.message) return;
      setMessage(detail.message);
      setToken((t) => t + 1);
    };
    window.addEventListener(NOTICE_EVENT, onNotice);
    return () => window.removeEventListener(NOTICE_EVENT, onNotice);
  }, []);

  // Auto-dismiss the current notice. Re-runs on every new notice (token
  // change) so an earlier timer can't clobber a freshly raised message.
  useEffect(() => {
    if (message == null) return;
    const id = window.setTimeout(() => setMessage(null), 4000);
    return () => window.clearTimeout(id);
  }, [message, token]);

  if (message == null) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      onClick={() => setMessage(null)}
      className="fixed top-3 right-3 z-[60] max-w-[360px] cursor-pointer select-none rounded-md bg-obs-bgAlt border border-white/10 shadow-lg px-3 py-2 text-[13px] text-obs-textNormal"
    >
      {message}
    </div>
  );
}
