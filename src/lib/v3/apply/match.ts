import { SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { htmlToPlainText } from '@/lib/richText';
import { matchRows } from '@/lib/runsheetMatch';
import { canonicalFieldKey } from '@/lib/v3/plan/fields';
import { parseSection, SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import type { RunsheetItemRow } from '@/types/Runsheet';
import type { ApplyChange } from './types';

/** What matching reads of an activity. */
export interface MatchRow {
  id: number;
  title: string;
  siblingKey?: string;
  /** Set on a section heading: by title it matches only another heading. */
  section?: boolean;
}

export interface ApplyMatches {
  /** Source activity id to target activity id, matched as the source was before the changes. */
  before: Map<number, number>;
  /**
   * Renamed or converted rows matched by their new title and kind, for a target that already took the rename. Only
   * trusted when the sheet had already paired the two rows.
   */
  renamed: Map<number, number>;
}

function plainTitle(title: string): string {
  return htmlToPlainText(title).replace(/\s+/g, ' ').trim();
}

type FieldApplyChange = Extract<ApplyChange, { kind: 'field' }>;

function isChangeOf(change: ApplyChange, key: string): change is FieldApplyChange {
  return change.kind === 'field' && canonicalFieldKey(change.field) === key;
}

/** The source rows with deleted activities added back and, unless `keepNew`, old titles and kinds restored. */
function sourceRowsBefore(rows: readonly MatchRow[], changes: readonly ApplyChange[], keepNew: boolean): MatchRow[] {
  const byId = new Map(rows.map((row) => [row.id, { ...row }]));
  for (const change of changes) {
    if (change.kind === 'delete' && !byId.has(change.itemId)) {
      byId.set(change.itemId, { id: change.itemId, title: change.title, siblingKey: change.siblingKey, section: change.section });
    }
  }
  if (!keepNew) {
    for (const change of changes) {
      const row = byId.get(change.itemId);
      if (!row) continue;
      if (isChangeOf(change, TITLE_FIELD_KEY)) row.title = change.before;
      if (isChangeOf(change, SECTION_FIELD_KEY)) row.section = parseSection(change.before) !== undefined;
    }
  }
  return [...byId.values()];
}

function itemRow(row: MatchRow): RunsheetItemRow {
  const title = plainTitle(row.title);
  return {
    id: row.id,
    title,
    order: 0,
    duration: 0,
    attributeValues: {
      [TITLE_FIELD_KEY]: title,
      ...(row.siblingKey ? { [SIBLINGKEY_ATTRIBUTE_KEY]: row.siblingKey } : {}),
      // Matching reads only whether it is a heading.
      ...(row.section ? { [SECTION_FIELD_KEY]: 'none' } : {}),
    },
  } as RunsheetItemRow;
}

function keyCounts(rows: readonly MatchRow[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { siblingKey } of rows) {
    if (siblingKey) counts.set(siblingKey, (counts.get(siblingKey) ?? 0) + 1);
  }
  return counts;
}

/**
 * matchRows, minus every pair it could have guessed: a SIBLINGKEY that is not unique on either side,
 * an empty title, or a title match onto a row another activity holds by key. Its backfill is ignored.
 */
function pairRows(source: readonly MatchRow[], targetChannelId: number, target: readonly MatchRow[]): Map<number, number> {
  const { matches } = matchRows(source.map(itemRow), targetChannelId, target.map(itemRow));
  const sourceKeys = keyCounts(source);
  const targetKeys = keyCounts(target);
  const heldByKey = new Set(matches.filter((m) => m.via === 'siblingKey').map((m) => m.targetRow?.id));
  const pairs = new Map<number, number>();
  for (const { sourceRow, targetRow, via } of matches) {
    if (!targetRow) continue;
    const key = sourceRow.attributeValues?.[SIBLINGKEY_ATTRIBUTE_KEY];
    if (key && ((sourceKeys.get(key) ?? 0) > 1 || (targetKeys.get(key) ?? 0) > 1)) continue;
    if (via === 'title' && (!sourceRow.title || heldByKey.has(targetRow.id))) continue;
    pairs.set(sourceRow.id as number, targetRow.id as number);
  }
  return pairs;
}

export function matchApplyRows(
  sourceRows: readonly MatchRow[],
  targetChannelId: number,
  targetRows: readonly MatchRow[],
  changes: readonly ApplyChange[],
): ApplyMatches {
  const before = pairRows(sourceRowsBefore(sourceRows, changes, false), targetChannelId, targetRows);
  const after = pairRows(sourceRowsBefore(sourceRows, changes, true), targetChannelId, targetRows);
  const renamed = new Map<number, number>();
  for (const change of changes.filter((c) => isChangeOf(c, TITLE_FIELD_KEY) || isChangeOf(c, SECTION_FIELD_KEY))) {
    const target = after.get(change.itemId);
    if (target !== undefined && !before.has(change.itemId)) renamed.set(change.itemId, target);
  }
  return { before, renamed };
}
