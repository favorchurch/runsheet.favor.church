/**
 * Runsheet 543 C: who may open a Global runsheet, by each way in, and what stays closed to them.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { GET as exportPdf } from '@/app/api/runsheet-export/[channelId]/route';
import { renderRunsheetPdf } from '@/lib/runsheetExport';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { rockCreateServiceRunsheet } from '@/server-actions/rockCreateServiceRunsheet';
import { rockDeleteServiceRunsheet } from '@/server-actions/rockDeleteServiceRunsheet';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { rockGetPreacherNotes, rockUnlinkPreacherNote } from '@/server-actions/rockPreacherNotes';
import { rockGetRosterAssignments } from '@/server-actions/rockGetRosterAssignments';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockGetRunsheetDetailsBatch } from '@/server-actions/rockGetRunsheetDetailsBatch';
import { createGlobalRunsheet } from '@/server-actions/v3/global/createGlobalRunsheet';
import { listGlobalEvents } from '@/server-actions/v3/global/listGlobalEvents';
import { addActivity, deleteActivity } from '@/server-actions/v3/plan/activities';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { saveField } from '@/server-actions/v3/plan/saveField';
import { listServices } from '@/server-actions/v3/services/listServices';
import { previewAppliedDeletes, restoreAppliedDeletes } from '@/server-actions/v3/store/restoreAppliedDeletes';
import { hasGlobalAccess } from '@/v3/services/global/loadGlobalList';
import {
  campusEditor,
  campusViewer,
  DIRECTOR,
  GLOBAL_KEY,
  GLOBAL_TITLE,
  ITEM_SECRET,
  rockFetchMock,
  rosteredCampusViewer,
  rosteredOnly,
  SECRET,
  SPEAKER,
  SUNDAY_KEY,
  writes,
} from './madeUpRock';

jest.mock('next/cache', () => ({ unstable_cache: (work: unknown) => work, revalidateTag: () => undefined }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<typeof import('./madeUpRock')>('./madeUpRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: async () => ({ hit: false }),
  writeRockObjectCache: async () => undefined,
  bustRockObjectCache: async () => undefined,
}));
jest.mock('@/lib/runsheetExport', () => ({
  ...jest.requireActual<typeof import('@/lib/runsheetExport')>('@/lib/runsheetExport'),
  renderRunsheetPdf: jest.fn(async () => Buffer.from('%PDF made up')),
}));

const session = jest.mocked(getRockSession);
const as = (who: unknown): void => {
  session.mockResolvedValue(who as never);
};
const pdf = jest.mocked(renderRunsheetPdf);

const exportOf = (channelId: number) =>
  exportPdf(new Request('https://runsheet.example.test/export'), { params: { channelId: String(channelId) } });

beforeEach(() => {
  jest.clearAllMocks();
  // Sunday 27 December 2026, 9AM in Manila.
  jest.useFakeTimers({ now: new Date('2026-12-27T01:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  for (const level of ['warn', 'error', 'info'] as const) jest.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('C1: a campus viewer opens a Global runsheet, read only', () => {
  beforeEach(() => as(campusViewer('BNE')));

  it('C1 opening by link: the classic read and the plan both answer, with nothing to edit', async () => {
    const classic = await rockGetRunsheetDetails(500);
    expect(classic).toMatchObject({ success: true, data: { name: GLOBAL_TITLE } });

    const plan = await getServicePlan(500);
    expect(plan).toMatchObject({ success: true, plan: { name: GLOBAL_TITLE, canEdit: false } });
  });

  it('C1 PDF export: the route answers with a PDF of the Global runsheet', async () => {
    const response = await exportOf(500);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/pdf');
    expect(pdf).toHaveBeenCalledTimes(1);
  });

  it('C1 Compare: a Global runsheet is offered and read beside a campus one', async () => {
    const offered = await rockGetAvailableRunsheetChannels(true);
    expect(offered.channels.map(({ id }) => id)).toEqual(expect.arrayContaining([500, 520]));
    const read = await rockGetRunsheetDetailsBatch([520, 500]);
    expect(read.map(({ channelId, success }) => [channelId, success])).toEqual([
      [520, true],
      [500, true],
    ]);
  });

  it('C1 roster names: the people and key roles on the runsheet are named', async () => {
    const result = await getServicePlan(500);
    if (!result.success) throw new Error(result.error);
    expect(result.plan.activities[0].people).toContainEqual(expect.objectContaining({ names: [SPEAKER] }));
    expect(result.plan.keyRoles.find(({ role }) => role === 'Service Director')?.value).toBe(DIRECTOR);
    await expect(rockGetRosterAssignments(GLOBAL_TITLE)).resolves.toMatchObject({ success: true, rockManaged: false });
  });

  it('C1 classic list: Global runsheets are listed beside the campus ones', async () => {
    const list = await rockGetAvailableRunsheetChannels();
    expect(list.channels.map(({ id }) => id).sort()).toEqual([500, 501, 504, 520]);
  });
});

describe('limit: a campus viewer cannot edit or create a Global runsheet', () => {
  beforeEach(() => as(campusViewer('MNL')));

  it('refuses every write on an open Global runsheet, and Rock is never written', async () => {
    await expect(saveField({ channelId: 500, itemId: 11, field: 'ACTIVITYTITLE', baseValue: 'Welcome', value: 'Changed' })).resolves.toMatchObject({
      reason: 'unauthorized',
    });
    await expect(addActivity({ channelId: 500, title: 'New' })).resolves.toMatchObject({ reason: 'unauthorized' });
    await expect(deleteActivity({ channelId: 500, itemId: 11 })).resolves.toMatchObject({ reason: 'unauthorized' });
    await expect(rockBulkSaveRunsheetItems(500, [], [11])).resolves.toMatchObject({ success: false });
    await expect(rockDeleteServiceRunsheet(500)).resolves.toMatchObject({ success: false });
    expect(writes()).toEqual([]);
  });

  it('refuses creating a Global runsheet', async () => {
    await expect(createGlobalRunsheet({ scheduleId: 801, date: '2027-01-17', startFrom: { kind: 'empty' } })).resolves.toMatchObject({
      ok: false,
      code: 'forbidden',
    });
    await expect(rockCreateServiceRunsheet('Global Prayer Night // January 17, 2027 // 6PM', 13)).resolves.toMatchObject({
      success: false,
    });
    expect(writes()).toEqual([]);
  });

  it('refuses restoring a version', async () => {
    await expect(previewAppliedDeletes({ channelId: 500, revision: 1 })).resolves.toMatchObject({ success: false, error: expect.stringMatching(/editors/) });
    await expect(restoreAppliedDeletes({ channelId: 500, revision: 1 })).resolves.toMatchObject({ success: false, error: expect.stringMatching(/editors/) });
    expect(writes()).toEqual([]);
  });
});

/** Every Rock read that asked for a runsheet's own attributes, where the preacher notes are. */
const noteReads = () =>
  [...rockFetchMock.rockGet.mock.calls, ...rockFetchMock.rockGetPublic.mock.calls].filter(
    ([url, params]) => /^\/ContentChannels\/\d+$/.test(url) && params?.loadAttributes !== undefined,
  );

describe('limit: preacher notes stay closed', () => {
  beforeEach(() => as(campusViewer('MNL')));

  it('on screen: the plan carries none, and the notes themselves are refused', async () => {
    const result = await getServicePlan(500);
    if (!result.success) throw new Error(result.error);
    expect(result.plan.preacherNotes).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain(SECRET);
    await expect(rockGetPreacherNotes(500)).resolves.toMatchObject({ success: false });
    await expect(rockUnlinkPreacherNote(500, 'BinaryFile/11111111-1111-4111-8111-111111111111')).resolves.toMatchObject({ success: false });
    expect(noteReads()).toEqual([]);

    // The notes are there to be had: an editor of a campus gets them.
    as(campusEditor('MNL'));
    expect(JSON.stringify(await getServicePlan(500))).toContain(SECRET);
  });

  it('in the PDF: nothing of them reaches what is printed', async () => {
    expect((await exportOf(500)).status).toBe(200);
    expect(JSON.stringify(pdf.mock.calls[0][0])).not.toContain(SECRET);
    expect(noteReads()).toEqual([]);
  });

  it('kept as an item column: not in the classic read nor the plan of a viewer, on a Global or a campus runsheet', async () => {
    for (const id of [500, 510]) {
      const classic = await rockGetRunsheetDetails(id);
      expect(classic).toMatchObject({ success: true });
      expect(JSON.stringify(classic)).toContain('Team detail');
      expect(JSON.stringify(classic)).not.toContain(ITEM_SECRET);
      expect(classic.data?.columns.map(({ key }) => key)).toEqual(['ACTIVITYTITLE', 'PLATFORM', 'DESCRIPTION']);
      const plan = await getServicePlan(id);
      expect(plan).toMatchObject({ success: true });
      expect(JSON.stringify(plan)).not.toContain(ITEM_SECRET);
    }
    const batch = await rockGetRunsheetDetailsBatch([500]);
    expect(batch[0]).toMatchObject({ success: true });
    expect(JSON.stringify(batch)).not.toContain(ITEM_SECRET);
  });

  it('kept as an item column: an editor still reads it in the classic view, and no PDF prints it', async () => {
    as(campusEditor('MNL'));
    expect(JSON.stringify(await rockGetRunsheetDetails(500))).toContain(ITEM_SECRET);
    for (const who of [campusEditor('MNL'), campusViewer('MNL')]) {
      pdf.mockClear();
      as(who);
      expect((await exportOf(500)).status).toBe(200);
      const printed = JSON.stringify(pdf.mock.calls[0][0]);
      expect(printed).toContain('Team detail');
      expect(printed).not.toContain(ITEM_SECRET);
    }
  });
});

describe('C2 and limit: no Global menu entry, and the event list behind it is unchanged', () => {
  const events = async () => {
    const list = await listGlobalEvents({ limitPerSchedule: 4 });
    return list.ok ? list.events.map(({ manilaDate }) => manilaDate) : list.code;
  };

  it('C2: a campus viewer of any campus gets no menu entry and no event list', async () => {
    for (const campus of ['MNL', 'BNE', 'SEL'] as const) {
      as(campusViewer(campus));
      expect(hasGlobalAccess(campusViewer(campus) as never)).toBe(false);
      await expect(events()).resolves.toBe('forbidden');
    }
  });

  it('a viewer rostered on one Global event gets that event only, as before', async () => {
    as(rosteredCampusViewer());
    await expect(events()).resolves.toEqual(['2026-12-27']);
    as(rosteredOnly(GLOBAL_KEY));
    await expect(events()).resolves.toEqual(['2026-12-27']);
  });

  it('those who had the whole list still have it', async () => {
    as(campusEditor('MNL'));
    await expect(events()).resolves.toEqual(['2026-12-27', '2027-01-03', '2027-01-10', '2027-01-17']);
  });
});

describe('limit: a person who only sees the service they are rostered on gains nothing', () => {
  const listed = async () => {
    const services = await listServices();
    const classic = await rockGetAvailableRunsheetChannels();
    return {
      services: services.ok ? services.groups.flatMap((group) => group.services.map(({ id }) => id)) : services.error,
      classic: classic.channels.map(({ id }) => id),
    };
  };

  it('lists and opens no Global runsheet for a person rostered on a Sunday service', async () => {
    as(rosteredOnly(SUNDAY_KEY));
    await expect(listed()).resolves.toEqual({ services: [510], classic: [510] });
    await expect(rockGetRunsheetDetails(500)).resolves.toMatchObject({ success: false });
    await expect(getServicePlan(500)).resolves.toMatchObject({ success: false, notFound: true });
    expect((await exportOf(500)).status).toBe(404);
  });

  it('keeps other events closed: another Global date, other services and Kids', async () => {
    as(rosteredOnly(SUNDAY_KEY));
    for (const id of [500, 501, 504, 520, 530]) await expect(getServicePlan(id)).resolves.toMatchObject({ success: false });

    as(rosteredOnly(GLOBAL_KEY));
    await expect(listed()).resolves.toEqual({ services: [], classic: [] });
    await expect(getServicePlan(500)).resolves.toMatchObject({ success: true });
    for (const id of [501, 504, 510, 520, 530]) await expect(getServicePlan(id)).resolves.toMatchObject({ success: false });
  });

  it('keeps other campuses, Kids and a half-made Global runsheet closed to a campus viewer', async () => {
    as(campusViewer('MNL'));
    for (const id of [520, 530, 502, 503]) {
      await expect(getServicePlan(id)).resolves.toMatchObject({ success: false, notFound: true });
      await expect(rockGetRunsheetDetails(id)).resolves.toMatchObject({ success: false });
    }
  });
});
