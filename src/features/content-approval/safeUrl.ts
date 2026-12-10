const SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Returns a link that is safe to put in an href, or undefined.
 * Only http(s) links are allowed: javascript:, data: and other schemes are dropped,
 * so a link saved in a content cannot run code in the session of whoever clicks it.
 */
export function safeExternalUrl(link: string | null | undefined): string | undefined {
  const trimmed = (link || '').trim();
  if (!trimmed) return undefined;

  const candidate = SCHEME_PATTERN.test(trimmed) ? trimmed : `https://${trimmed.replace(/^\/+/, '')}`;
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}
