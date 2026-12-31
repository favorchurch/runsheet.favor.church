import { safeReturnTo } from '@/v3/signin/returnTo';

/** Where the in-app browser page is. The middleware sends Facebook's in-app browser here. */
export const OPEN_IN_BROWSER_PATH = '/redirect';

/** An address decoded this often and still encoded is not one the app makes. */
const MAX_DECODES = 5;

/** Only a page of this site: never an address elsewhere, an API address or this page again. */
function isPage(value: string): boolean {
  if (safeReturnTo(value) !== value) return false;
  const { pathname } = new URL(value, 'https://site.invalid');
  return !pathname.startsWith('//') && !/^\/(?:api|redirect)(?:\/|$)/i.test(pathname);
}

/**
 * The path the page's link opens, or Home when `to` is not a page of this site. Its path is also read with
 * the encoding taken off, layer by layer, so an address hidden in the encoding is turned down too. What
 * follows a ? or # cannot change where the link goes.
 */
export function openPath(to: string | string[] | undefined): string {
  if (typeof to !== 'string') return '/';
  if (!isPage(to)) return '/';
  let read = to.split(/[?#]/)[0];
  for (let i = 0; i < MAX_DECODES; i += 1) {
    if (!isPage(read)) return '/';
    let next: string;
    try {
      next = decodeURIComponent(read);
    } catch {
      return '/';
    }
    if (next === read) return to;
    read = next;
  }
  return '/';
}
