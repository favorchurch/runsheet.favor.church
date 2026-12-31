import { htmlToPlainText } from '@/lib/richText';
import { findDisallowedMarkup, isRosterRow, MAX_DURATION_MINUTES, sortRows } from '@/lib/v3/plan';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { isRestrictedPreacherNoteField } from '@/lib/v3/store/redaction';
import { getRunsheetKind } from '@/lib/runsheetKind';
import type { TemplateType } from '@/lib/v3/templates/model';
import type { ChangeSince, RowContent, SavedRow, WantedRow } from './types';

/** The Rock item fields a runsheet row can hold besides its Title and attributes. */
const ITEM_FIELDS = ['Status', 'StartDateTime', 'ExpireDateTime', 'Content', 'Priority'] as const;

interface RawAttribute {
  Value?: string | null;
  PersistedTextValue?: string | null;
}

export interface RawRow {
  Id: number;
  Title?: string | null;
  Order?: number | null;
  AttributeValues?: Record<string, RawAttribute | undefined>;
}

/** The runsheet's own rows in order. The hidden roster rows belong to key roles and are never touched. */
export function activityRows<T extends RawRow>(rows: readonly T[]): T[] {
  const byId = new Map(rows.map((row) => [row.Id, row]));
  return sortRows(rows.map((row) => ({ id: row.Id, order: row.Order ?? 0 })))
    .map(({ id }) => byId.get(id)!)
    .filter((row) => !isRosterRow({ title: row.Title }));
}

export function rawValues(row: RawRow): Record<string, string> {
  return Object.fromEntries(
    Object.entries(row.AttributeValues ?? {}).flatMap(([key, entry]) =>
      typeof entry?.Value === 'string' && entry.Value && !isRestrictedPreacherNoteField(key) ? [[key, entry.Value]] : [],
    ),
  );
}

export function savedRow(row: RawRow): SavedRow {
  const fields = row as unknown as Record<string, unknown>;
  const item = Object.fromEntries(
    ITEM_FIELDS.flatMap((key) => {
      const value = fields[key];
      return typeof value === 'number' || (typeof value === 'string' && value) ? [[key, value as string | number]] : [];
    }),
  );
  return {
    id: row.Id,
    order: row.Order ?? 0,
    title: row.Title ?? '',
    values: rawValues(row),
    ...(Object.keys(item).length > 0 ? { item } : {}),
  };
}

/** What people call the row. */
export function nameOf({ title, values }: RowContent): string {
  return htmlToPlainText(values[TITLE_FIELD_KEY] || title).trim() || 'Untitled activity';
}

/** The runsheet type decides the default template, by the title as every service list reads it. */
export function templateTypeOf(channelName: string): TemplateType {
  const kind = getRunsheetKind(channelName);
  return kind === 'other' ? 'events' : kind;
}

function unwritable(row: RawRow, writable: ReadonlySet<string>): string | null {
  for (const [key, entry] of Object.entries(row.AttributeValues ?? {})) {
    const value = entry?.Value;
    if (!value) {
      // Text Rock shows for a value it does not give: there would be nothing to write back.
      if (typeof value !== 'string' && entry?.PersistedTextValue) return `${key} holds a value that could not be read.`;
      continue;
    }
    if (isRestrictedPreacherNoteField(key)) return 'It holds restricted notes, which are never saved.';
    if (!writable.has(key)) return `${key} could not be written back.`;
    const markup = findDisallowedMarkup(value);
    if (markup) return `${key}: ${markup}.`;
  }
  return null;
}

/** Why this activity could not be put back exactly as it is, or null. */
export function whyNotRecreatable(row: RawRow, writable: ReadonlySet<string>): string | null {
  const { title, values } = savedRow(row);
  const heading = values[TITLE_FIELD_KEY] || title;
  if (!htmlToPlainText(heading).trim()) return 'It has no title.';
  const markup = findDisallowedMarkup(heading);
  if (markup) return `Title: ${markup}.`;
  const minutes = Number(values[DURATION_FIELD_KEY] ?? '0');
  if (!Number.isFinite(minutes) || minutes < 0 || minutes > MAX_DURATION_MINUTES) return 'Its duration is not between 0 and 1440 minutes.';
  return unwritable(row, writable);
}

/** Why a template's row could not be copied, or null. A song slot may have no title. */
export function whyNotCopyable(row: RawRow, writable: ReadonlySet<string>): string | null {
  return unwritable(row, writable);
}

/** The keys on which two rows differ. An empty value and none are the same. */
export function differingKeys(a: RowContent, b: RowContent): string[] {
  return [...new Set([...Object.keys(a.values), ...Object.keys(b.values)])].filter((key) => (a.values[key] ?? '') !== (b.values[key] ?? ''));
}

export function sameContent(a: RowContent, b: RowContent): boolean {
  return a.title === b.title && differingKeys(a, b).length === 0;
}

/** Orders that rise along the runsheet, changing as few as possible: a row made again gets a new id, so a tie would move it. */
export function risingOrders(rows: readonly SavedRow[]): number[] {
  let previous = Number.NEGATIVE_INFINITY;
  return rows.map(({ order }) => (previous = Math.max(order, previous + 1)));
}

/** The same text for the same data whatever the order of its keys, as jsonb does not keep that. */
export function stableText(value: unknown): string {
  return JSON.stringify(value, (_key, nested) =>
    nested && typeof nested === 'object' && !Array.isArray(nested)
      ? Object.fromEntries(Object.entries(nested).sort(([a], [b]) => (a < b ? -1 : 1)))
      : nested,
  );
}

const activities = (count: number) => `${count} ${count === 1 ? 'activity' : 'activities'}`;

export function resetLine(template: string, replaced: number, by: number): string {
  return `Reset to template "${template}". ${activities(replaced)} replaced by ${by}.`;
}

export function putBackLine(template: string, wanted: readonly WantedRow[], removed: number): string {
  const back = wanted.filter((row) => row.liveId === null).length;
  return `Put the runsheet back from before "${template}". ${activities(back)} came back, ${removed} removed.`;
}

/**
 * How the rows there now differ from what an operation left. `expected` pairs each row it left with the
 * row found for it now, or null for one that was removed.
 */
export function changesSince<T>(
  expected: ReadonlyArray<{ content: RowContent; now: { key: T; content: RowContent } | null }>,
  live: ReadonlyArray<{ key: T; content: RowContent }>,
): { changes: ChangeSince[]; moved: boolean } {
  const known = new Set(expected.flatMap(({ now }) => (now ? [now.key] : [])));
  const changes: ChangeSince[] = [
    ...live.filter(({ key }) => !known.has(key)).map(({ content }): ChangeSince => ({ kind: 'added', activity: nameOf(content) })),
    ...expected.flatMap(({ content, now }): ChangeSince[] => {
      if (!now) return [{ kind: 'removed', activity: nameOf(content) }];
      return sameContent(content, now.content) ? [] : [{ kind: 'changed', activity: nameOf(now.content) }];
    }),
  ];
  const left = expected.flatMap(({ now }) => (now ? [now.key] : []));
  const now = live.map(({ key }) => key).filter((key) => known.has(key));
  return { changes, moved: left.some((key, index) => key !== now[index]) };
}
