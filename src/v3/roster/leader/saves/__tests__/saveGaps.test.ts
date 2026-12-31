/**
 * @jest-environment jsdom
 */
import { PRODUCTION } from '../../fixtureData';
import { applyOps, type GridOp } from '../gridOps';
import { createSaveQueue, type SaveQueue } from '../saveQueue';
import { add, at, DAY, fakeServices, flush, grid, MIGS, removeJun } from '../__fixtures__/fake';
import type { Change } from '../../edit/editTypes';

const team = PRODUCTION;
let ids = 0;
let queue: SaveQueue;

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  ids = 0;
  queue = createSaveQueue({ makeId: () => `id-${++ids}` });
});
afterEach(() => {
  queue.reset();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

type Fake = ReturnType<typeof fakeServices>;
const confirm = (fake: Fake, change: Change) => queue.add({ team, change, services: fake.services });
const failures = () => queue.getSnapshot().failures;

const jun = () => {
  const removal = removeJun();
  if (removal.action !== 'remove') throw new Error('not a remove');
  return removal;
};
const junPerson = () => ({ personId: jun().subject.personId as number, name: jun().subject.name });
const move = (from: string, to: string): Change => ({ action: 'move', subject: jun().subject, from: at(from).place, to: at(to).place });
const accept = (): Change => ({ action: 'mark-accepted', subject: jun().subject, at: jun().at });

describe('a person put back in the cell an unanswered move takes them out of', () => {
  /** What leaves for `later` while `earlier` is still unanswered. */
  const leaving = async (earlier: Change, later: Change) => {
    const fake = fakeServices({ away: true });
    confirm(fake, earlier);
    await flush();
    confirm(fake, later);
    queue.leave();
    return fake.services.sendAway!.mock.calls.flatMap(([changes]) => changes);
  };
  const waited = () => ({ groupId: team.groupId, attendanceId: jun().subject.attendanceId, date: DAY });

  it('waits for the moved entry to be gone when they are added back', async () => {
    const [sent] = await leaving(move('Camera 1', 'Camera 2'), add(junPerson(), 'Camera 1'));
    expect(sent).toMatchObject({ action: 'assign', follows: true });
    expect(sent.awaits).toEqual(waited());
  });

  it('waits for it too when another of their entries is moved back in', async () => {
    const back: Change = { action: 'move', subject: { ...jun().subject, attendanceId: 6001 }, from: at('Screens').place, to: at('Camera 1').place };
    const [sent] = await leaving(move('Camera 1', 'Camera 2'), back);
    expect(sent).toMatchObject({ action: 'move', follows: true });
    expect(sent.awaits).toEqual(waited());
  });

  it.each([
    ['a move out of another cell', () => move('Screens', 'Camera 2'), () => add(junPerson(), 'Camera 1')],
    ['another person’s move', () => move('Camera 1', 'Camera 2'), () => add(MIGS, 'Camera 1')],
    ['a move into the cell', () => move('Camera 2', 'Camera 1'), () => add(junPerson(), 'Camera 1')],
  ])('waits for nothing after %s', async (_what, earlier, later) => {
    const [sent] = await leaving(earlier(), later());
    expect(sent.follows).toBe(true);
    expect(sent).not.toHaveProperty('awaits');
  });
});

/** Rock's read of the date with these changes made to it. */
const holds = (fake: Fake, ...ops: GridOp[]) => fake.services.grid.mockResolvedValue({ ok: true, data: applyOps(grid(), ops) } as never);
const unreadable = (fake: Fake) => fake.services.grid.mockResolvedValue({ ok: false, kind: 'read-failed', error: 'x' } as never);
const entry = (position: string, attendanceId: number, who: { personId: number; name: string }): GridOp => ({
  op: 'put',
  at: at(position).place,
  occupant: { attendanceId, ...who, status: 'needs-response', declineReasonId: null },
});
const migsThere = () => entry('Camera 2', 7777, MIGS);
const moved = (): GridOp[] => [{ op: 'drop', attendanceId: jun().subject.attendanceId }, entry('Camera 2', 7777, junPerson())];
const removed = (): GridOp => ({ op: 'drop', attendanceId: jun().subject.attendanceId });
const accepted = (): GridOp => ({ op: 'mark', attendanceId: jun().subject.attendanceId, patch: { status: 'confirmed' } });

const duplicate = { ok: false, kind: 'duplicate', error: 'Already there.', attendanceId: 7777, status: 'needs-response' } as const;
const stale = { ok: false, kind: 'stale', error: 'Already changed.', status: null } as const;
const notFound = { ok: false, kind: 'not-found', error: 'Not found.' } as const;
const readFailed = { ok: false, kind: 'read-failed', error: 'No read.' } as const;
const writeFailed = { ok: false, kind: 'write-failed', error: 'No write.' } as const;
const unconfirmed = { ok: false, kind: 'unconfirmed', error: 'Unsure.' } as const;

const retry = async () => {
  expect(failures()).toEqual([expect.objectContaining({ action: 'retry' })]);
  queue.answerFailure(failures()[0].key);
  await flush();
};
/** Sends `change` and gets no answer, Rock not yet showing it. */
const lost = async (change: Change) => {
  const fake = fakeServices();
  confirm(fake, change);
  await flush();
  await fake.lose();
  return fake;
};
const savedNotConfirmed = { title: 'Saved, not confirmed', reason: 'Rock shows this change, but may not have asked them to confirm.', action: 'resend', attendanceId: 7777 };

describe('Try again after an answer that was lost or unconfirmed', () => {
  it('does not say an add was not made when Rock answers that they are there', async () => {
    const fake = await lost(add(MIGS, 'Camera 2'));
    await retry();
    holds(fake, migsThere());
    await fake.answer(duplicate);
    expect(failures()).toEqual([expect.objectContaining(savedNotConfirmed)]);
    expect(fake.sent.map((s) => s.id)).toEqual(['id-1', 'id-1']);
    expect(fake.services.grid).toHaveBeenCalledTimes(2);
  });

  it('nor after an unconfirmed write', async () => {
    const fake = fakeServices();
    confirm(fake, add(MIGS, 'Camera 2'));
    await flush();
    await fake.answer(unconfirmed);
    await retry();
    holds(fake, migsThere());
    await fake.answer(duplicate);
    expect(failures()).toEqual([expect.objectContaining(savedNotConfirmed)]);
  });

  it('nor when Rock could not be read the first time', async () => {
    const fake = fakeServices();
    unreadable(fake);
    confirm(fake, add(MIGS, 'Camera 2'));
    await flush();
    await fake.lose();
    await retry();
    holds(fake, migsThere());
    await fake.answer(duplicate);
    expect(failures()).toEqual([expect.objectContaining(savedNotConfirmed)]);
  });

  it('nor when the lost answer was to a leaving page', async () => {
    const fake = fakeServices({ away: true });
    fake.services.sendAway!.mockRejectedValueOnce(new Error('network'));
    // Held, so that the page leaving is what sends it.
    queue.add({ team, change: add(MIGS, 'Camera 2'), services: fake.services, hold: true });
    queue.leave();
    await flush();
    await retry();
    holds(fake, migsThere());
    await fake.answer(duplicate);
    expect(failures()).toEqual([expect.objectContaining(savedNotConfirmed)]);
  });

  it.each([
    ['the retry could not read Rock', readFailed],
    ['Rock refused the retry’s write', writeFailed],
  ])('still knows the first answer was lost after %s', async (_what, between) => {
    const fake = await lost(add(MIGS, 'Camera 2'));
    await retry();
    await fake.answer(between);
    await retry();
    holds(fake, migsThere());
    await fake.answer(duplicate);
    expect(failures()).toEqual([expect.objectContaining(savedNotConfirmed)]);
  });

  it('still knows it after a retry made offline', async () => {
    const fake = await lost(add(MIGS, 'Camera 2'));
    const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await retry();
    online.mockRestore();
    await retry();
    holds(fake, migsThere());
    await fake.answer(duplicate);
    expect(failures()).toEqual([expect.objectContaining(savedNotConfirmed)]);
  });

  it.each([
    ['stale', stale],
    ['not-found', notFound],
  ])('does not say a move Rock shows was not made (%s)', async (_kind, answer) => {
    const fake = await lost(move('Camera 1', 'Camera 2'));
    await retry();
    holds(fake, ...moved());
    await fake.answer(answer);
    expect(failures()).toEqual([expect.objectContaining(savedNotConfirmed)]);
  });

  it.each([
    ['remove', jun, removed, stale],
    ['remove', jun, removed, notFound],
    ['accept', accept, accepted, stale],
  ])('ends a %s Rock shows without a failure', async (_what, change, shown, answer) => {
    const fake = await lost(change());
    await retry();
    holds(fake, shown());
    await fake.answer(answer);
    expect(failures()).toEqual([]);
    expect(queue.getSnapshot().items).toEqual([]);
  });

  it('counts a move whose removal could not be checked as unconfirmed', async () => {
    const fake = fakeServices();
    unreadable(fake);
    confirm(fake, move('Camera 1', 'Camera 2'));
    await flush();
    await fake.answer({ ok: false, kind: 'partial', error: 'Unsure.', move: { added: true, originalRemoved: null, addedAttendanceId: 7777 } });
    await retry();
    holds(fake, ...moved());
    await fake.answer(stale);
    expect(failures()).toEqual([expect.objectContaining(savedNotConfirmed)]);
  });

  it('counts a move whose add could not be checked as unconfirmed', async () => {
    const fake = fakeServices();
    unreadable(fake);
    confirm(fake, move('Camera 1', 'Camera 2'));
    await flush();
    await fake.answer({ ok: false, kind: 'refused', call: 'GET /x', status: 403, error: 'Refused.', move: { added: null, originalRemoved: false, addedAttendanceId: null } });
    await retry();
    holds(fake, ...moved());
    await fake.answer(stale);
    expect(failures()).toEqual([expect.objectContaining(savedNotConfirmed)]);
  });

  it('keeps today’s words when Rock does not show the change', async () => {
    const fake = await lost(add(MIGS, 'Camera 2'));
    await retry();
    await fake.answer(duplicate);
    expect(failures()).toEqual([expect.objectContaining({ title: 'Not added', reason: 'Already there.', action: null })]);
  });

  it.each([
    ['add', () => add(MIGS, 'Camera 2'), duplicate, { title: 'May not have been saved', action: 'retry' }],
    ['move', () => move('Camera 1', 'Camera 2'), notFound, { title: 'Not moved', reason: 'Not found.', action: null }],
  ])('keeps today’s words for a retried %s when Rock cannot be read', async (_what, change, answer, told) => {
    const fake = await lost(change());
    await retry();
    unreadable(fake);
    await fake.answer(answer);
    expect(failures()).toEqual([expect.objectContaining(told)]);
  });
});

describe('words kept where no answer was lost', () => {
  const notAdded = { title: 'Not added', reason: 'Already there.', action: null };

  it('says a first-time duplicate was not added', async () => {
    const fake = fakeServices();
    holds(fake, migsThere());
    confirm(fake, add(MIGS, 'Camera 2'));
    await flush();
    await fake.answer(duplicate);
    expect(failures()).toEqual([expect.objectContaining(notAdded)]);
  });

  it('says the same on the retry of a duplicate Rock could not be read about', async () => {
    const fake = fakeServices();
    unreadable(fake);
    confirm(fake, add(MIGS, 'Camera 2'));
    await flush();
    await fake.answer(duplicate);
    await retry();
    holds(fake, migsThere());
    await fake.answer(duplicate);
    expect(failures()).toEqual([expect.objectContaining(notAdded)]);
  });

  it('says it on a retry after being offline', async () => {
    const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fake = fakeServices();
    confirm(fake, add(MIGS, 'Camera 2'));
    await flush();
    online.mockRestore();
    await retry();
    holds(fake, migsThere());
    await fake.answer(duplicate);
    expect(failures()).toEqual([expect.objectContaining(notAdded)]);
  });

  it.each([
    ['read-failed', readFailed],
    ['write-failed', writeFailed],
  ])('says it on a retry after a plain %s refusal', async (_kind, refusal) => {
    const fake = fakeServices();
    confirm(fake, add(MIGS, 'Camera 2'));
    await flush();
    await fake.answer(refusal);
    await retry();
    holds(fake, migsThere());
    await fake.answer(duplicate);
    expect(failures()).toEqual([expect.objectContaining(notAdded)]);
  });

  it('forgets the lost answer once the same change is tapped afresh', async () => {
    const fake = await lost(add(MIGS, 'Camera 2'));
    confirm(fake, add(MIGS, 'Camera 2'));
    await flush();
    holds(fake, migsThere());
    await fake.answer(duplicate);
    expect(failures()).toEqual([expect.objectContaining(notAdded)]);
    expect(fake.sent.map((s) => s.id)).toEqual(['id-1', 'id-2']);
  });
});
