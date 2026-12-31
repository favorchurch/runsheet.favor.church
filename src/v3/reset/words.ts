import type { ChangeSince, PutBackPreview, ResetFacts } from '@/lib/v3/reset/types';

export const activities = (count: number) => `${count} ${count === 1 ? 'activity' : 'activities'}`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "18 activities · updated 2 Dec". Rock's times carry no zone, so the date is read as it is written. */
export function templateLine({ activityCount, updatedAt }: ResetFacts['template'], now = new Date()): string {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})/.exec(updatedAt ?? '') ?? [];
  const name = MONTHS[Number(month) - 1];
  if (!name) return activities(activityCount);
  return `${activities(activityCount)} · updated ${Number(day)} ${name}${Number(year) === now.getFullYear() ? '' : ` ${year}`}`;
}

/** What a put back does, in the words of version history. */
export function putBackLine({ back, go }: Pick<PutBackPreview, 'back' | 'go'>): string {
  const comes = back === 1 ? 'The 1 activity comes back as it was, with its people, songs and notes.' : `All ${back} activities come back as they were, with their people, songs and notes.`;
  return back === 0 ? leaves(go) : [comes, leaves(go)].filter(Boolean).join(' ');
}

const leaves = (go: number) => (go === 0 ? '' : `The ${go} there now ${go === 1 ? 'goes' : 'go'}.`);

const KIND: Record<ChangeSince['kind'], string> = { added: 'Added', changed: 'Changed', removed: 'Removed' };

/** What was done since the reset, a line each. */
export function sinceLines({ changes, moved }: Pick<PutBackPreview, 'changes' | 'moved'>): string[] {
  return [...changes.map(({ kind, activity }) => `${KIND[kind]}: ${activity}`), ...(moved ? ['Activities moved'] : [])];
}

/** Nothing was done since, so there is nothing to ask about. */
export const isUntouched = ({ changes, moved }: Pick<PutBackPreview, 'changes' | 'moved'>) => changes.length === 0 && !moved;
