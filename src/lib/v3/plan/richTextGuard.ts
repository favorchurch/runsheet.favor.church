import { RICH_TEXT_ALLOWED_ATTR, RICH_TEXT_ALLOWED_TAGS } from '@/lib/richText';

const ALLOWED_TAGS = new Set<string>(RICH_TEXT_ALLOWED_TAGS);
const ALLOWED_ATTRS = new Set<string>(RICH_TEXT_ALLOWED_ATTR);
const TAG_PATTERN = /<\/?([a-zA-Z][^\s/>]*)([^>]*)>/g;
const ATTR_PATTERN = /([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
const UNSAFE_URL = /^(?:javascript|vbscript|data):/i;
const UNSAFE_STYLE = /expression\(|url\(|javascript:/i;

/** Decodes numeric entities and drops whitespace and control characters, as browsers do in URLs. */
function decodeForCheck(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);?/g, (_m, dec: string) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&colon;/gi, ':')
    .replace(/[\x00-\x20]+/g, '');
}

/**
 * Server-side check that a rich-text value is what `sanitizeRichText` (DOMPurify with the runsheet
 * allowlist) produces. DOMPurify needs a DOM, which server actions do not have, so the client
 * sanitises before it sends and the server refuses anything that could not have come out of it.
 * Returns the reason for the first problem found, or null when the value is acceptable.
 */
export function findDisallowedMarkup(html: string): string | null {
  if (!html) return null;
  if (/<!--|<!\[CDATA\[|<\?/i.test(html)) return 'comments and processing instructions are not allowed';

  for (const tag of html.matchAll(TAG_PATTERN)) {
    const name = tag[1].toLowerCase();
    if (!ALLOWED_TAGS.has(name)) return `<${name}> is not allowed`;

    for (const attr of tag[2].matchAll(ATTR_PATTERN)) {
      const attrName = attr[1].toLowerCase();
      const value = attr[2] ?? attr[3] ?? attr[4] ?? '';
      // DOMPurify keeps data-* and aria-* attributes by default.
      if (!ALLOWED_ATTRS.has(attrName) && !/^(?:data|aria)-[a-z0-9_.:-]+$/.test(attrName)) {
        return `the ${attrName} attribute is not allowed`;
      }
      if ((attrName === 'href' || attrName === 'data-cell-url') && UNSAFE_URL.test(decodeForCheck(value))) {
        return 'unsafe link';
      }
      if (attrName === 'style' && UNSAFE_STYLE.test(decodeForCheck(value))) {
        return 'unsafe style';
      }
    }
  }

  return null;
}
