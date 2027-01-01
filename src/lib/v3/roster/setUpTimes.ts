/**
 * Ingress and egress are set-up times a team rosters like a service. Roster names them by the word alone and
 * never shows their time (Rico, 31 Dec 2026). They are told by the schedule's name; nothing in Rock changes.
 */
export type SetUpWord = 'Ingress' | 'Egress';

export interface SetUpNamed {
  /** Rock Schedule name, e.g. "MNL Ingress". */
  service: string;
  /** The label when the plain word would name two venues on one day, e.g. "Ingress Crowne". */
  setUp?: string;
}

const WORD = /\b(ingress|egress)\b/i;
/** What is not a venue in a schedule name: the word itself, campus codes, times and dates. */
const NOT_VENUE = /\b(?:ingress|egress|MNL|BNE|SEL|\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\b/gi;

export function setUpWord(service: string): SetUpWord | null {
  const found = WORD.exec(service)?.[1].toLowerCase();
  return found === 'ingress' ? 'Ingress' : found === 'egress' ? 'Egress' : null;
}

/** "Ingress", "Egress", or with its venue where a day has two. Null for a service. */
export function setUpLabel(item: SetUpNamed): string | null {
  return item.setUp ?? setUpWord(item.service);
}

function venueOf(service: string): string {
  return service
    .replace(NOT_VENUE, ' ')
    .replace(/[^\p{L}\p{N}&' ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Adds the venue to the label of each ingress or egress that shares its day with one at another venue. */
export function withSetUpLabels<T extends SetUpNamed & { date: string }>(items: readonly T[]): T[] {
  return items.map((item) => {
    const word = setUpWord(item.service);
    const venue = word && venueOf(item.service);
    if (!venue) return item;
    const other = items.some((o) => o.date === item.date && setUpWord(o.service) === word && venueOf(o.service).toLowerCase() !== venue.toLowerCase());
    return other ? { ...item, setUp: `${word} ${venue}` } : item;
  });
}
