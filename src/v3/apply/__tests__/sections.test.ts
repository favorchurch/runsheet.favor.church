import { describe, expect, it } from '@jest/globals';
import type { ApplySectionChangeInput, ApplySectionChangeResult } from '@/lib/v3/sections/change/types';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { createApplyController } from '../controller';
import { changesFor, createChangeList } from '../list';

const plan = fixturePlan({ canEdit: true });
const client = {
  list: async () => ({ success: true as const, targets: [] }),
  read: async () => ({ success: true as const, fits: [] }),
  apply: async () => ({ success: true as const, outcomes: [] }),
  phase: async () => null,
};

function controller() {
  const apply = createApplyController({ channelId: plan.channelId, client });
  apply.setSource(plan);
  return apply;
}

const answer = (input: ApplySectionChangeInput, insertedItemId: number | null): ApplySectionChangeResult => ({
  status: 'saved',
  saved: input.fields,
  insertedItemId,
  inverse: { fields: [] },
  history: { recorded: true },
});

/** The inverse of a removal: the heading that was taken out. */
const removed = { fields: [], insert: { beforeItemId: null, title: 'After', section: { kind: 'none' as const } } };

const convert: ApplySectionChangeInput = {
  channelId: plan.channelId,
  requestKey: 'k',
  fields: [
    { itemId: ACT.sermon, field: 'SECTION', baseValue: null, value: 'end:75' },
    { itemId: ACT.sermon, field: 'DURATION', baseValue: '45', value: '0' },
  ],
  insert: { beforeItemId: null, title: 'After', section: { kind: 'none' } },
};

describe('the Apply list and a section change', () => {
  it('offers its fields, counts the added heading as a new row, and forgets them on Undo', async () => {
    const apply = controller();

    await apply.wrapSectionChange(async (input) => answer(input, 999))(convert);

    expect(apply.getSnapshot().rows.map((row) => [row.key, row.before, row.after])).toEqual([
      [`${ACT.sermon}:SECTION`, '', 'end:75'],
      [`${ACT.sermon}:DURATION`, '45', '0'],
    ]);
    expect(apply.getSnapshot().added).toBe(1);
    expect(apply.fieldName('SECTION', 'section')).toBe('Section time');
    expect(apply.show('section', 'end:75')).not.toContain('end:');

    const undo = { ...convert, insert: undefined, remove: { itemId: 999, title: 'After', section: 'none' }, fields: convert.fields.map((f) => ({ ...f, baseValue: f.value, value: f.baseValue ?? '' })) };
    await apply.wrapSectionChange(async (input) => ({ ...answer(input, null), inverse: removed }) as ApplySectionChangeResult)(undo);
    expect(apply.getSnapshot().rows).toEqual([]);
    expect(apply.getSnapshot().added).toBe(0);
  });

  it('lists a heading it removes, that was there before this visit, as a delete of a section', async () => {
    const apply = controller();

    await apply.wrapSectionChange(async (input) => ({ ...answer(input, null), inverse: removed }) as ApplySectionChangeResult)({
      channelId: plan.channelId,
      requestKey: 'r',
      fields: [],
      remove: { itemId: ACT.sermon, title: 'After', section: 'none' },
    });

    expect(apply.getSnapshot().rows).toEqual([expect.objectContaining({ key: `${ACT.sermon}:`, kind: 'delete', section: true, title: 'After' })]);
  });

  it('lists nothing for a change that was not saved', async () => {
    const apply = controller();
    await apply.wrapSectionChange(async () => ({ status: 'failed', reason: 'rock-error', error: 'No.' }))(convert);
    expect(apply.getSnapshot().rows).toEqual([]);
  });

  it('sends a section change a service never took, so the row there is still found', () => {
    const list = createChangeList();
    list.saved({ itemId: 1, field: 'SECTION', kind: 'section', before: '', after: 'end:75', title: 'Songs' });
    list.saved({ itemId: 1, field: 'DURATION', kind: 'duration', before: '18', after: '0', title: 'Songs' });
    const rows = list.rows().map((row) => (row.field === 'SECTION' ? { ...row, done: new Set([44]) } : row));

    expect(changesFor(rows, 44).map((change) => change.id)).toEqual(['1:SECTION', '1:DURATION']);
  });

  it('marks a deleted heading so it is only matched with a heading', () => {
    const list = createChangeList();
    list.deleted(1, { title: 'Songs', durationMinutes: 0, songItemId: null, attributeValues: { SECTION: 'none' }, afterItemId: null, position: 0 }, 'Songs');
    expect(changesFor(list.rows(), 44)).toEqual([{ id: '1:', kind: 'delete', itemId: 1, title: 'Songs', section: true }]);
  });
});
