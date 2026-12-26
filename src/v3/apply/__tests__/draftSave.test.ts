import type { SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import type { ApplyClient } from '../client';
import { createApplyController } from '../controller';

/* Runsheet 542: one Save of a draft gives one Apply offer with every change of it. */

const TARGET = { channelId: 2292, name: 'MNL Sunday Service // December 13, 2026 // 11AM', time: '11AM' };
const SENT = { channelId: 2291, saveKey: 'k', baseOrder: [], fields: [], newRows: [], groups: [], moves: [], deletes: [] };

function setup(result: SaveDraftResult) {
  const client = { list: jest.fn(async () => ({ success: true, targets: [TARGET] })) } as unknown as ApplyClient;
  const apply = createApplyController({ channelId: 2291, client });
  apply.setSource(fixturePlan({ canEdit: true }));
  return { apply, client, save: apply.wrapDraft(async () => result) };
}

it('lists every change of the Save at once', async () => {
  const { apply, client, save } = setup({
    status: 'saved',
    items: [],
    conflicts: [],
    newIds: {},
    changes: [
      { kind: 'field', itemId: ACT.mc2, field: 'ACTIVITYTITLE', fieldKind: 'title', before: 'MC2', after: 'MC2 and offering', title: 'MC2' },
      { kind: 'field', itemId: ACT.mc2, field: 'DURATION', fieldKind: 'duration', before: '5', after: '4', title: 'MC2' },
      { kind: 'made', itemId: 500 },
    ],
    history: { recorded: true },
  });
  await save(SENT);
  await Promise.resolve();
  const snapshot = apply.getSnapshot();
  expect(snapshot.rows.map((row) => row.field).sort()).toEqual(['ACTIVITYTITLE', 'DURATION']);
  expect(snapshot.added).toBe(1);
  expect(client.list).toHaveBeenCalledTimes(1);
});

it('takes a removal off only for the row that brought it back, not for another draft’s row of the same id', async () => {
  const restore = { title: 'MC2', durationMinutes: 5, songItemId: null, attributeValues: {}, afterItemId: ACT.slowSongs, position: 6 };
  const saved = { status: 'saved', items: [], conflicts: [], history: { recorded: true } } as const;
  const results: SaveDraftResult[] = [
    { ...saved, items: [], conflicts: [], newIds: {}, changes: [{ kind: 'deleted', itemId: ACT.mc2, title: 'MC2', restore }] },
    { ...saved, items: [], conflicts: [], newIds: { n1: 700 }, changes: [{ kind: 'made', itemId: 700 }] },
    { ...saved, items: [], conflicts: [], newIds: { n1: 701 }, changes: [{ kind: 'made', itemId: 701 }] },
  ];
  const client = { list: jest.fn(async () => ({ success: true, targets: [TARGET] })) } as unknown as ApplyClient;
  const apply = createApplyController({ channelId: 2291, client });
  apply.setSource(fixturePlan({ canEdit: true }));
  const save = apply.wrapDraft(async () => results.shift()!);
  const deletes = () => apply.getSnapshot().rows.filter((row) => row.kind === 'delete');

  await save(SENT);
  apply.broughtBack('first', -1, restore);
  // The draft was dropped, and the next one's first new row is n1 too.
  await save({ ...SENT, saveKey: 'second' });
  expect(deletes()).toHaveLength(1);
  await save({ ...SENT, saveKey: 'first' });
  expect(deletes()).toHaveLength(0);
});

it('offers nothing for a Save that stored nothing', async () => {
  const { apply, client, save } = setup({ status: 'failed', reason: 'rock-error', error: 'x' });
  await save(SENT);
  expect(apply.getSnapshot().rows).toEqual([]);
  expect(client.list).not.toHaveBeenCalled();
});
