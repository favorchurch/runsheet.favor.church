/**
 * @jest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react';
import type { LeaderReadResult, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import { FIXTURE_TODAY } from '../../../fixtureData';
import { fixtureScope, PRODUCTION } from '../../fixtureData';
import { useLeaderRoster } from '../../useLeaderRoster';
import { createSaveQueue } from '../saveQueue';
import { add, at, DAY, fakeServices, flush, grid, MIGS } from '../__fixtures__/fake';

const team = PRODUCTION;
const SCOPE = fixtureScope([team]);
type Read = LeaderReadResult<TeamGrid>;

/** A grid whose Camera 2 at 9:00 holds these names, as Rock would answer it. */
function gridWith(...names: string[]): Read {
  const data = grid();
  const { place } = at('Camera 2');
  const cell = data.occurrences
    .find((o) => o.scheduleId === place.scheduleId && o.date === DAY)!
    .cells.find((c) => c.locationId === place.locationId)!;
  cell.occupants = names.map((name, i) => ({ attendanceId: 900 + i, personId: 900 + i, name, status: 'confirmed' }) as never);
  return { ok: true, data };
}

/** The hook over a queue, with each grid read answered when the test says. */
async function rig() {
  const reads: ((result: Read) => void)[] = [];
  const loaders = { grid: jest.fn(() => new Promise<Read>((resolve) => reads.push(resolve))) };
  const saves = createSaveQueue({ holdMs: 0 });
  const view = renderHook(() =>
    useLeaderRoster({ scope: SCOPE, loaders, today: FIXTURE_TODAY, online: true, initial: { view: 'team' }, saves }),
  );
  const fake = fakeServices();
  const run = (step: () => unknown) =>
    act(async () => {
      step();
      await flush();
    });
  const names = () => {
    const { place } = at('Camera 2');
    return view.result.current
      .grid?.occurrences.find((o) => o.scheduleId === place.scheduleId && o.date === DAY)
      ?.cells.find((c) => c.locationId === place.locationId)
      ?.occupants.map((o) => o.name);
  };
  return {
    view,
    loaders,
    names,
    answer: (read: number, result: Read) => run(() => reads[read](result)),
    reload: () => run(() => view.result.current.reload()),
    save: () => run(() => saves.add({ team, change: add(MIGS, 'Camera 2'), services: fake.services })),
    saved: () => run(() => fake.answer()),
  };
}

describe('a grid read and a save, in each order of arrival', () => {
  it('keeps the grid on screen while it is read again, with the change still saving on top', async () => {
    const r = await rig();
    await r.answer(0, gridWith('Old'));
    await r.save();
    await r.reload();
    expect(r.view.result.current.gridState?.status).toBe('ready');
    expect(r.names()).toEqual(['Old', 'Migs Fernandez']);
    // The read lands while the save is still on its way.
    await r.answer(1, gridWith('New'));
    expect(r.names()).toEqual(['New', 'Migs Fernandez']);
    await r.saved();
    expect(r.names()).toEqual(['New', 'Migs Fernandez']);
  });

  it('takes the grid down when a background read is refused', async () => {
    const r = await rig();
    await r.answer(0, gridWith('Old'));
    await r.reload();
    expect(r.names()).toEqual(['Old']);
    await r.answer(1, { ok: false, kind: 'refused', call: 'GET /Attendances', status: 403, error: 'Refused' });
    expect(r.view.result.current.gridState).toEqual({ status: 'error', refused: { call: 'GET /Attendances' } });
    expect(r.names()).toBeUndefined();
  });

  it('drops a background read that a save finished after', async () => {
    const r = await rig();
    await r.answer(0, gridWith('Old'));
    await r.reload();
    await r.save();
    await r.saved();
    await r.answer(1, gridWith('Stale'));
    expect(r.names()).toEqual(['Old', 'Migs Fernandez']);
  });

  it('takes a read that started after the save finished, as Rock holds it', async () => {
    const r = await rig();
    await r.answer(0, gridWith('Old'));
    await r.save();
    await r.saved();
    await r.reload();
    await r.answer(1, gridWith('Old', 'Migs Fernandez'));
    expect(r.names()).toEqual(['Old', 'Migs Fernandez']);
  });

  it('lays a save that finished during the first read over it', async () => {
    const r = await rig();
    await r.save();
    await r.saved();
    await r.answer(0, gridWith('Old'));
    expect(r.names()).toEqual(['Old', 'Migs Fernandez']);
  });

  it('keeps the grid when a background read fails', async () => {
    const r = await rig();
    await r.answer(0, gridWith('Old'));
    await r.reload();
    await r.answer(1, { ok: false, kind: 'read-failed', error: 'x' });
    expect(r.names()).toEqual(['Old']);
  });
});
