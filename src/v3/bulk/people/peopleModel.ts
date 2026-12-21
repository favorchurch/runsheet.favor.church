import type { PlanActivity } from '@/lib/v3/plan/types';
import { joinPeople, splitPeople, type PersonToken } from '@/v3/sync/values';

/** What the picker says when Rock cannot be searched (P3). */
export const PEOPLE_OFFLINE_NOTE = 'People search needs a connection.';

/** Rock names its first person column "Anchor / Preacher"; the picker says "Anchor" (G3). Renaming the column is a separate change. */
export function pickerLabel(label: string): string {
  return label.replace(/^Anchor \/ Preacher$/i, 'Anchor').trim() || 'People';
}

/** One person column of an activity, as the picker lists it: the Timeline's own label for it. */
export interface PersonRole {
  key: string;
  label: string;
}

export function personRoles(activity: Pick<PlanActivity, 'people'>): PersonRole[] {
  return activity.people.map((cell) => ({ key: cell.key, label: pickerLabel(cell.label) }));
}

/** What a People cell shows: everyone on the activity once, in column order, guests marked "(guest)". */
export function peopleCellText(values: readonly string[]): string {
  const seen = new Set<string>();
  const shown: string[] = [];
  for (const value of values) {
    for (const token of splitPeople(value)) {
      const name = token.name.toLowerCase();
      if (seen.has(name)) continue;
      seen.add(name);
      shown.push(token.raw);
    }
  }
  return shown.join(', ');
}

const GUEST_SUFFIX = /\s*\(guest\)$/i;
/** The column stores names separated by commas, semicolons and line breaks, so a name carries none of them. */
const oneName = (text: string) => text.replace(/[,;\n]+/g, ' ').replace(/\s+/g, ' ').trim();
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A person or guest added to a column's value (P2). Someone already in the column, as a person or a guest, is skipped: null. */
export function withPerson(value: string, raw: string): string | null {
  // Not re-split: a stored column splits on commas, and the one name must stay one chip.
  const name = raw.replace(GUEST_SUFFIX, '').trim();
  if (!name) return null;
  const tokens = splitPeople(value);
  if (tokens.some((token) => sameName(token.name, name))) return null;
  return joinPeople([...tokens, { raw: raw.trim() }]);
}

/** The column's value with one chip removed. */
export function withoutPerson(value: string, index: number): string {
  return joinPeople(splitPeople(value).filter((_, i) => i !== index));
}

/** The column's value with one chip switched between person and guest (P2). */
export function withGuestSwitched(value: string, index: number): string {
  return joinPeople(splitPeople(value).map((token, i): Pick<PersonToken, 'raw'> => (i !== index ? token : { raw: token.isGuest ? token.name : token.name + ' (guest)' })));
}

/** A person picked from Rock, or the typed name as a guest, as the column stores it. */
export function rawPerson(optionId: string, label: string): string {
  if (!optionId.startsWith('guest:')) return oneName(label);
  const name = oneName(optionId.slice('guest:'.length)).replace(GUEST_SUFFIX, '').trim();
  return name ? name + ' (guest)' : '';
}
