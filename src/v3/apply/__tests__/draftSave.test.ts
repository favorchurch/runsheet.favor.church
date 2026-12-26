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

it('offers nothing for a Save that stored nothing', async () => {
  const { apply, client, save } = setup({ status: 'failed', reason: 'rock-error', error: 'x' });
  await save(SENT);
  expect(apply.getSnapshot().rows).toEqual([]);
  expect(client.list).not.toHaveBeenCalled();
});
