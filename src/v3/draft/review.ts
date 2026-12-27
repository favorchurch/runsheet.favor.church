/**
 * A draft's conflicts as the cards Review shows (runsheet 542, D6), and the pick each answers.
 */
import type { DraftConflict } from '@/lib/v3/plan/draft/types';
import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { sectionWords } from '@/lib/v3/sections/change/words';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type LastEditor } from '@/lib/v3/plan/types';
import { activityTitle, fieldLabel } from '@/v3/offline/draft';
import { around } from '@/v3/offline/reconcile';
import type { CachedServicePlan, ConflictBy } from '@/v3/offline/types';
import { conflictKey, draftPlan, type RunsheetDraft } from './model';
import type { ReviewCard } from './ui/ReviewList';

const byOf = (by: LastEditor | null): ConflictBy | undefined => (by ? { name: by.displayName, at: by.changedAt || undefined } : undefined);

/** What this draft holds for one row, as field and value. */
function ownValues(draft: RunsheetDraft, itemId: number): Array<[string, string]> {
  return [...Object.values(draft.edits.cells), ...draft.edits.groups.flatMap((group) => group.fields)]
    .filter((cell) => cell.itemId === itemId)
    .map((cell) => [cell.field, cell.value]);
}

/** One card for each conflict, its id the conflict's key. */
export function reviewCards(plan: CachedServicePlan, draft: RunsheetDraft, conflicts: readonly DraftConflict[]): ReviewCard[] {
  const shown = draftPlan(plan, draft).activities;
  const titles = new Map<number, string>();
  for (const [id, fields] of Object.entries(draft.seen)) titles.set(Number(id), fields[TITLE_FIELD_KEY] ?? '');
  for (const row of [...shown, ...plan.activities]) titles.set(row.id, activityTitle(row));
  const title = (id: number) => titles.get(id) || 'Untitled activity';
  // A set time reads in words: its stored form never shows.
  const label = (field: string) => (field === SECTION_FIELD_KEY ? 'Section time' : fieldLabel(plan, field));
  const shownAs = (field: string, value: string) => (field === SECTION_FIELD_KEY ? sectionWords(value, plan.serviceStartMinutes) : value);
  const change = ([field, value]: [string, string]) => ({ field, label: label(field), value: shownAs(field, value) });

  return conflicts.map((conflict): ReviewCard => {
    const { itemId } = conflict;
    const base = { id: conflictKey(conflict), itemId, title: title(itemId), by: byOf(conflict.by) };
    switch (conflict.kind) {
      case 'value':
        return {
          ...base,
          kind: 'field',
          field: conflict.field,
          fieldLabel: label(conflict.field),
          mine: shownAs(conflict.field, conflict.yours),
          theirs: shownAs(conflict.field, conflict.theirs),
        };
      case 'changed':
        return { ...base, kind: 'deletedHere', changes: conflict.changes.map((c) => change([c.field, c.theirs])) };
      case 'deleted': {
        const seen = draft.seen[itemId] ?? {};
        const own = ownValues(draft, itemId);
        const durationMinutes = Number(seen[DURATION_FIELD_KEY]) || 0;
        return {
          ...base,
          kind: 'deleted',
          changes: own.map(change),
          durationMinutes,
          restore: {
            title: seen[TITLE_FIELD_KEY] ?? '',
            durationMinutes,
            songItemId: Number(seen[SONG_FIELD_KEY]) || null,
            attributeValues: seen,
            position: Math.max(0, draft.edits.baseOrder.indexOf(itemId)),
            afterIds: draft.edits.baseOrder.slice(0, Math.max(0, draft.edits.baseOrder.indexOf(itemId))).reverse(),
          },
        };
      }
      case 'moved': {
        const mine = shown.map((row) => row.id);
        return {
          ...base,
          kind: 'moved',
          afterIds: mine.slice(0, Math.max(0, mine.indexOf(itemId))).reverse(),
          mineOrder: around(mine, itemId, title),
          theirsOrder: around(plan.activities.map((row) => row.id), itemId, title),
        };
      }
    }
  });
}
