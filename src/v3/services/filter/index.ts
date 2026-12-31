import { RUNSHEET_KIND_LABELS } from '@/lib/runsheetKind';
import { dateTileParts, serviceRowMeta, serviceRowTitle, type ServiceGroupView, type ServiceRowView } from '../model';
import { NO_RUNSHEET_YET, globalRowMeta, type GlobalGroupView, type GlobalRowView } from '../global/model';

export const CHIP_LIMIT = 8;
export const ARCHIVED_CHIP = 'archived';
export interface FilterChip { key: string; label: string; words: string[] }
export interface FilterAddress { show: string; q: string }

type Row = ServiceRowView | GlobalRowView;
type Group = ServiceGroupView | GlobalGroupView;
const DROP = new Set('the and of at in on for with to a an by favor church service services session night hour class event am pm mnl bne sel january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec'.split(' '));
const wordsOf = (name: string) => name.replace(/\(\d{4}-\d{2}-\d{2}\)/g, ' ').split(/[^\p{L}\p{N}']+/u).filter(Boolean);
const useful = (word: string) => word.length > 1 && !/^\d/.test(word) && !DROP.has(word.toLowerCase());
const nameOf = (row: Row) => row.name || ('title' in row ? row.title : '');
const rowsOf = (group: Group): Row[] => 'services' in group ? group.services : group.rows;

/** Rows must be supplied in their displayed chronological order. */
export function filterChips(rows: readonly Row[]): FilterChip[] {
  const upcoming = rows.filter((row) => row.group !== 'archived');
  const sets = new Map<string, Set<number>>();
  upcoming.forEach((row, index) => wordsOf(nameOf(row)).filter(useful).forEach((word) => {
    const key = word.toLowerCase();
    sets.set(key, (sets.get(key) ?? new Set()).add(index));
  }));
  const chips = new Map<string, FilterChip & { last: string }>();
  upcoming.forEach((row) => {
    const words = wordsOf(nameOf(row));
    words.forEach((word, i) => {
      const key = word.toLowerCase();
      const set = sets.get(key);
      if (!useful(word) || !set || set.size === upcoming.length) return;
      const signature = [...set].join(',');
      const chip = chips.get(signature);
      if (!chip) chips.set(signature, { key, label: word, words: [key], last: key });
      else if (chip.words.length < 2 && !chip.words.includes(key) && words[i - 1]?.toLowerCase() === chip.last) {
        chip.label += ` ${word}`;
        chip.words.push(key);
        chip.key = chip.words.join('-');
        chip.last = key;
      }
    });
  });
  const list = [...chips.values()].slice(0, CHIP_LIMIT);
  return list.length < 2 ? [] : list.map(({ key, label, words }) => ({ key, label, words }));
}

/**
 * The word a row carries as its pill: of the words that find it, the one that finds the fewest rows, so a
 * Kids service says Kids beside the others of its venue. The Global mark already says Global.
 */
export function pillFinder(rows: readonly Row[], chips: readonly FilterChip[]): (row: Row) => FilterChip | null {
  const wordsIn = (row: Row) => new Set(wordsOf(nameOf(row)).map((word) => word.toLowerCase()));
  const finds = (chip: FilterChip, own: Set<string>) => chip.words.every((word) => own.has(word));
  const all = rows.map(wordsIn);
  const ranked = chips
    .filter((chip) => chip.key !== 'global')
    .map((chip) => ({ chip, count: all.filter((own) => finds(chip, own)).length }))
    .sort((a, b) => a.count - b.count);
  return (row) => {
    const own = wordsIn(row);
    return ranked.find(({ chip }) => finds(chip, own))?.chip ?? null;
  };
}

function haystack(row: Row): string {
  const date = dateTileParts(row.date, row.group === 'today' && !('fromYesterday' in row && row.fromYesterday))?.label ?? '';
  if ('scheduleId' in row) return [row.name, row.time, date, 'global', globalRowMeta(row), row.categoryName, row.manilaTime].join(' ').toLowerCase();
  return [row.title, serviceRowTitle(row), row.time, date, RUNSHEET_KIND_LABELS[row.kind], serviceRowMeta(row), row.awaiting ? NO_RUNSHEET_YET : '']
    .join(' ')
    .toLowerCase();
}

export function filterRows(groups: readonly ServiceGroupView[], chip: FilterChip | null, archived: boolean, query: string): ServiceGroupView[];
export function filterRows(groups: readonly GlobalGroupView[], chip: FilterChip | null, archived: boolean, query: string): GlobalGroupView[];
export function filterRows(groups: readonly Group[], chip: FilterChip | null, archived: boolean, query: string): Group[] {
  const available = filterChips(groups.flatMap(rowsOf));
  const active = !archived && chip && available.find((candidate) => candidate.key === chip.key);
  const typed = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return groups.filter((group) => (group.key === 'archived') === archived).map((group) => {
    const rows = rowsOf(group).filter((row) => {
      const own = new Set(wordsOf(nameOf(row)).map((word) => word.toLowerCase()));
      return (!active || active.words.every((word) => own.has(word))) && typed.every((word) => haystack(row).includes(word));
    });
    return 'services' in group ? { ...group, services: rows as ServiceRowView[] } : { ...group, rows: rows as GlobalRowView[] };
  }).filter((group) => rowsOf(group).length > 0);
}

/** Unknown show values remain harmless: callers select only a chip present in the current list. */
export function readFilterAddress(search: string | URLSearchParams): FilterAddress {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search;
  return { show: params.get('show') ?? '', q: params.get('q') ?? '' };
}

/** Preserve unrelated parameters and the hash when updating the address. */
export function writeFilterAddress(url: string, filter: FilterAddress): string {
  const parsed = new URL(url, 'http://filter.local');
  for (const key of ['show', 'q'] as const) {
    if (filter[key]) parsed.searchParams.set(key, filter[key]);
    else parsed.searchParams.delete(key);
  }
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}
