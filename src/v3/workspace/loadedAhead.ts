/**
 * The runsheets this browser loaded ahead, from Home's cards (issue 644) or the tabs of the day (issue 670). Opening
 * such a page asks the server nothing, so the opened runsheet asks whether this person may still see it: see
 * useCurrentRoster.ts. Never forgotten: at worst a page read normally is checked once more.
 */
const ahead = new Set<number>();

const idIn = (href: string) => /^\/services\/(\d+)|[?&]service=(\d+)/.exec(href);

/** `href` is the address that was loaded ahead. */
export function noteLoadedAhead(href: string): void {
  const found = idIn(href);
  if (found) ahead.add(Number(found[1] ?? found[2]));
}

export const wasLoadedAhead = (channelId: number): boolean => ahead.has(channelId);

export const forgetLoadedAheadForTests = (): void => ahead.clear();
