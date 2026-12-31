import type { ApplyToTargetInput, ReadApplyTargetInput } from '@/lib/v3/apply/types';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import type { WorkspaceActions } from '@/v3/workspace/types';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import type { ApplyClient } from '../client';
import { createApplyController, type ApplyController } from '../controller';

/* Issue 308 review: unticked boxes are not written, late reads are dropped, listing and names. */

const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
const T11 = { channelId: 11, name: 'S // 11AM', time: '11AM' };
const T4 = { channelId: 4, name: 'S // 4PM', time: '4PM' };

const answer = (input: ReadApplyTargetInput) => ({
  success: true as const,
  fits: input.changes.map((change) => ({ id: change.id, fit: 'ready' as const, targetItemId: change.itemId, seen: 'seen' })),
});

function setup(over: Partial<ApplyClient> = {}) {
  const writes: ApplyToTargetInput[] = [];
  const list = jest.fn<ReturnType<ApplyClient['list']>, [number]>(async () => ({ success: true, targets: [T11, T4] }));
  const client: ApplyClient = {
    list,
    read: async (input: ReadApplyTargetInput) => answer(input),
    apply: async (input: ApplyToTargetInput) => {
      writes.push(input);
      return { success: true as const, outcomes: input.selected.map(({ id }) => ({ id, status: 'saved' as const })) };
    },
    phase: async () => null,
    ...over,
  };
  const apply = createApplyController({ channelId: 9, client });
  apply.setSource(fixturePlan({ canEdit: true }));
  return { apply, list, writes };
}

const saved: FieldSaveTransport = async ({ itemId, field, value }) => ({ status: 'saved', itemId, field, value, history: HISTORY });
const save = (apply: ApplyController, itemId: number, from: string, to: string, field = 'LIGHTING') =>
  apply.wrapSave(saved)({ itemId, field, baseValue: from, value: to });
const settle = async () => {
  for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};
async function opened(apply: ApplyController) {
  await settle();
  apply.open();
  await settle();
}

it('writes only the ticked changes to only the ticked services', async () => {
  const { apply, writes } = setup();
  await save(apply, 6, 'a', 'b');
  await save(apply, 7, 'a', 'b');
  await opened(apply);
  apply.tickRow('7:LIGHTING', false);
  apply.tickTarget(4, false);
  await apply.apply();
  expect(writes.map((input) => [input.targetChannelId, input.selected.map((one) => one.id)])).toEqual([[11, ['6:LIGHTING']]]);
});

it.each<[string, (input: ReadApplyTargetInput) => Awaited<ReturnType<ApplyClient['read']>>]>([
  ['an answer', (input) => ({ success: true, fits: input.changes.map(({ id }) => ({ id, fit: 'missing' })) })],
  ['a failure', () => ({ success: false, error: 'no' })],
])('drops %s that arrives for an earlier opening', async (_name, late) => {
  const held: Array<() => void> = [];
  let first = true;
  const { apply } = setup({
    read: (input) => {
      const mine = first;
      return new Promise((resolve) => held.push(() => resolve(mine ? late(input) : answer(input))));
    },
  });
  await save(apply, 6, 'a', 'b');
  await opened(apply);
  apply.close();
  first = false;
  apply.open();
  await settle();
  const [old, older, ...current] = held;
  current.forEach((release) => release());
  await settle();
  old();
  older();
  await settle();
  expect(apply.getSnapshot().sheet).toMatchObject({ phase: 'ready' });
  expect(apply.getSnapshot().sheet!.fits.get('6:LIGHTING')!.get(11)).toMatchObject({ fit: 'ready' });
});

it('asks once while the listing is on its way', async () => {
  const { apply, list } = setup();
  list.mockImplementation(() => new Promise(() => undefined));
  await save(apply, 6, 'a', 'b');
  await save(apply, 7, 'a', 'b');
  await settle();
  expect(list).toHaveBeenCalledTimes(1);
});

it('does not ask again once told there is no other service', async () => {
  const { apply, list } = setup();
  list.mockResolvedValue({ success: true, targets: [] });
  await save(apply, 6, 'a', 'b');
  await settle();
  await save(apply, 7, 'a', 'b');
  await settle();
  expect(list).toHaveBeenCalledTimes(1);
});

it('counts added activities afresh after a full apply, and keeps the count while anything is left', async () => {
  let refuse = true;
  const { apply } = setup({
    apply: async ({ selected }) => ({
      success: true,
      outcomes: selected.map(({ id }) => (refuse ? { id, status: 'left', reason: 'Held.' } : { id, status: 'saved' })),
    }),
  });
  await apply
    .wrapActions({ addActivity: async () => ({ status: 'saved', itemId: 100, history: HISTORY }) } as unknown as WorkspaceActions)
    .addActivity({ afterItemId: null, title: 'New' });
  await save(apply, 6, 'a', 'b');
  await opened(apply);
  await apply.apply();
  await settle();
  expect(apply.getSnapshot().added).toBe(1);
  refuse = false;
  await apply.apply();
  expect(apply.getSnapshot()).toMatchObject({ rows: [], added: 0 });
});

it('names a later change by the activity’s new name, and a song by its title', async () => {
  const { apply } = setup();
  await save(apply, 11, 'Sermon', 'Offering talk', 'ACTIVITYTITLE');
  await save(apply, 11, 'a', 'b');
  expect(apply.getSnapshot().rows[1].title).toBe('Offering talk');
  await apply.wrapServices({ searchSongs: async () => [{ id: 12, title: 'Steadfast' }] } as never).searchSongs!('stead');
  expect([apply.show('song', '12'), apply.showRead('song', 'Song #12'), apply.showRead('song', 'Song #13')]).toEqual(['Steadfast', 'Steadfast', 'Song #13']);
});
