import { ownState } from './filter/FilterLine';

/**
 * Whether the address asks for the New service sheet (/services?new=1, from Home and from the old /create). The question
 * is taken out of the address as it is read, so closing the sheet, Back, Forward and a reload do not open it again.
 */
export function takeNewServiceAddress(): boolean {
  const url = new URL(window.location.href);
  if (url.searchParams.get('new') !== '1') return false;
  url.searchParams.delete('new');
  try {
    window.history.replaceState(ownState(), '', url.pathname + url.search + url.hash);
  } catch {
    // The sheet opens without the address.
  }
  return true;
}
