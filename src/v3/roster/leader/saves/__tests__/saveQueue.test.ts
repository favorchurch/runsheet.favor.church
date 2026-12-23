/**
 * @jest-environment jsdom
 */
import { PRODUCTION } from '../../fixtureData';
import { applyOps, savingOf } from '../gridOps';
import { createSaveQueue, HOLD_MS, type SaveQueue } from '../saveQueue';
import { add, ANA, at, BEA, DAY, fakeServices, flush, grid, MIGS, removeJun, saved } from '../__fixtures__/fake';
import type { Change } from '../../edit/editTypes';

const team = PRODUCTION;
let ids = 0;
let queue: SaveQueue;

beforeEach(() => {
  jest.useFakeTimers();
  ids = 0;
  queue = createSaveQueue({ makeId: () => `id-${++ids}` });
});
afterEach(() => {
  queue.reset();
  jest.useRealTimers();
});

type Fake = ReturnType<typeof fakeServices>;
const tap = (fake: Fake, change: Change) => queue.add({ team, change, services: fake.services, hold: true });
const confirm = (fake: Fake, change: Change) => queue.add({ team, change, services: fake.services });
const pass = async (ms = HOLD_MS) => {
  jest.advanceTimersByTime(ms);
  await flush();
};
/** The names a position shows on the grid as the views draw it. */
const names = (position: string) => {
  const shown = applyOps(grid(), queue.opsFor(team.groupId, 0));
  const { place } = at(position);
  return shown.occurrences
    .find((o) => o.scheduleId === place.scheduleId && o.date === DAY)!
    .cells.find((c) => c.locationId === place.locationId)!
    .occupants.map((o) => o.name);
};

describe('the hold', () => {
  it('shows the name at once and sends nothing for five seconds', async () => {
    const fake = fakeServices();
    tap(fake, add(MIGS, 'Camera 2'));
    expect(names('Camera 2')).toEqual(['Migs Fernandez']);
    await pass(HOLD_MS - 1);
    expect(fake.sent).toEqual([]);
    await pass(1);
    expect(fake.sent).toEqual([{ way: 'action', action: 'assign', id: 'id-1', personId: MIGS.personId }]);
  });

  it('takes an undone add back without any write, and leaves the other holds running', async () => {
    const fake = fakeServices();
    tap(fake, add(MIGS, 'Camera 2'));
    tap(fake, add(ANA, 'Screens'));
    const [first] = queue.getSnapshot().items;
    expect(queue.undo(first.key)).toBe(true);
    expect(names('Camera 2')).toEqual([]);
    expect(queue.getSnapshot().announcement?.text).toBe('Migs Fernandez taken out. Nothing was sent.');
    await pass();
    expect(fake.sent.map((s) => s.personId)).toEqual([ANA.personId]);
    await pass(60_000);
    expect(fake.sent).toHaveLength(1);
  });

  it('gives each tap its own five seconds', async () => {
    const fake = fakeServices();
    tap(fake, add(MIGS, 'Camera 2'));
    await pass(3000);
    tap(fake, add(ANA, 'Screens'));
    await pass(2000);
    expect(fake.sent.map((s) => s.personId)).toEqual([MIGS.personId]);
    await fake.answer();
    await pass(2999);
    expect(fake.sent).toHaveLength(1);
    await pass(1);
    expect(fake.sent).toHaveLength(2);
  });

  it('has no Undo once sent', async () => {
    const fake = fakeServices();
    tap(fake, add(MIGS, 'Camera 2'));
    await pass();
    expect(queue.undo(queue.getSnapshot().items[0].key)).toBe(false);
    expect(queue.opsFor(team.groupId, 0)).toEqual([expect.objectContaining({ occupant: expect.objectContaining({ saving: expect.objectContaining({ undo: false }) }) })]);
  });
});

describe('the order of saves', () => {
  it('sends three adds one at a time, in the order made, each under its own id', async () => {
    const fake = fakeServices();
    for (const change of [add(MIGS, 'Camera 2'), add(ANA, 'Screens'), add(BEA, 'Camera 1')]) tap(fake, change);
    await pass();
    expect(fake.sent).toHaveLength(1);
    await fake.answer();
    expect(fake.sent).toHaveLength(2);
    await fake.answer();
    await fake.answer();
    expect(fake.sent.map((s) => [s.id, s.personId])).toEqual([
      ['id-1', MIGS.personId],
      ['id-2', ANA.personId],
      ['id-3', BEA.personId],
    ]);
    expect(queue.getSnapshot().items).toEqual([]);
  });

  it('asks once for a double tap', async () => {
    const fake = fakeServices();
    expect(tap(fake, add(MIGS, 'Camera 2'))).toBe(true);
    expect(tap(fake, add(MIGS, 'Camera 2'))).toBe(false);
    await pass();
    await fake.answer();
    expect(fake.sent).toHaveLength(1);
  });

  it('keeps a remove behind a held add in the same cell, so Undo is never cut short', async () => {
    const fake = fakeServices();
    tap(fake, add(MIGS, 'Camera 1'));
    confirm(fake, removeJun());
    await pass(HOLD_MS - 1);
    expect(fake.sent).toEqual([]);
    await pass(1);
    expect(fake.sent.map((s) => s.action)).toEqual(['assign']);
    await fake.answer();
    expect(fake.sent.map((s) => s.action)).toEqual(['assign', 'remove']);
  });

  it('sends a confirmed remove at once when the held add is another person in another cell', async () => {
    const fake = fakeServices();
    tap(fake, add(MIGS, 'Camera 2'));
    confirm(fake, removeJun());
    await flush();
    expect(fake.sent.map((s) => s.action)).toEqual(['remove']);
  });

  it('keeps a change for the same person behind their held add', async () => {
    const fake = fakeServices();
    tap(fake, add(MIGS, 'Camera 2'));
    confirm(fake, add(MIGS, 'Screens'));
    await flush();
    expect(fake.sent).toEqual([]);
  });

  it('lets the held one through at once when the add it waited behind is undone', async () => {
    const fake = fakeServices();
    tap(fake, add(MIGS, 'Camera 1'));
    confirm(fake, removeJun());
    queue.undo(queue.getSnapshot().items[0].key);
    await flush();
    expect(fake.sent.map((s) => s.action)).toEqual(['remove']);
  });
});

describe('leaving', () => {
  const hide = () => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  afterEach(() => Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }));

  it.each([
    ['the tab is hidden', hide],
    ['the page is closed or reloaded', () => window.dispatchEvent(new Event('pagehide'))],
  ])('when %s during a hold, sends every unsent change once, in order, in one request', async (_way, leave) => {
    const fake = fakeServices({ away: true });
    tap(fake, add(MIGS, 'Camera 2'));
    tap(fake, add(ANA, 'Screens'));
    leave();
    // Sent before anything is awaited: the page may not be here afterwards.
    expect(fake.services.sendAway).toHaveBeenCalledTimes(1);
    expect(fake.sent.map((s) => [s.way, s.id])).toEqual([
      ['away', 'id-1'],
      ['away', 'id-2'],
    ]);
    leave();
    await pass(60_000);
    expect(fake.sent).toHaveLength(2);
    expect(fake.services.assign).not.toHaveBeenCalled();
    expect(queue.getSnapshot().items).toEqual([]);
  });

  it('never sends by the second way what is already on its way by the first', async () => {
    const fake = fakeServices({ away: true });
    tap(fake, add(MIGS, 'Camera 2'));
    await pass();
    tap(fake, add(ANA, 'Screens'));
    window.dispatchEvent(new Event('pagehide'));
    expect(fake.sent.map((s) => [s.way, s.personId])).toEqual([
      ['action', MIGS.personId],
      ['away', ANA.personId],
    ]);
    await fake.answer();
    await pass(60_000);
    expect(fake.sent).toHaveLength(2);
  });

  it.each([
    ['the team is changed', () => queue.endHolds()],
    ['Roster is left', () => queue.attachScreen()()],
  ])('when %s, ends every hold and sends each change once, one at a time', async (_way, leave) => {
    const fake = fakeServices({ away: true });
    tap(fake, add(MIGS, 'Camera 2'));
    tap(fake, add(ANA, 'Screens'));
    leave();
    await flush();
    expect(fake.sent).toHaveLength(1);
    await fake.answer();
    await fake.answer();
    await pass(60_000);
    expect(fake.sent.map((s) => [s.way, s.id])).toEqual([
      ['action', 'id-1'],
      ['action', 'id-2'],
    ]);
  });

  it('sends at once what follows a save in flight, marked, and what follows that too', async () => {
    const fake = fakeServices({ away: true });
    const jun = removeJun();
    confirm(fake, jun);
    await flush();
    tap(fake, add(MIGS, 'Camera 1')); // the cell Jun is leaving
    tap(fake, add(MIGS, 'Screens')); // follows Migs, who follows Jun
    tap(fake, add(ANA, 'Camera 2')); // nothing to do with either
    window.dispatchEvent(new Event('pagehide'));
    expect(fake.sent.slice(1).map((s) => [s.id, s.follows ?? false])).toEqual([
      ['id-2', true],
      ['id-3', true],
      ['id-4', false],
    ]);
  });

  /** Another person in a cell of their own, unless a place is given. */
  const single = (i: number, locationId = 9000 + i): Change => {
    const { place } = at('Camera 2');
    return { action: 'assign', person: { personId: 7000 + i, name: `Person ${i}` }, to: { ...place, locationId }, others: 0 };
  };
  const requests = (fake: Fake) => fake.services.sendAway!.mock.calls.map(([changes]) => changes);
  const idsIn = (fake: Fake) => requests(fake).map((changes) => changes.map((c) => (c.request as { clientRequestId: string }).clientRequestId));

  it('splits 25 waiting changes into requests of at most 8, all started as the page leaves, and writes each once', async () => {
    const fake = fakeServices({ away: true });
    for (let i = 0; i < 25; i++) tap(fake, single(i));
    window.dispatchEvent(new Event('pagehide'));
    // Before anything is awaited: the page may not be here afterwards.
    expect(requests(fake).map((r) => r.length)).toEqual([8, 8, 8, 1]);
    const bytes = requests(fake).reduce((sum, changes) => sum + JSON.stringify({ changes }).length, 0);
    // The browser holds 64 KB of keepalive bodies at once: this leaves room for some 300 changes.
    expect(bytes / 25).toBeLessThan((64 * 1024) / 300);
    // The answers are applied one after another, which takes more than one round.
    for (let i = 0; i < 25; i++) await flush();
    await pass(60_000);
    expect(new Set(fake.sent.map((s) => s.id)).size).toBe(25);
    expect(fake.sent).toHaveLength(25);
    expect(queue.getSnapshot().items).toEqual([]);
    expect(queue.getSnapshot().failures).toEqual([]);
    expect(queue.seq(team.groupId)).toBe(25);
  });

  it('keeps changes that share a person or a cell in one request, in order, however long the chain', async () => {
    const fake = fakeServices({ away: true });
    for (let i = 0; i < 5; i++) tap(fake, single(i));
    // Ten changes into one cell, then that cell's last person somewhere else.
    for (let i = 5; i < 15; i++) tap(fake, single(i, 8000));
    tap(fake, { ...(single(14, 8001) as Extract<Change, { action: 'assign' }>) });
    window.dispatchEvent(new Event('pagehide'));
    const chain = Array.from({ length: 11 }, (_, i) => `id-${i + 6}`);
    expect(idsIn(fake)).toEqual([['id-1', 'id-2', 'id-3', 'id-4', 'id-5'], chain]);
  });

  it('cuts a chain longer than the route takes, marking what follows the cut, and drops nothing', async () => {
    const fake = fakeServices({ away: true });
    for (let i = 0; i < 60; i++) tap(fake, single(i, 8000));
    window.dispatchEvent(new Event('pagehide'));
    expect(requests(fake).map((r) => r.length)).toEqual([50, 10]);
    expect(requests(fake)[0].some((c) => c.follows)).toBe(false);
    expect(requests(fake)[1].every((c) => c.follows)).toBe(true);
  });

  it('settles each change once, one request at a time, when the answers come out of order', async () => {
    const fake = fakeServices({ away: true });
    const answers: ((results: unknown[]) => void)[] = [];
    fake.services.sendAway!.mockImplementation(() => new Promise((resolve) => answers.push(resolve as never)));
    for (let i = 0; i < 9; i++) tap(fake, single(i));
    window.dispatchEvent(new Event('pagehide'));
    expect(answers).toHaveLength(2);
    answers[1]([saved()]);
    await flush();
    expect(queue.getSnapshot().items).toHaveLength(8);
    // The page is still here: a new change waits for every request to be answered.
    confirm(fake, add(BEA, 'Camera 1'));
    await flush();
    expect(fake.services.assign).not.toHaveBeenCalled();
    answers[0](Array.from({ length: 8 }, () => saved()));
    await flush();
    await flush();
    expect(fake.services.assign).toHaveBeenCalledTimes(1);
    expect(queue.seq(team.groupId)).toBe(9);
  });

  it('reads a date again for one request only after the request before it is settled', async () => {
    const fake = fakeServices({ away: true });
    fake.services.sendAway!.mockImplementation(async (changes) => changes.map(() => null) as never);
    const reads: (() => void)[] = [];
    fake.services.grid.mockImplementation(
      () => new Promise((resolve) => reads.push(() => resolve({ ok: true, data: grid() } as never))),
    );
    for (let i = 0; i < 9; i++) tap(fake, single(i));
    window.dispatchEvent(new Event('pagehide'));
    await flush();
    // Both requests are lost, yet only the first change of the first one is being read back.
    expect(reads).toHaveLength(1);
    for (let i = 0; i < 9; i++) {
      reads[i]();
      await flush();
      await flush();
    }
    expect(reads).toHaveLength(9);
    expect(queue.getSnapshot().items).toEqual([]);
  });

  it('names the removal in flight that a change back into the same cell has to wait for', async () => {
    const fake = fakeServices({ away: true });
    const jun = removeJun();
    if (jun.action !== 'remove') throw new Error('not a remove');
    confirm(fake, jun);
    await flush();
    const back = { personId: jun.subject.personId as number, name: jun.subject.name };
    tap(fake, add(back, 'Camera 1'));
    tap(fake, add(back, 'Screens'));
    window.dispatchEvent(new Event('pagehide'));
    expect(requests(fake)[0].map((c) => c.awaits)).toEqual([
      { groupId: team.groupId, attendanceId: jun.subject.attendanceId, date: DAY },
      undefined,
    ]);
  });

  it('says a change may have been saved when the leaving request is lost and Rock cannot be read', async () => {
    const fake = fakeServices({ away: true });
    fake.services.sendAway!.mockImplementation(async () => Promise.reject(new Error('gone')));
    fake.services.grid.mockRejectedValue(new Error('gone'));
    tap(fake, add(MIGS, 'Camera 2'));
    window.dispatchEvent(new Event('pagehide'));
    await flush();
    expect(queue.getSnapshot().failures).toEqual([expect.objectContaining({ title: 'May not have been saved', action: 'retry', id: 'id-1' })]);
  });

  it('stops listening for the page once nothing is unsent', async () => {
    const removed = jest.spyOn(window, 'removeEventListener');
    const fake = fakeServices({ away: true });
    tap(fake, add(MIGS, 'Camera 2'));
    await pass();
    expect(removed).toHaveBeenCalledWith('pagehide', expect.any(Function));
    removed.mockRestore();
  });
});

describe('a change that does not land', () => {
  const failures = () => queue.getSnapshot().failures;
  const fail = async (result: unknown, change: Change = add(MIGS, 'Camera 2')) => {
    const fake = fakeServices();
    confirm(fake, change);
    await flush();
    await fake.answer(result);
    return fake;
  };

  it.each([['not-found'], ['past'], ['write-failed'], ['read-failed'], ['not-running']])(
    'takes the name out on %s and names the person, the position and the reason',
    async (kind) => {
      await fail({ ok: false, kind, error: 'Because.' });
      expect(names('Camera 2')).toEqual([]);
      expect(failures()).toEqual([
        expect.objectContaining({
          title: 'Not added',
          who: 'Migs Fernandez · Camera 2 · Sun 20 Dec · Sunday AM 9AM',
          reason: 'Because.',
          action: kind === 'write-failed' || kind === 'read-failed' ? 'retry' : null,
        }),
      ]);
    },
  );

  it('brings the name back when a remove is refused', async () => {
    jest.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    await fail({ ok: false, kind: 'refused', call: 'DELETE /Attendances/1', status: 403, error: 'Rock refused DELETE /Attendances/1.' }, removeJun());
    expect(names('Camera 1')).toContain('Jun Dela Cruz');
    // Asking again cannot help a refusal, so only Dismiss is offered, and no Rock call is shown.
    expect(failures()[0]).toMatchObject({
      title: 'Not removed',
      action: null,
      reason: 'Rock doesn’t allow this change. Message the app’s admin.',
    });
  });

  it('says who can help, without naming the call, when a refused move could not be checked', async () => {
    jest.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    const move = { added: null, originalRemoved: null, addedAttendanceId: null };
    const jun = removeJun();
    if (jun.action !== 'remove') throw new Error('not a remove');
    const change: Change = { action: 'move', subject: jun.subject, from: jun.at, to: at('Camera 2').place };
    await fail({ ok: false, kind: 'refused', call: 'PUT /x', status: 403, error: 'Rock refused PUT /x.', move }, change);
    await flush();
    expect(failures()[0]).toMatchObject({ title: 'Not moved', action: null, reason: 'Rock doesn’t allow this change. Message the app’s admin.' });
  });

  it('names no Rock call when a move is refused half way and the date reads back', async () => {
    jest.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    const move = { added: true, originalRemoved: false, addedAttendanceId: 1 };
    const jun = removeJun();
    if (jun.action !== 'remove') throw new Error('not a remove');
    const change: Change = { action: 'move', subject: jun.subject, from: jun.at, to: at('Camera 2').place };
    await fail({ ok: false, kind: 'refused', call: 'DELETE /Attendances/1', status: 403, error: 'Rock refused DELETE /Attendances/1.', move }, change);
    await flush();
    expect(failures()[0]).toMatchObject({
      title: 'Not moved',
      action: null,
      reason: 'Rock couldn’t finish this move. Refresh to see where things stand.',
    });
  });

  it('keeps Resend when Rock refuses the confirmation request, without naming the call', async () => {
    await fail({
      ok: false,
      kind: 'confirmation-not-sent',
      reason: 'refused',
      call: 'PUT /x',
      error: 'Rock refused PUT /x.',
      saved: { action: 'assign', attendanceId: 4242, personId: MIGS.personId, status: 'needs-response' },
    });
    expect(failures()[0]).toMatchObject({
      action: 'resend',
      reason: 'Rock doesn’t allow the confirmation request to be sent. Message the app’s admin.',
    });
  });

  it('keeps a person being removed or moved in their cell, marked leaving, until Rock answers', async () => {
    const jun = removeJun();
    if (jun.action !== 'remove') throw new Error('not a remove');
    const move: Change = { action: 'move', subject: jun.subject, from: jun.at, to: at('Camera 2').place };
    for (const change of [jun, move]) {
      queue.reset();
      const fake = fakeServices();
      confirm(fake, change);
      await flush();
      const junIn = (position: string) => {
        const { place } = at(position);
        return applyOps(grid(), queue.opsFor(team.groupId, 0))
          .occurrences.find((o) => o.scheduleId === place.scheduleId && o.date === DAY)!
          .cells.find((c) => c.locationId === place.locationId)!
          .occupants.find((o) => o.name === jun.subject.name);
      };
      expect(savingOf(junIn('Camera 1')!)).toMatchObject({ leaving: true, undo: false });
      if (change.action === 'move') expect(savingOf(junIn('Camera 2')!)?.leaving).toBeUndefined();
      await fake.answer(saved(change.action, 5001));
      expect(junIn('Camera 1')).toBeUndefined();
    }
  });

  it('sends nothing until what it is told to wait for has settled', async () => {
    const fake = fakeServices();
    let go!: () => void;
    queue.add({ team, change: removeJun(), services: fake.services, after: new Promise<void>((resolve) => (go = resolve)) });
    await flush();
    expect(fake.sent).toHaveLength(0);
    go();
    await flush();
    expect(fake.sent).toHaveLength(1);
  });

  it('counts a cell whose only person is leaving as a gap', async () => {
    const whole = grid();
    const occurrence = whole.occurrences.find((o) => o.date === DAY && o.cells.some((c) => c.occupants.length === 1 && !c.gap))!;
    const only = occurrence.cells.find((c) => c.occupants.length === 1 && !c.gap)!;
    const [occupant] = only.occupants;
    const fake = fakeServices();
    confirm(fake, {
      action: 'remove',
      subject: { attendanceId: occupant.attendanceId, personId: occupant.personId, name: occupant.name },
      at: { ...at('Camera 1').place, locationId: only.locationId, scheduleId: occurrence.scheduleId, date: DAY },
    });
    await flush();
    const shown = applyOps(whole, queue.opsFor(team.groupId, 0)).occurrences.find((o) => o.key === occurrence.key)!;
    expect(shown.cells.find((c) => c.locationId === only.locationId)).toMatchObject({ gap: true, occupants: [expect.anything()] });
    expect(shown.gapCount).toBe(occurrence.gapCount + 1);
  });

  it('lists several failures at once, none hiding another, and none going by itself', async () => {
    const fake = fakeServices();
    confirm(fake, add(MIGS, 'Camera 2'));
    confirm(fake, add(ANA, 'Screens'));
    await flush();
    await fake.answer({ ok: false, kind: 'read-failed', error: 'One.' });
    await fake.answer({ ok: false, kind: 'read-failed', error: 'Two.' });
    await pass(10 * 60_000);
    expect(failures().map((f) => f.reason)).toEqual(['One.', 'Two.']);
    queue.dismiss(failures()[0].key);
    expect(failures().map((f) => f.reason)).toEqual(['Two.']);
  });

  it('offers a conflict only the server found as a new request with the override, and says nothing was saved', async () => {
    const fake = await fail({ ok: false, kind: 'conflict', error: 'x', conflicts: [{ team: 'Welcome', role: 'Doors', startTime: '09:00', sameTeam: false }] });
    expect(names('Camera 2')).toEqual([]);
    expect(queue.getSnapshot().saved).toBeNull();
    expect(failures()[0]).toMatchObject({ action: 'anyway', reason: 'Conflict · Welcome · Doors at 9AM.' });
    queue.answerFailure(failures()[0].key);
    await flush();
    expect(fake.sent.map((s) => [s.id, s.override ?? false])).toEqual([
      ['id-1', false],
      ['id-2', true],
    ]);
    expect(failures()).toEqual([]);
  });

  it('keeps a saved person whose confirmation did not go out, and resends under a new id', async () => {
    const fake = await fail({
      ok: false,
      kind: 'confirmation-not-sent',
      reason: 'failed',
      call: 'POST /x',
      error: 'Use Resend.',
      saved: { action: 'assign', attendanceId: 4242, personId: MIGS.personId, status: 'needs-response' },
    });
    expect(names('Camera 2')).toEqual(['Migs Fernandez']);
    expect(failures()[0]).toMatchObject({ title: 'Saved, not confirmed', action: 'resend', attendanceId: 4242 });
    queue.answerFailure(failures()[0].key);
    await flush();
    expect(fake.sent[1]).toEqual({ way: 'action', action: 'resend', id: 'id-2' });
    expect(fake.services.resend).toHaveBeenCalledWith(expect.objectContaining({ attendanceId: 4242 }));
  });

  describe('when Rock may hold it', () => {
    const cases = [
      ['no answer', null],
      ['an unconfirmed write', { ok: false, kind: 'unconfirmed', error: 'x' }],
      ['a partial move', { ok: false, kind: 'partial', error: 'x', move: { added: true, originalRemoved: false, addedAttendanceId: 1 } }],
      ['a change by someone else', { ok: false, kind: 'stale', error: 'x', status: null }],
    ] as const;

    it.each(cases)('reads that one date again after %s', async (_what, result) => {
      const fake = fakeServices();
      confirm(fake, add(MIGS, 'Camera 2'));
      await flush();
      if (result) await fake.answer(result);
      else await fake.lose();
      expect(fake.services.grid).toHaveBeenCalledWith({ groupId: team.groupId, from: DAY, to: DAY });
      // Rock's read holds no Migs in Camera 2, so neither does the cell.
      expect(names('Camera 2')).toEqual([]);
      expect(failures()).toHaveLength(1);
    });

    it('takes the name out when the read fails too, and offers the same id again', async () => {
      const fake = fakeServices();
      fake.services.grid.mockResolvedValue({ ok: false, kind: 'read-failed', error: 'x' } as never);
      confirm(fake, removeJun());
      await flush();
      await fake.lose();
      expect(names('Camera 1')).not.toContain('Jun Dela Cruz');
      expect(failures()[0]).toMatchObject({ title: 'May not have been saved', action: 'retry' });
      queue.answerFailure(failures()[0].key);
      await flush();
      expect(fake.sent.map((s) => s.id)).toEqual(['id-1', 'id-1']);
    });
  });

  it('sends nothing while offline and says so', async () => {
    const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fake = fakeServices();
    confirm(fake, add(MIGS, 'Camera 2'));
    await flush();
    expect(fake.sent).toEqual([]);
    expect(failures()[0]).toMatchObject({ reason: 'You were offline, so nothing was sent.', action: 'retry' });
    online.mockRestore();
  });

  it('tells a failure that lands when no roster screen is up', async () => {
    const tellAway = jest.fn();
    queue = createSaveQueue({ tellAway });
    const detach = queue.attachScreen();
    const fake = fakeServices();
    tap(fake, add(MIGS, 'Camera 2'));
    detach();
    await flush();
    await fake.answer({ ok: false, kind: 'read-failed', error: 'x' });
    expect(tellAway).toHaveBeenCalledWith(expect.objectContaining({ who: expect.stringContaining('Migs Fernandez') }));
  });
});

describe('what was read or typed before the connection or a save', () => {
  it('sends nothing as the page goes away offline, and says so', async () => {
    const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fake = fakeServices({ away: true });
    tap(fake, add(MIGS, 'Camera 2'));
    window.dispatchEvent(new Event('pagehide'));
    await flush();
    expect(fake.sent).toEqual([]);
    expect(queue.getSnapshot().failures[0]).toMatchObject({ reason: 'You were offline, so nothing was sent.' });
    online.mockRestore();
  });

  it('keeps a people list read across a save only until it is next asked for', async () => {
    const key = { groupId: team.groupId, locationId: 1, scheduleId: 1, date: DAY, query: '' };
    const result = { candidates: [] } as never;
    const since = queue.seq(team.groupId);
    const fake = fakeServices();
    confirm(fake, add(MIGS, 'Camera 2'));
    await flush();
    await fake.answer();
    expect(queue.people.put(key, result, since).readAt).toBe(0);
    expect(queue.people.put(key, result, queue.seq(team.groupId)).readAt).toBeGreaterThan(0);
  });
});

describe('the app’s page cache', () => {
  const rig = () => {
    const refresh = jest.fn();
    queue.setRefresh(refresh);
    const detach = queue.attachScreen();
    return { refresh, detach };
  };
  const save = async () => {
    const fake = fakeServices();
    confirm(fake, add(MIGS, 'Camera 2'));
    await flush();
    await fake.answer();
    await pass(0);
  };

  it('is not refreshed while the Team grid is on screen, and is as soon as it is not', async () => {
    const { refresh } = rig();
    queue.setGridShown(true);
    await save();
    expect(refresh).not.toHaveBeenCalled();
    queue.setGridShown(false);
    await pass(0);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('is refreshed after a save that finishes once Roster has been left', async () => {
    const { refresh, detach } = rig();
    queue.setGridShown(true);
    const fake = fakeServices();
    tap(fake, add(MIGS, 'Camera 2'));
    detach();
    await flush();
    expect(refresh).not.toHaveBeenCalled();
    await fake.answer(saved());
    await pass(0);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('is left alone when nothing was saved', async () => {
    const { refresh } = rig();
    const fake = fakeServices();
    tap(fake, add(MIGS, 'Camera 2'));
    queue.undo(queue.getSnapshot().items[0].key);
    queue.setGridShown(false);
    await pass(0);
    expect(refresh).not.toHaveBeenCalled();
  });
});
