// Adapted from rl_ms_excel#203 (frontend/lib/isDesktopMode.ts).
export function isDesktopMode(): boolean {
  if (typeof window === "undefined") return false;
  if ("__TAURI__" in window || "__TAURI_INTERNALS__" in window) return true;
  if (window.matchMedia("(display-mode: standalone)").matches) return true;
  // localStorage access can throw in sandboxed iframes / private modes.
  try {
    if (localStorage.getItem("rl-desktop-mode") === "1") return true;
  } catch {
    // Silently ignore — absence of the flag is the safe default.
  }
  return false;
}
