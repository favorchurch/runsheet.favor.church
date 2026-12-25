import type { ApplyToTargetInput, ReadApplyTargetInput } from '@/lib/v3/apply/types';
import type { SaveFieldResult } from '@/lib/v3/plan/types';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import type { WorkspaceActions } from '@/v3/workspace/types';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import type { ApplyClient } from '../client';
import { createApplyController, type ApplyController } from '../controller';
import { snapshotOf } from '../fixtures/data';

/* Issue 308 review: lost answers, choices kept across a re-read, and renames after a part failure. */

const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
const T11 = { channelId: 11, name: 'S // 11AM', time: '11AM' };
const T4 = { channelId: 4, name: 'S // 4PM', time: '4PM' };
const SERMON = 11;

const fits = (input: ReadApplyTargetInput, fit: 'ready' | 'same' | 'missing' = 'ready') =>
  input.changes.map((change) =>
    fit === 'missing'
      ? { id: change.id, fit }
      : { id: change.id, fit, targetItemId: change.itemId, seen: change.kind === 'field' ? change.before : change.title },
  );

function setup(over: Partial<ApplyClient> = {}) {
  const reads: ReadApplyTargetInput[] = [];
  const writes: ApplyToTargetInput[] = [];
  const client: ApplyClient = {
    list: async () => ({ success: true, targets: [T11, T4] }),
    read: async (input) => {
      reads.push(input);
      return { success: true, fits: fits(input) };
    },
    apply: async (input) => {
      writes.push(input);
      return { success: true, outcomes: input.selected.map(({ id }) => ({ id, status: 'saved' })) };
    },
    phase: async () => null,
    ...over,
  };
  const apply = createApplyController({ channelId: 9, client });
  apply.setSource(fixturePlan({ canEdit: true }));
  return { apply, reads, writes };
}

const saved: FieldSaveTransport = async ({ itemId, field, value }): Promise<SaveFieldResult> => ({ status: 'saved', itemId, field, value, history: HISTORY });
const save = (apply: ApplyController, field: string, from: string, to: string) => apply.wrapSave(saved)({ itemId: SERMON, field, baseValue: from, value: to });
const actions = (apply: ApplyController) =>
  apply.wrapActions({
    addActivity: async () => ({ status: 'saved', itemId: 100, history: HISTORY }),
    deleteActivity: async ({ itemId }: { itemId: number }) => ({ status: 'saved', itemId, history: HISTORY, restore: snapshotOf('Offering talk') }),
    restoreActivity: async () => ({ status: 'saved', itemId: 101, history: HISTORY }),
  } as unknown as WorkspaceActions);
const settle = async () => {
  for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};
async function opened(apply: ApplyController) {
  await settle();
  apply.open();
  await settle();
}
/** Refuses the rename in 11AM and takes everything else. */
const refuseRenameIn11: ApplyClient['apply'] = async ({ targetChannelId, selected }) => ({
  success: true,
  outcomes: selected.map(({ id }) =>
    targetChannelId === 11 && id.endsWith(':ACTIVITYTITLE') ? { id, status: 'left', reason: 'Held.' } : { id, status: 'saved' },
  ),
});
const titles = (input: ReadApplyTargetInput) =>
  input.changes.map((change) => (change.kind === 'delete' ? ['delete', change.title] : [change.field, change.before, change.after]));

describe('a lost answer', () => {
  it.each<['same' | 'missing', string]>([
    ['same', 'field'],
    ['missing', 'delete'],
  ])('is settled when the service then reads %s for a %s', async (after, kind) => {
    let landed = false;
    const { apply } = setup({
      read: async (input) => ({ success: true, fits: fits(input, landed ? after : 'ready') }),
      apply: async () => {
        landed = true;
        throw new Error('offline');
      },
    });
    if (kind === 'field') await save(apply, 'LIGHTING', 'a', 'b');
    else await actions(apply).deleteActivity({ itemId: SERMON });
    await opened(apply);
    await apply.apply();
    await settle();
    expect(apply.getSnapshot()).toMatchObject({ sheet: null, rows: [], toast: 'Applied to 11AM and 4PM.' });
  });
});

it('keeps what was unticked when the sheet has to read again', async () => {
  const { apply, writes } = setup();
  await save(apply, 'LIGHTING', 'a', 'b');
  await opened(apply);
  apply.tickTarget(4, false);
  await save(apply, 'LIGHTING', 'b', 'c');
  await apply.apply();
  await settle();
  expect([...apply.getSnapshot().sheet!.offTargets]).toEqual([4]);
  await apply.apply();
  expect(writes.map((input) => input.targetChannelId)).toEqual([11]);
});

describe('a rename after a part failure', () => {
  it('knows a service left unticked never took it', async () => {
    const { apply, reads } = setup({ apply: refuseRenameIn11 });
    await save(apply, 'ACTIVITYTITLE', 'Sermon', 'Offering talk');
    await opened(apply);
    apply.tickTarget(4, false);
    await apply.apply();
    apply.close();
    await actions(apply).deleteActivity({ itemId: SERMON });
    reads.length = 0;
    await opened(apply);
    expect(titles(reads.find((input) => input.targetChannelId === 4)!)).toEqual([['delete', 'Sermon']]);
  });

  it('still sends an unticked rename for matching with a later change', async () => {
    const { apply, reads, writes } = setup({ apply: refuseRenameIn11 });
    await save(apply, 'ACTIVITYTITLE', 'Sermon', 'Offering talk');
    await opened(apply);
    apply.tickTarget(4, false);
    await apply.apply();
    apply.close();
    await save(apply, 'LIGHTING', 'a', 'b');
    reads.length = 0;
    await opened(apply);
    expect(titles(reads.find((input) => input.targetChannelId === 4)!)).toEqual([
      ['ACTIVITYTITLE', 'Sermon', 'Offering talk'],
      ['LIGHTING', 'a', 'b'],
    ]);
    writes.length = 0;
    await apply.apply();
    expect(writes.find((input) => input.targetChannelId === 4)?.selected.map((one) => one.id) ?? []).toEqual([]);
  });

  it('matches a service by the name it was last given, after the activity is renamed again', async () => {
    const { apply, reads } = setup({
      apply: async ({ targetChannelId, selected }) => ({
        success: true,
        outcomes: selected.map(({ id }) => (targetChannelId === 4 ? { id, status: 'left', reason: 'Held.' } : { id, status: 'saved' })),
      }),
    });
    await save(apply, 'ACTIVITYTITLE', 'Sermon', 'Offering talk');
    await opened(apply);
    await apply.apply();
    apply.close();
    await save(apply, 'ACTIVITYTITLE', 'Offering talk', 'Giving talk');
    reads.length = 0;
    await opened(apply);
    expect(titles(reads.find((input) => input.targetChannelId === 11)!)).toEqual([['ACTIVITYTITLE', 'Offering talk', 'Giving talk']]);
    expect(titles(reads.find((input) => input.targetChannelId === 4)!)).toEqual([['ACTIVITYTITLE', 'Sermon', 'Giving talk']]);
  });
});

it('still does not list an added activity brought back after a dismiss', async () => {
  const { apply } = setup();
  const wrapped = actions(apply);
  await wrapped.addActivity({ afterItemId: null, title: 'New' });
  const gone = await wrapped.deleteActivity({ itemId: 100 });
  apply.dismiss();
  if (gone.status !== 'saved') throw new Error('not deleted');
  await wrapped.restoreActivity({ snapshot: gone.restore, requestKey: 'k' });
  await apply.wrapSave(saved)({ itemId: 101, field: 'LIGHTING', baseValue: 'a', value: 'b' });
  expect(apply.getSnapshot()).toMatchObject({ rows: [], added: 1 });
});
