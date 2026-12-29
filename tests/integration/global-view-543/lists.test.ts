/**
 * Runsheet 543 C: Global runsheets in the Services list and Home, on the campus clock, live on
 * Manila's, and never while half made.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { readLiveWindow } from '@/server-actions/v3/internal/liveWindowSource';
import { listServices, type ListServicesInput } from '@/server-actions/v3/services/listServices';
import { readLiveNavigation } from '@/server-actions/v3/shell/readLiveNavigation';
import { loadHomeList } from '@/v3/home/loadHome';
import { loadHomeDay } from '@/v3/home/loadHomeDay';
import { campusEditor, campusViewer, GLOBAL_KEY, rosteredOnly, type Campus } from './madeUpRock';

jest.mock('next/cache', () => ({ unstable_cache: (work: unknown) => work, revalidateTag: () => undefined }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<typeof import('./madeUpRock')>('./madeUpRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: async () => ({ hit: false }),
  writeRockObjectCache: async () => undefined,
  bustRockObjectCache: async () => undefined,
}));

const session = jest.mocked(getRockSession);
const as = (who: unknown): void => {
  session.mockResolvedValue(who as never);
};

const HALF = [502, 503];

async function rows(input: ListServicesInput = {}) {
  const list = await listServices({ keyRoles: false, ...input });
  if (!list.ok) throw new Error(list.error);
  return list.groups.flatMap((group) => group.services);
}
const ids = async (input: ListServicesInput = {}) => (await rows(input)).map(({ id }) => id);

const at = (now: string) => jest.useFakeTimers({ now: new Date(now), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });

beforeEach(() => {
  jest.clearAllMocks();
  // Sunday 27 December 2026, 9AM in Manila.
  at('2026-12-27T01:00:00Z');
  for (const level of ['warn', 'error', 'info'] as const) jest.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('C3: Services lists Global runsheets for a campus viewer', () => {
  it('C3: each campus lists them at their own date, with and without the campus filter', async () => {
    for (const campus of ['MNL', 'BNE', 'SEL'] as const) {
      as(campusViewer(campus));
      for (const input of [{}, { campus }]) {
        await expect(ids(input)).resolves.toEqual(expect.arrayContaining([500, 501, 504]));
      }
    }
    as(campusViewer('BNE'));
    await expect(ids({ campus: 'BNE' })).resolves.toEqual([520, 500, 504, 501]);
  });

  it('keeps the viewer’s campus listed when only Global is coming up', async () => {
    as(campusViewer('SEL'));
    await expect(listServices({ keyRoles: false })).resolves.toMatchObject({ ok: true, campuses: ['SEL'], canPlan: false });
  });
});

describe('date and time on the campus clock', () => {
  const late = async (campus: Campus, input: ListServicesInput = { campus }) => {
    as(campusViewer(campus));
    return (await rows(input)).find(({ id }) => id === 504);
  };

  it('Brisbane: 11PM on 31 December in Manila is 1AM on 1 January', async () => {
    await expect(late('BNE')).resolves.toMatchObject({
      date: '2027-01-01',
      time: '1AM',
      global: { campus: 'BNE', manilaDate: '2026-12-31', manilaTime: '11PM' },
    });
  });

  it('Seoul: 11PM on 31 December in Manila is midnight on 1 January', async () => {
    await expect(late('SEL')).resolves.toMatchObject({
      date: '2027-01-01',
      time: '12AM',
      global: { campus: 'SEL', manilaDate: '2026-12-31', manilaTime: '11PM' },
    });
  });

  it('Manila reads as the title does, and no campus asked means the person’s own', async () => {
    await expect(late('MNL')).resolves.toMatchObject({ date: '2026-12-31', time: '11PM' });
    await expect(late('BNE', {})).resolves.toMatchObject({ date: '2027-01-01', time: '1AM' });
    expect(runsheetHomeCampus(campusViewer('BNE') as never)).toBe('BNE');
  });

  it('asks today on that same clock, so the row sits under the right day', async () => {
    // 1 January 2027, 00:30 in Brisbane; still 31 December in Manila.
    at('2026-12-31T14:30:00Z');
    as(campusViewer('BNE'));
    const list = await listServices({ campus: 'BNE', keyRoles: false });
    expect(list.ok && list.groups.find(({ key }) => key === 'today')?.services.map(({ id }) => id)).toEqual([504]);
  });

  it('Home shows the Global card on the campus date', async () => {
    at('2026-12-31T02:00:00Z');
    as(campusViewer('BNE'));
    const day = await loadHomeDay({ campus: 'BNE', campusName: 'Brisbane', today: '2026-12-31', assignments: Promise.resolve([]) });
    expect(day).toMatchObject({ state: 'ready', date: '2027-01-01', cards: [expect.objectContaining({ id: 504, heading: '1AM' })] });
  });
});

describe('limit: a finished Global runsheet is not listed to a viewer', () => {
  const classic = async (archived: boolean) => (await rockGetAvailableRunsheetChannels(archived)).channels.map(({ id }) => id);

  it('never to a campus viewer, in Services or the classic list, also when past ones are asked for', async () => {
    for (const campus of ['MNL', 'BNE', 'SEL'] as const) {
      as(campusViewer(campus));
      for (const archived of [false, true]) {
        const services = await ids({ archived });
        expect(services).toContain(500);
        expect(services).not.toContain(505);
        const listed = await classic(archived);
        expect(listed).toContain(500);
        expect(listed).not.toContain(505);
      }
    }
  });

  it('to an editor only when past ones are asked for, as before', async () => {
    as(campusEditor('MNL'));
    expect(await ids()).not.toContain(505);
    expect(await classic(false)).not.toContain(505);
    expect(await ids({ archived: true })).toContain(505);
    expect(await classic(true)).toContain(505);
  });
});

describe('C5: a Global runsheet is live on Manila time', () => {
  // 6:10PM on 27 December in Manila, which is 8:10PM in Brisbane, after the event on that clock.
  beforeEach(() => {
    at('2026-12-27T10:10:00Z');
  });

  it('C5: a campus viewer gets the live link, and readLiveWindow still refuses it for a campus', async () => {
    for (const campus of ['MNL', 'BNE', 'SEL'] as const) {
      as(campusViewer(campus));
      const live = (await readLiveNavigation(campus)).find(({ id }) => id === 500);
      expect(live).toMatchObject({ timeZone: 'Asia/Manila', dateKey: '2026-12-27', window: { start: 1020, end: 1050 } });

      const access = await requireV3ChannelViewAccess(500);
      if (!access.allowed) throw new Error(access.error);
      await expect(readLiveWindow(500, campus, access)).resolves.toBeNull();
    }
  });

  it('takes today from Manila’s calendar, not the campus’s', async () => {
    // 10:05PM on 31 December in Manila, already 1 January in Brisbane.
    at('2026-12-31T14:05:00Z');
    as(campusViewer('BNE'));
    expect((await readLiveNavigation('BNE')).map(({ id, dateKey }) => [id, dateKey])).toEqual([[504, '2026-12-31']]);
  });

  it('gives no live link to a person rostered on the Global event alone, or on a Sunday service', async () => {
    for (const key of [GLOBAL_KEY, 'MNL:2026-12-27:10:00:00']) {
      as(rosteredOnly(key));
      expect((await readLiveNavigation('MNL')).map(({ id }) => id)).not.toContain(500);
    }
  });
});

describe('C4 and limit: a half-made Global runsheet is never listed', () => {
  beforeEach(() => as(campusEditor('MNL')));

  it('C4 in Services', async () => {
    const listed = await ids({ archived: true });
    expect(listed).toContain(500);
    expect(listed.filter((id) => HALF.includes(id))).toEqual([]);
  });

  it('on Home', async () => {
    const list = await loadHomeList({ campus: 'MNL', today: '2026-12-27' });
    if (!list.ok) throw new Error('Home list failed');
    expect(list.rows.map(({ id }) => id)).toContain(500);
    expect(list.rows.filter(({ id }) => HALF.includes(id))).toEqual([]);
    const day = await loadHomeDay({ campus: 'MNL', campusName: 'Manila', today: '2026-12-27', assignments: Promise.resolve([]) });
    expect(day.state === 'ready' && day.cards.map(({ id }) => id).sort()).toEqual([500, 510, 530]);
  });

  it('in the live link', async () => {
    at('2026-12-27T10:10:00Z');
    const live = (await readLiveNavigation('MNL')).map(({ id }) => id);
    expect(live).toContain(500);
    expect(live.filter((id) => HALF.includes(id))).toEqual([]);
  });

  it('and a classic list that is no list fails the read, never an empty one', async () => {
    jest.mocked(rockGet).mockResolvedValueOnce(null as never);
    await expect(rockGetAvailableRunsheetChannels()).resolves.toMatchObject({ success: false, channels: [] });
  });

  it('in the classic list', async () => {
    const list = await rockGetAvailableRunsheetChannels(true);
    const listed = list.channels.map(({ id }) => id);
    expect(listed).toContain(500);
    expect(listed.filter((id) => HALF.includes(id))).toEqual([]);
  });
});
