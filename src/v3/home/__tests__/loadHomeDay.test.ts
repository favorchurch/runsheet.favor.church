import type { ServicePlan } from '@/lib/v3/plan/types';
import type { MyAssignment } from '@/lib/v3/roster/rosterModel';
import type { ServiceRow } from '@/lib/v3/services/serviceList';
import { buildServicePlan } from '@/lib/v3/plan/planModel';
import { requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { readSharedPlanDetails } from '@/server-actions/v3/internal/planCache';
import { listServices } from '@/server-actions/v3/services/listServices';
import { loadHomeDay, readHomeRundown } from '../loadHomeDay';

jest.mock('@/server-actions/v3/services/listServices', () => ({
  listServices: jest.fn(),
}));
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({
  requireV3ChannelViewAccess: jest.fn(),
}));
jest.mock('@/server-actions/v3/internal/planCache', () => ({
  readSharedPlanDetails: jest.fn(),
}));
jest.mock('@/lib/v3/plan/planModel', () => ({ buildServicePlan: jest.fn() }));
jest.mock('@/lib/serverLog', () => ({
  serverLog: () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn() }),
}));

const mockList = jest.mocked(listServices);
const mockAccess = jest.mocked(requireV3ChannelViewAccess);
const mockShared = jest.mocked(readSharedPlanDetails);
const mockPlan = jest.mocked(buildServicePlan);

function row(id: number, date: string | null, time: string, over: Partial<ServiceRow> = {}): ServiceRow {
  return {
    id,
    title: `MNL Crowne // ${date} // ${time}`,
    name: 'MNL Crowne',
    campus: 'MNL',
    kind: 'sunday',
    date,
    time,
    group: 'later',
    canEdit: false,
    flags: {
      youServe: false,
      changed: false,
      keyRolesUnfilled: false,
      teamOnly: null,
    },
    ...over,
  };
}

const listed = (rows: ServiceRow[]) =>
  ({
    ok: true,
    groups: [{ key: 'later', label: 'Later', services: rows }],
    campuses: ['MNL'],
    canPlan: false,
  }) as never;

/** Each channel's activities; the mocked plan model hands them back in this order. */
const PLANS: Record<number, { start: string; titles: string[] }> = {};

function input(over: Partial<Parameters<typeof loadHomeDay>[0]> = {}) {
  return {
    campus: 'MNL' as const,
    campusName: 'Manila',
    today: '2026-12-20',
    assignments: Promise.resolve([] as MyAssignment[] | null),
    ...over,
  };
}

beforeEach(() => {
  for (const key of Object.keys(PLANS)) delete PLANS[Number(key)];
  mockList.mockReset();
  mockAccess.mockReset().mockImplementation(async () => ({ allowed: true, canEdit: false }) as never);
  mockShared.mockReset().mockImplementation(async (channelId: number) => {
    const plan = PLANS[channelId];
    if (!plan) throw new Error('Rock is down');
    return {
      details: {
        name: `MNL Crowne // 2026-12-20 // ${plan.start}`,
        startTime: '',
        id: channelId,
      },
      loadedAt: '',
    } as never;
  });
  mockPlan.mockReset().mockImplementation(({ details }) => {
    const id = (details as unknown as { id: number }).id;
    const activities = PLANS[id].titles.map((title, i) => ({
      id: id * 100 + i,
      order: i + 1,
      title,
      titleText: title,
      plannedStartMinutes: 9 * 60 + i * 5,
    }));
    return { activities } as unknown as ServicePlan;
  });
});

describe('loadHomeDay', () => {
  it('reads the services for the person’s campus only and picks the next day from them', async () => {
    mockList.mockResolvedValue(listed([row(1, '2026-12-27', '10AM')]));
    PLANS[1] = { start: '10AM', titles: ['Welcome'] };
    const day = await loadHomeDay(input({ today: '2026-12-21' }));
    expect(mockList).toHaveBeenCalledWith({ campus: 'MNL', awaiting: 'global' });
    expect(day).toMatchObject({
      state: 'ready',
      date: '2026-12-27',
      heading: 'Sunday, Dec 27',
    });
  });

  it('shows only what the campus-scoped list returned, and labels cards by campus when a day spans campuses', async () => {
    mockList.mockResolvedValue(
      listed([row(1, '2026-12-20', '10AM'), row(2, '2026-12-20', '10AM', { campus: 'BNE', name: 'BNE Kingsway' })]),
    );
    PLANS[1] = { start: '10AM', titles: ['Welcome'] };
    PLANS[2] = { start: '10AM', titles: ['Welcome'] };
    const mixed = await loadHomeDay(input({ campus: null as never }));
    expect(mockList).toHaveBeenCalledWith({ campus: null, awaiting: 'global' });
    expect(mixed.state === 'ready' && mixed.cards.map((c) => c.meta)).toEqual([
      'BNE Kingsway · Sunday service',
      'MNL Crowne · Sunday service',
    ]);

    mockList.mockResolvedValue(listed([row(1, '2026-12-20', '10AM')]));
    const own = await loadHomeDay(input());
    expect(mockList).toHaveBeenLastCalledWith({ campus: 'MNL', awaiting: 'global' });
    expect(own.state === 'ready' && own.cards.map((c) => [c.id, c.meta])).toEqual([[1, 'Crowne · Sunday service']]);
  });

  it('shows every service of the day as one card each, in time order, with the full rundown', async () => {
    mockList.mockResolvedValue(
      listed([row(2, '2026-12-20', '4PM'), row(1, '2026-12-20', '10AM'), row(3, '2026-12-27', '10AM')]),
    );
    const many = Array.from({ length: 30 }, (_, i) => `Cue ${i + 1}`);
    PLANS[1] = { start: '10AM', titles: many };
    PLANS[2] = { start: '4PM', titles: ['Welcome', 'Worship'] };
    const day = await loadHomeDay(input());
    if (day.state !== 'ready') throw new Error(day.state);
    expect(day.meta).toEqual(['Manila', 'Crowne', '2 services']);
    expect(day.cards.map((c) => [c.id, c.heading, c.meta, c.href])).toEqual([
      // ?from=home makes the runsheet's Back return to Home (#281).
      [1, '10AM', 'Crowne · Sunday service', '/services/1?from=home'],
      [2, '4PM', 'Crowne · Sunday service', '/services/2?from=home'],
    ]);
    const first = day.cards[0].rundown;
    expect(first.state === 'ready' && first.cues.map((c) => c.title)).toEqual(many);
    expect(first.state === 'ready' && first.cues[0].time).toBe('9:00');
    expect(mockShared).not.toHaveBeenCalledWith(3, expect.anything());
  });

  it('checks view access per runsheet before reading its plan, and asks the plan model for viewer content only', async () => {
    mockList.mockResolvedValue(listed([row(1, '2026-12-20', '10AM')]));
    PLANS[1] = { start: '10AM', titles: ['Welcome'] };
    await loadHomeDay(input());
    expect(mockAccess).toHaveBeenCalledWith(1);
    expect(mockAccess.mock.invocationCallOrder[0]).toBeLessThan(mockShared.mock.invocationCallOrder[0]);
    expect(mockPlan).toHaveBeenCalledWith(
      expect.objectContaining({
        canEdit: false,
        preacherNotes: null,
        roster: null,
      }),
    );
  });

  it('marks the person’s own role on the exact service they serve', async () => {
    mockList.mockResolvedValue(listed([row(1, '2026-12-20', '10AM'), row(2, '2026-12-20', '4PM')]));
    PLANS[1] = { start: '10AM', titles: ['Welcome'] };
    PLANS[2] = { start: '4PM', titles: ['Welcome'] };
    const mine = [
      {
        runsheet: { channelId: 2 },
        role: 'Troubleshooters',
        status: 'confirmed',
      },
    ] as unknown as MyAssignment[];
    const day = await loadHomeDay(input({ assignments: Promise.resolve(mine) }));
    if (day.state !== 'ready') throw new Error(day.state);
    expect(day.cards.map((c) => c.serving)).toEqual([null, { role: 'Troubleshooters' }]);
  });

  it('keeps a card with no cues yet apart from a card whose rundown failed', async () => {
    mockList.mockResolvedValue(
      listed([row(1, '2026-12-20', '10AM'), row(2, '2026-12-20', '4PM'), row(4, '2026-12-20', '6PM')]),
    );
    PLANS[1] = { start: '10AM', titles: [] };
    // Channel 2 has no plan: the read throws. Channel 4 is refused by its own access check.
    PLANS[4] = { start: '6PM', titles: ['Welcome'] };
    mockAccess.mockImplementation(
      async (id: number) => (id === 4 ? { allowed: false, error: 'No' } : { allowed: true, canEdit: false }) as never,
    );
    const day = await loadHomeDay(input());
    if (day.state !== 'ready') throw new Error(day.state);
    expect(day.cards.map((c) => c.rundown)).toEqual([{ state: 'empty' }, { state: 'error' }, { state: 'error' }]);
    expect(mockShared).not.toHaveBeenCalledWith(4, expect.anything());
  });

  it('says No upcoming service when nothing is scheduled, and an error when the list fails', async () => {
    mockList.mockResolvedValue(listed([row(1, '2026-12-13', '10AM'), row(2, null, '')]));
    await expect(loadHomeDay(input())).resolves.toEqual({
      state: 'none',
      campusName: 'Manila',
    });
    mockList.mockResolvedValue({ ok: false, error: 'Rock is down' } as never);
    await expect(loadHomeDay(input())).resolves.toEqual({
      state: 'error',
      campusName: 'Manila',
    });
    expect(mockShared).not.toHaveBeenCalled();
  });

  it('still shows the day when the roster could not be read', async () => {
    mockList.mockResolvedValue(
      listed([
        row(1, '2026-12-20', '10AM', {
          flags: {
            youServe: true,
            changed: false,
            keyRolesUnfilled: false,
            teamOnly: null,
          },
        }),
      ]),
    );
    PLANS[1] = { start: '10AM', titles: ['Welcome'] };
    const day = await loadHomeDay(input({ assignments: Promise.resolve(null) }));
    expect(day.state === 'ready' && day.cards[0].serving).toEqual({ role: '' });
  });
});

describe('readHomeRundown', () => {
  it('shows no times for a runsheet without a start of its own', async () => {
    mockShared.mockResolvedValue({
      details: { name: 'Leaders night', startTime: '', id: 9 },
      loadedAt: '',
    } as never);
    PLANS[9] = { start: '', titles: ['Welcome'] };
    await expect(readHomeRundown(9)).resolves.toEqual({
      state: 'ready',
      cues: [{ id: 900, title: 'Welcome', time: null }],
    });
  });
});
