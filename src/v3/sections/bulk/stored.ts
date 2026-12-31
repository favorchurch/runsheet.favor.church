/**
 * What a draft's Save stored about sections, for Undo (runsheet 255): each section change as one change and the
 * change that takes it back, so one step of Undo takes all of it.
 */
import { parseSection, SECTION_FIELD_KEY, sectionToStored } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY, type PlanActivity } from '@/lib/v3/plan/types';
import type { SectionChange } from '@/lib/v3/sections/change/types';
import type { RunsheetDraft } from '@/v3/draft/model';
import type { StoredResult } from '@/v3/workspace/cardsDraft/useCardsDraft';

type Cell = Extract<StoredResult['changes'][number], { kind: 'field' }>;

export interface StoredSection {
  /** The row the step is about: the one whose type or set time changed. */
  id: number;
  forward: SectionChange;
  back: SectionChange;
  /** The heading the change made or took out, which Undo or Redo may make again under a new id. */
  headingId: number | null;
}

/** `held`: the stored rows before the Save. `now`: the rows with what it stored. */
export function storedSections(before: RunsheetDraft, result: StoredResult, held: readonly PlanActivity[], now: readonly PlanActivity[]): StoredSection[] {
  // Only rows that were stored before this Save: a row it made is taken back by taking the row out.
  const stored = new Set(held.map((row) => row.id));
  const cells = result.changes.filter((change): change is Cell => change.kind === 'field' && stored.has(change.itemId));
  const taken = new Set<Cell>();
  const take = (wanted: ReadonlyArray<{ itemId: number; field: string }>) =>
    wanted.flatMap(({ itemId, field }) => {
      const cell = cells.find((one) => one.itemId === itemId && one.field === field && !taken.has(one));
      if (cell) taken.add(cell);
      return cell ?? [];
    });
  // A row whose type changes takes its minutes with it, also minutes typed apart from the change: a heading
  // refuses minutes, so no later step could write them back.
  const withMinutes = (wanted: ReadonlyArray<{ itemId: number; field: string }>) =>
    take([...wanted, ...wanted.filter((one) => one.field === SECTION_FIELD_KEY).map(({ itemId }) => ({ itemId, field: DURATION_FIELD_KEY }))]);
  const step = (mine: readonly Cell[]): StoredSection => ({
    id: (mine.find((cell) => cell.field === SECTION_FIELD_KEY) ?? mine[0]).itemId,
    forward: { fields: mine.map(({ itemId, field, before: was, after }) => ({ itemId, field, baseValue: was, value: after })) },
    back: { fields: mine.map(({ itemId, field, before: was, after }) => ({ itemId, field, baseValue: after, value: was })) },
    headingId: null,
  });

  const steps = before.edits.groups.flatMap((group) => {
    const mine = withMinutes(group.fields);
    // A group that wrote no stored cell only added a heading, which is taken back as an added row is.
    if (mine.length === 0) return [];
    const one = step(mine);
    const made = result.newIds[`g${-group.id}`];
    if (group.insert && made !== undefined) {
      // A row this Save made under it is not there yet when Redo makes the heading again.
      const beforeItemId = now.slice(now.findIndex((row) => row.id === made) + 1).find((row) => stored.has(row.id))?.id ?? null;
      one.forward.insert = { beforeItemId, title: group.insert.title, section: group.insert.section };
      one.back.remove = { itemId: made, title: group.insert.title, section: sectionToStored(group.insert.section) };
      one.headingId = made;
    }
    const removed = group.remove;
    if (removed && result.changes.some((change) => change.kind === 'deleted' && change.itemId === removed.itemId)) {
      const under = held.slice(held.findIndex((row) => row.id === removed.itemId) + 1).find((row) => now.some((kept) => kept.id === row.id));
      one.forward.remove = { itemId: removed.itemId, title: removed.baseFields[TITLE_FIELD_KEY] ?? '', section: removed.baseFields[SECTION_FIELD_KEY] ?? '' };
      one.back.insert = {
        beforeItemId: under?.id ?? null,
        title: removed.baseFields[TITLE_FIELD_KEY] ?? '',
        section: parseSection(removed.baseFields[SECTION_FIELD_KEY]) ?? { kind: 'none' },
      };
      one.headingId = removed.itemId;
    }
    return [one];
  });
  // A section value stored outside a group: a heading the review turned into a row.
  for (const cell of cells.filter((one) => one.field === SECTION_FIELD_KEY && !taken.has(one))) steps.push(step(withMinutes([cell])));
  return steps;
}
