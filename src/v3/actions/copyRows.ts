import { titleKeys, uniqueKeylessPairs } from '@/lib/v3/songs/titleKey';
import { fieldValuesEqual, resolveFieldKind, validateFieldValue } from '@/lib/v3/plan/fields';
import { isRosterRow } from '@/lib/v3/plan/planModel';
import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { endsTooEarly, endTooEarlyError } from '@/lib/v3/sections/change/timing';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type PlanActivity, type ServicePlan } from '@/lib/v3/plan/types';
import { sectionWords } from '@/lib/v3/sections/change/words';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { matchTitle, pairKey, planFieldValues, plainText, type PlanFieldValue } from './fieldModel';

export const COPY_ROWS_LABEL = 'Copy rows to another service';
export const COPY_ROWS_LIMIT = 100;

export interface CopyRowsInput {
  sourceId: number;
  targetId: number;
  itemIds: number[];
  includePeople: boolean;
}

export interface CopyRowsApplyInput extends CopyRowsInput {
  fingerprint: string;
  replaceFields: string[];
}

export interface CopyCell {
  /** Unique for a source row and key within one destination. */
  id: string;
  field: PlanFieldValue;
  base: PlanFieldValue;
  conflict: boolean;
}

export interface CopyRowIdentity {
  title: string;
  /** Set on a section heading: by title it matches only another heading. */
  section?: true;
  sourceLineage?: string;
  targetLineage?: string;
  viaLineage: boolean;
}

export interface CopyPreviewRow {
  sourceId: number;
  title: string;
  number: number;
  identity: CopyRowIdentity;
  targetId?: number;
  kind: 'add' | 'update' | 'conflict' | 'same';
  addFields: PlanFieldValue[];
  updates: CopyCell[];
  notes: string[];
  /**
   * Copying in only: why this new heading is not added with nothing ticked (also in `notes`). Ticked
   * replacements can still make room for it: landCopyFrom then gives it a place.
   */
  heldForEnd?: string;
}

export interface CopyRowsPreview {
  fingerprint: string;
  rows: Array<Omit<CopyPreviewRow, 'identity'>>;
}

export type CopyRowsPreviewResult = { success: true; preview: CopyRowsPreview } | { success: false; error: string };
export type CopyRowsApplyResult = {
  added: number;
  updated: number;
  failures: string[];
  error?: string;
};

function indexRows(activities: readonly PlanActivity[], keyOf: (activity: PlanActivity) => string | undefined) {
  const index = new Map<string, PlanActivity[]>();
  for (const activity of activities) {
    const key = keyOf(activity);
    if (!key) continue;
    const matching = index.get(key) ?? [];
    matching.push(activity);
    index.set(key, matching);
  }
  return index;
}

function emptyField(field: PlanFieldValue): boolean {
  if (field.kind === 'title' || field.kind === 'duration') return false;
  if (field.kind === 'richText') return !field.text && !/<(?:img|video|audio|hr)\b/i.test(field.raw);
  return !field.raw.trim();
}

export const SECTION_UNAVAILABLE_NOTE = "Section time isn't available in this service.";

/** What the target holds in a field the matched row has no value for yet: an activity's set time or song key. */
function missingBase(field: PlanFieldValue, target: ServicePlan): PlanFieldValue | undefined {
  const enabled = (field.key === SECTION_FIELD_KEY && target.sectionsEnabled) || (field.key === SONG_KEYS_FIELD_KEY && target.songKeysEnabled);
  return enabled ? { ...field, raw: '', text: '' } : undefined;
}

/** A set time as the destination will read it: its end is a clock time there. */
function inTarget(field: PlanFieldValue, target: ServicePlan): PlanFieldValue {
  return field.kind === 'section' ? { ...field, text: sectionWords(field.raw, target.serviceStartMinutes) } : field;
}

/** The normalized title is for matching; the displayed row number is never a write key. */
export function planCopyRows(
  source: ServicePlan,
  target: ServicePlan,
  itemIds: readonly number[],
  includePeople: boolean,
  targetHasSong = true,
  lineage: { source?: Partial<Record<number, string>>; target?: Partial<Record<number, string>> } = {},
  /** Off when copying in, which checks a new heading against the ticked replacements instead. */
  checkEnds = true,
  /** Links are made between the services of one day: on two days, two rows with different ones say nothing. */
  otherDay = false,
): CopyPreviewRow[] {
  const sourceByTitle = indexRows(source.activities, (row) => pairKey(row));
  const targetByTitle = indexRows(target.activities, (row) => pairKey(row));
  const sourceByLineage = indexRows(source.activities, (row) => lineage.source?.[row.id]);
  const targetByLineage = indexRows(target.activities, (row) => lineage.target?.[row.id]);
  const exactSource = new Set<PlanActivity>();
  const exactTarget = new Set<PlanActivity>();
  for (const [key, rows] of sourceByLineage) {
    const targets = targetByLineage.get(key);
    if (rows.length === 1 && targets?.length === 1) { exactSource.add(rows[0]); exactTarget.add(targets[0]); }
  }
  for (const [key, rows] of sourceByTitle) {
    const targets = targetByTitle.get(key);
    if (rows.length === 1 && targets?.length === 1 && !exactSource.has(rows[0]) && !exactTarget.has(targets[0])) { exactSource.add(rows[0]); exactTarget.add(targets[0]); }
  }
  const keyless = uniqueKeylessPairs(
    source.activities, target.activities,
    new Set(source.activities.filter((row) => !exactSource.has(row))),
    new Set(target.activities.filter((row) => !exactTarget.has(row))),
    (row) => `${row.section ? '\x01' : ''}${row.titleText || plainText(row.title)}`,
    (name) => name.toLowerCase().replace(/\s+/g, ' ').trim(),
  );
  const selected = new Set(itemIds);
  return source.activities.flatMap((activity, index): CopyPreviewRow[] => {
    if (!selected.has(activity.id)) return [];
    const title = matchTitle(activity);
    const key = pairKey(activity);
    const otherKind = pairKey(activity, !activity.section);
    const preview: CopyPreviewRow = {
      sourceId: activity.id,
      title: activity.titleText || plainText(activity.title),
      number: index + 1,
      identity: { title, viaLineage: false },
      kind: 'same',
      addFields: [],
      updates: [],
      notes: [],
    };
    const sourceLineage = lineage.source?.[activity.id];
    const related = sourceLineage ? targetByLineage.get(sourceLineage) ?? [] : [];
    const sameTitle = targetByTitle.get(key) ?? [];
    const viaLineage = related.length === 1;
    const matches = viaLineage ? related : sameTitle.length ? sameTitle : (keyless.has(activity) ? [keyless.get(activity)!] : []);
    const match = matches[0];
    const targetLineage = match ? lineage.target?.[match.id] : undefined;
    preview.identity = { title: !viaLineage && !sameTitle.length && match ? matchTitle(match) : title, ...(activity.section ? { section: true as const } : {}), sourceLineage, targetLineage, viaLineage };

    // Existing lineage is stronger than visible title and survives a rename. Never write keys,
    // backfill lineage, or let the title fallback override contradictory or duplicated keys.
    const duplicatedLineage = sourceLineage && (sourceByLineage.get(sourceLineage)?.length !== 1 || related.length > 1);
    const conflictingTitle = !viaLineage && (sourceByTitle.get(key)?.length !== 1 || matches.length > 1 || (
      targetLineage && ((sourceLineage && !otherDay) || sourceByLineage.has(targetLineage) || (targetByLineage.get(targetLineage)?.length ?? 0) > 1)
    ));
    if (!title || isRosterRow({ title: preview.title }) || duplicatedLineage || conflictingTitle) {
      preview.kind = 'conflict';
      preview.notes.push(!title ? 'This row needs a title.' : 'This row cannot be matched uniquely.');
      return [preview];
    }
    // The only row of that name here is the other kind: adding this one would likely double it.
    if (!match && targetByTitle.has(otherKind) && !sourceByTitle.has(otherKind)) {
      preview.kind = 'conflict';
      preview.notes.push(activity.section && !target.sectionsEnabled
        ? SECTION_UNAVAILABLE_NOTE
        : `“${preview.title}” is ${activity.section ? 'an activity' : 'a section'} in this service, not ${activity.section ? 'a section' : 'an activity'}.`);
      return [preview];
    }
    if (match) preview.targetId = match.id;
    const targetFields = new Map(match ? planFieldValues(target, match).map((field) => [field.key, field]) : []);
    const offered = planFieldValues(source, activity).filter((field) => resolveFieldKind(field.key, source.columns) === field.kind);
    // Matched by lineage to a row that is still a heading: copying this activity takes its set time off.
    const unsets: PlanFieldValue | undefined = match?.section && !activity.section
      ? { key: SECTION_FIELD_KEY, label: 'Section time', kind: 'section', raw: '', text: '' }
      : undefined;
    if (unsets) offered.push(unsets);
    for (const field of offered) {
      if ((!includePeople && field.kind === 'person') || (field !== unsets && emptyField(field))) continue;
      // A key belongs to its song: it goes to a row that holds that song, or is getting it.
      const isKey = field.key === SONG_KEYS_FIELD_KEY;
      const songReplaced = isKey && preview.updates.some((cell) => cell.field.key === SONG_FIELD_KEY);
      if (isKey && match && !songReplaced && (match.songItemId ?? null) !== (activity.songItemId ?? null)) continue;
      const compatible = resolveFieldKind(field.key, target.columns) === field.kind &&
        (field.key !== SONG_FIELD_KEY || targetHasSong) && (field.key !== SECTION_FIELD_KEY || Boolean(target.sectionsEnabled)) &&
        (!isKey || (targetHasSong && Boolean(target.songKeysEnabled)));
      const base = targetFields.get(field.key) ?? (match ? missingBase(field, target) : undefined);
      if (match && !viaLineage && field.key === TITLE_FIELD_KEY) continue;
      if (!compatible || (match && !base)) {
        preview.notes.push(field.key === SECTION_FIELD_KEY ? SECTION_UNAVAILABLE_NOTE : `${field.label} isn't available in this service.`);
        continue;
      }
      // Replacing the song clears the key there, so an equal key is written again.
      if (base && !songReplaced && fieldValuesEqual(field.kind, field.raw, base.raw)) continue;
      if (validateFieldValue(field.kind, field.raw)) {
        preview.notes.push(`${field.label} cannot be copied in its current format.`);
        continue;
      }
      if (!match) preview.addFields.push(inTarget(field, target));
      else if (base) {
        // Making an activity into a heading is a replacement even though it holds no set time yet.
        const converts = field.key === SECTION_FIELD_KEY && !match.section;
        // With a new song the key is not a question of its own: it comes with the song or not at all.
        // A key typed in the title there is the key being played, so another one replaces it.
        const typed = isKey && !songReplaced && emptyField(base) ? titleKeys((match.titleText || plainText(match.title)).trimEnd())?.text : undefined;
        if (typed === field.raw) continue;
        const conflict = !songReplaced && (converts || !emptyField(base) || Boolean(typed));
        preview.updates.push({ id: `${activity.id}:${field.key}`, field: inTarget(field, target), base: { ...inTarget(base, target), ...(typed ? { text: typed } : {}) }, conflict });
      }
    }
    if (!match) {
      // A heading without its SECTION value would arrive as an ordinary activity.
      const required = [TITLE_FIELD_KEY, DURATION_FIELD_KEY, ...(activity.section ? [SECTION_FIELD_KEY] : [])];
      preview.kind = required.every((key) => preview.addFields.some((field) => field.key === key)) ? 'add' : 'conflict';
      const appended = { id: 0, durationMinutes: 0, section: activity.section };
      if (checkEnds && preview.kind === 'add' && activity.section && endsTooEarly([...target.activities, appended], new Set([0])) !== null) {
        preview.kind = 'conflict';
        preview.notes.push(endTooEarlyError(preview.title));
      }
    } else if (selectedCopyUpdates(preview, new Set()).length > 0) preview.kind = 'update';
    else if (preview.updates.length || preview.notes.length) preview.kind = 'conflict';
    return [preview];
  });
}

export function selectedCopyUpdates(row: Pick<CopyPreviewRow, 'updates'>, replacements: ReadonlySet<string>): CopyCell[] {
  const selected = row.updates.filter((update) => !update.conflict || replacements.has(update.id));
  // A key never goes without the song this row was offered.
  const songLeft = row.updates.some((update) => update.field.key === SONG_FIELD_KEY) && !selected.some((update) => update.field.key === SONG_FIELD_KEY);
  return songLeft ? selected.filter((update) => update.field.key !== SONG_KEYS_FIELD_KEY) : selected;
}

export function copyPreviewHasWrites(rows: ReadonlyArray<Pick<CopyPreviewRow, 'kind' | 'updates'>>, replacements: ReadonlySet<string>): boolean {
  return rows.some((row) => row.kind === 'add' || selectedCopyUpdates(row, replacements).length > 0);
}
