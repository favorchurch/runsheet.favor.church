export const LINK_PLACEHOLDER = 'Paste a link, then Enter';
export const LINK_HINT = 'Enter a web address like https://example.org.';

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:(?!\d+(?:[/?#]|$))/i;
const VALID_HOST = /^[^.]+(?:\.[^.]+)+$/;

/**
 * Parses and validates a link typed or pasted into a cell (issue 351 R3).
 * Bare domains like "example.org" default to https://; non-web schemes and malformed strings are refused.
 */
export function parseCellLink(raw: string): { url: string } | { error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { url: '' };
  if (/\s/.test(trimmed)) return { error: LINK_HINT };

  const candidate = HAS_SCHEME.test(trimmed) ? trimmed : 'https://' + trimmed;
  try {
    const parsed = new URL(candidate);
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) return { error: LINK_HINT };
    if (parsed.protocol === 'mailto:') {
      if (!parsed.pathname.trim() || /["'<>]/.test(trimmed)) return { error: LINK_HINT };
      return { url: parsed.href };
    }
    if (!VALID_HOST.test(parsed.hostname)) return { error: LINK_HINT };
    return { url: parsed.href };
  } catch {
    return { error: LINK_HINT };
  }
}

/** Returns a safe href for an attached cell URL, or null if the scheme is not allowed. */
export function safeLinkHref(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const candidate = HAS_SCHEME.test(trimmed) ? trimmed : 'https://' + trimmed;
  try {
    const parsed = new URL(candidate);
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) return null;
    if (parsed.protocol === 'mailto:' && !parsed.pathname.trim()) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

/** Site name shown on the link chip (e.g. "example.org", "docs.example.org"). */
export function linkSiteName(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/^mailto:/i.test(trimmed)) return trimmed.slice(7).split(/[?#]/)[0];
  const candidate = HAS_SCHEME.test(trimmed) ? trimmed : 'https://' + trimmed;
  try {
    return new URL(candidate).hostname.replace(/^www\./i, '');
  } catch {
    return trimmed.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0] ?? trimmed;
  }
}
