/**
 * Global guard: the app must never navigate the browser to a third-party URL.
 *
 * Markdown notes can contain ordinary anchor syntax (`[text](https://…)`),
 * which the seed data has been sanitized of — but user-authored notes (or
 * future imports) can re-introduce external URLs. This helper + the
 * SafeAnchor component below make sure every <a> emitted by the markdown
 * renderer is inert for any scheme that would leave the app.
 *
 * Internal vault navigation uses wikilinks (`[[X]]`) handled by a separate
 * pipeline; this guard does NOT affect those.
 */

/** True for any URL that would take the user off the app's own origin. */
export function isExternalUrl(href: string | undefined | null): boolean {
  if (!href) return false;
  const trimmed = href.trim();
  if (!trimmed) return false;
  // Protocol-relative (`//example.com`) — would resolve cross-origin.
  if (trimmed.startsWith("//")) return true;
  // Anchor-only links (`#section`) are in-page, allow them through.
  if (trimmed.startsWith("#")) return false;
  // Explicit external schemes.
  if (/^(?:https?|mailto|tel|ftp|file|ws|wss):/i.test(trimmed)) return true;
  // Custom schemes like `obsidian://` also leave the app — block them.
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return true;
  return false;
}

/**
 * Detects if a wikilink target looks like an external URL or domain.
 * Used for unresolved wikilinks to determine if they should be disabled.
 *
 * Examples:
 * - "Amazon.com" → true (domain-like)
 * - "Google.co.uk" → true (domain-like)
 * - "https://example.com" → true (explicit URL)
 * - "Note Title" → false (looks like a file name)
 * - "folder/note" → false (path-like, internal structure)
 */
export function looksLikeExternalTarget(target: string | undefined | null): boolean {
  if (!target) return false;
  const trimmed = target.trim();
  if (!trimmed) return false;

  // Already caught by isExternalUrl: explicit schemes and protocol-relative URLs
  if (isExternalUrl(trimmed)) return true;

  // Domain-like pattern: contains a dot (.), likely a domain or website
  // But exclude paths (containing /) and ports (containing :) as those are internal structure
  if (trimmed.includes(".") && !trimmed.includes("/") && !trimmed.includes(":")) {
    // Additional check: if it has multiple dots or common TLDs, it's likely a domain
    const hasDot = trimmed.split(".").length >= 2;
    const lastSegment = trimmed.split(".").pop()?.toLowerCase() || "";
    // Common TLDs — includes country codes, generic TLDs, and infrastructure domains
    const commonTlds = /^(com|org|net|co|uk|edu|gov|us|de|fr|ca|au|jp|in|ru|cn|br|mx|nl|it|es|ch|se|no|dk|fi|be|at|pt|gr|cz|pl|tr|kr|sg|hk|tw|nz|za|ie|il|th|vn|ph|my|id|ng|ke|tv|io|dev|app|site|online|shop|info|biz|name|pro|mobi|asia|tel)$/i;
    const isLikelyDomain = hasDot && (commonTlds.test(lastSegment) || /^\d+$/.test(lastSegment));

    if (isLikelyDomain) return true;
  }

  return false;
}
