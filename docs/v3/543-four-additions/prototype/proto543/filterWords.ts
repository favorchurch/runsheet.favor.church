/** Issue 543 B, design mock: which words of the coming services become chips, and what a filter keeps. Pure. */
import { RUNSHEET_KIND_LABELS } from '@/lib/runsheetKind';
import { dateTileParts, serviceRowTitle, type ServiceGroupView, type ServiceRowView } from '@/v3/services/model';

export const CHIP_LIMIT = 8;
/** Words that say nothing about which service it is. */
const DROP = new Set('the and of at in on for with to a an by favor church service services session night hour class event am pm mnl bne sel'.split(' '));

export interface FilterChip { key: string; label: string; words: string[] }
export const ARCHIVED_CHIP = 'archived';

const nameOf = (row: Pick<ServiceRowView, 'name' | 'title'>) => row.name || row.title;
const wordsOf = (name: string) => name.replace(/\(\d{4}-\d{2}-\d{2}\)/g, ' ').split(/[^\p{L}\p{N}']+/u).filter(Boolean);
const usable = (word: string) => word.length > 1 && !/^\d/.test(word) && !DROP.has(word.toLowerCase());

/**
 * Chips in the order their first service comes up. Words that always stand for the same services are one chip
 * ("Christmas Eve"), so no two chips give the same list, and a word every service has is left out.
 */
export function filterChips(rows: readonly ServiceRowView[]): FilterChip[] {
  const sets = new Map<string, Set<number>>();
  for (const row of rows) for (const word of wordsOf(nameOf(row)).filter(usable)) {
    const key = word.toLowerCase();
    sets.set(key, (sets.get(key) ?? new Set()).add(row.id));
  }
  const chips = new Map<string, FilterChip & { last: string }>();
  for (const row of rows) {
    const words = wordsOf(nameOf(row));
    words.forEach((word, i) => {
      const key = word.toLowerCase();
      const set = sets.get(key);
      if (!usable(word) || !set || set.size === rows.length) return;
      const same = [...set].sort((a, b) => a - b).join();
      const chip = chips.get(same);
      if (!chip) chips.set(same, { key, label: word, words: [key], last: key });
      else if (chip.words.length < 2 && !chip.words.includes(key) && words[i - 1]?.toLowerCase() === chip.last) {
        chip.label += ' ' + word;
        chip.words.push(key);
        chip.key = chip.words.join('-');
        chip.last = key;
      }
    });
  }
  const list = [...chips.values()].slice(0, CHIP_LIMIT);
  return list.length > 1 ? list.map(({ key, label, words }) => ({ key, label, words })) : [];
}

function haystack(row: ServiceRowView): string {
  return [row.title, serviceRowTitle(row), RUNSHEET_KIND_LABELS[row.kind], row.meta ?? '', dateTileParts(row.date, row.group === 'today')?.label ?? ''].join(' ').toLowerCase();
}

/** One chip at a time; typed words narrow what the chip leaves. Archived shows the past services instead. */
export function filterRows(groups: readonly ServiceGroupView[], chip: FilterChip | null, archived: boolean, query: string): ServiceGroupView[] {
  const typed = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return groups
    .filter((group) => (group.key === 'archived') === archived)
    .map((group) => ({
      ...group,
      services: group.services.filter((row) => {
        const own = new Set(wordsOf(nameOf(row)).map((word) => word.toLowerCase()));
        const text = haystack(row);
        return (!chip || chip.words.every((word) => own.has(word))) && typed.every((word) => text.includes(word));
      }),
    }))
    .filter((group) => group.services.length > 0);
}
