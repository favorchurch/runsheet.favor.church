import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { SONG_FIELD_KEY, DURATION_FIELD_KEY } from '@/lib/v3/plan/types';
import { copyFromServer } from '@/v3/actions/fixtures/copyFromServer';
import { createCopyState, undoAtOnce, walkInDraft, type CopyTable } from '@/v3/draft/copyUndo';
import { applyDraft, createDraft, draftPlan, type DraftOp } from '@/v3/draft/model';
import { ACT } from '@/v3/workspace/fixtures/data';

/* Issues 596 and 597: what a step does when the Table's draft takes no change, and when a row was saved meanwhile. */

const BUSY = 'The Table cannot take changes right now. Try again.';
const same = (id: number) => id;

/** A copy that replaced a song and a length. The draft takes `takes` changes, then none until `free`. */
async function replaced(way: 'undo' | 'redo', takes: number) {
  const server = copyFromServer();
  const cell = (key: string, now: string, before: string) => ({ itemId: ACT.slowSongs, key, now, before, is: now, was: before });
  const row = server.plan().activities.find((one) => one.id === ACT.slowSongs)!;
  const held = [cell(SONG_FIELD_KEY, '4', '12'), cell(DURATION_FIELD_KEY, row.fields[DURATION_FIELD_KEY], '99')];
  const state = createCopyState({ addedItemIds: [], updatedRows: [], planned: [] }, server.client);
  if (way === 'undo') state.fields = held;
  else state.reverted = held.map((one) => ({ ...one, now: one.before, before: one.now, is: one.was, was: one.is }));
  let left = takes;
  let rows = server.plan().activities;
  const taken: DraftOp[] = [];
  const table: CopyTable = {
    open: () => true,
    rows: () => rows,
    deleted: () => false,
    resolve: same,
    busy: () => left <= 0,
    apply: (op) => {
      left -= 1;
      if (op.kind !== 'set') return null;
      taken.push(op);
      rows = rows.map((one) => (one.id === op.id ? { ...one, fields: { ...one.fields, [op.field]: op.value } } : one));
      return op.id;
    },
  };
  const walk = () => walkInDraft(state, way, table, server.plan(), server.client, jest.fn());
  return { state, taken, walk, free: () => void (left = Infinity) };
}

describe.each(['undo', 'redo'] as const)('%s of replaced values the draft does not take', (way) => {
  it.each([0, 1])('keeps what is left and finishes it when asked again, after %i taken', async (takes) => {
    const { state, taken, walk, free } = await replaced(way, takes);
    const waiting = () => (way === 'undo' ? state.fields : state.reverted);
    expect(await walk()).toEqual({ result: 'later', left: [], error: BUSY });
    expect(waiting()).toHaveLength(2 - takes);

    free();
    expect(await walk()).toEqual({ result: true, left: [] });
    expect(waiting()).toEqual([]);
    expect(way === 'undo' ? state.reverted : state.fields).toHaveLength(2);
    // Each value once.
    expect(taken.map((op) => 'field' in op && op.field)).toEqual([SONG_FIELD_KEY, DURATION_FIELD_KEY]);
  });
});

describe('a copy that changed a row between an activity and a section, over the real draft', () => {
  /** `heading`: what the runsheet holds now is the heading. The other side is an activity of 12 minutes. */
  function turned(way: 'undo' | 'redo', heading: boolean) {
    const server = copyFromServer();
    const id = ACT.slowSongs;
    server.elsewhere(id, heading ? { [DURATION_FIELD_KEY]: '0', [SECTION_FIELD_KEY]: 'none' } : { [DURATION_FIELD_KEY]: '12', [SECTION_FIELD_KEY]: '' });
    const plan = server.plan();
    const sides = (section: string, other: string) => (heading ? [section, other] : [other, section]);
    const cell = (key: string, [held, wanted]: string[]) =>
      way === 'undo' ? { itemId: id, key, now: held, is: held, before: wanted, was: wanted } : { itemId: id, key, before: held, was: held, now: wanted, is: wanted };
    const cells = [cell(DURATION_FIELD_KEY, sides('0', '12')), cell(SECTION_FIELD_KEY, sides('none', ''))];
    const state = createCopyState({ addedItemIds: [], updatedRows: [], planned: [] }, server.client);
    if (way === 'undo') state.fields = cells;
    else state.reverted = cells;
    let draft = createDraft(plan);
    const table: CopyTable = {
      open: () => true,
      rows: () => draftPlan(plan, draft).activities,
      deleted: () => false,
      resolve: same,
      busy: () => false,
      apply: (op, step) => {
        const next = applyDraft(plan, draft, op, { step });
        if (next === draft) return null;
        draft = next;
        return id;
      },
    };
    const row = () => table.rows().find((one) => one.id === id)!;
    return { state, server, row, walk: () => walkInDraft(state, way, table, plan, server.client, jest.fn()) };
  }

  it.each([
    ['undo', true],
    ['undo', false],
    ['redo', true],
    ['redo', false],
  ] as const)('%s in one press, from a section: %s', async (way, heading) => {
    const { walk, row } = turned(way, heading);
    expect(await walk()).toEqual({ result: true, left: [] });
    expect(Boolean(row().section)).toBe(!heading);
    expect(row().durationMinutes).toBe(heading ? 12 : 0);
  });

  it('stored at once, is put back whole too', async () => {
    const { state, server } = turned('undo', true);
    expect(await undoAtOnce(state, server.client, same)).toEqual({ result: true, left: [] });
    const row = server.plan().activities.find((one) => one.id === ACT.slowSongs)!;
    expect([row.section, row.durationMinutes]).toEqual([undefined, 12]);
  });
});

it('leaves an added row someone saved between the read and its delete, and takes the others', async () => {
  const server = copyFromServer();
  const [first, second] = server.plan().activities;
  const arriving = [first, second].map((row) => Object.entries(row.fields).map(([key, raw]) => ({ key, raw })));
  const state = createCopyState({ addedItemIds: [first.id, second.id], updatedRows: [], planned: [] }, server.client);
  state.arriving = arriving as typeof state.arriving;
  const read = server.client.read;
  let reads = 0;
  server.client.read = async () => {
    const plan = await read();
    if (++reads === 1) server.elsewhere(second.id, { [DURATION_FIELD_KEY]: '77' });
    return plan;
  };

  expect(await undoAtOnce(state, server.client, same)).toEqual({ result: true, left: [second.titleText] });

  expect(server.writes).toEqual([`remove ${first.titleText}`]);
  expect(server.held(second.id, DURATION_FIELD_KEY)).toBe('77');
  expect(state.added).toEqual([second.id]);
});
