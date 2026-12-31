import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { globalRunsheetGuid } from '@/lib/v3/global/identity';
import { rockDelete, rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import { requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { readTemplateRecords } from '@/lib/v3/templates/defaults';
import { createGlobalRunsheet } from '@/server-actions/v3/global/createGlobalRunsheet';
import { listGlobalEvents } from '@/server-actions/v3/global/listGlobalEvents';
import { listGlobalTemplates } from '@/server-actions/v3/global/listGlobalTemplates';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockDelete: jest.fn(),
  rockGet: jest.fn(),
  rockPatch: jest.fn(),
  rockPost: jest.fn(),
}));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn() }));
jest.mock('@/server-actions/rockBulkSaveRunsheetItems', () => ({ rockBulkSaveRunsheetItems: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({
  fetchGrowSchedules: jest.fn(async () => []),
}));
jest.mock('@/lib/v3/templates/defaults', () => ({
  readTemplateRecords: jest.fn(),
}));

const mockSession = jest.mocked(getRockSession);
const mockRockDelete = jest.mocked(rockDelete);
const mockRockGet = jest.mocked(rockGet);
const mockRockPatch = jest.mocked(rockPatch);
const mockRockPost = jest.mocked(rockPost);
const mockGetDetails = jest.mocked(rockGetRunsheetDetails);
const mockBulkSave = jest.mocked(rockBulkSaveRunsheetItems);
const mockReadTemplates = jest.mocked(readTemplateRecords);

const PRAYER_ICAL = [
  'BEGIN:VCALENDAR',
  'BEGIN:VEVENT',
  'DTSTART:20261220T180000',
  'RRULE:FREQ=WEEKLY;COUNT=2',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

const CATEGORIES = [
  { Id: 171, ParentCategoryId: null },
  { Id: 644, ParentCategoryId: 171 },
  { Id: 700, ParentCategoryId: 644 },
  { Id: 999, ParentCategoryId: 171 },
];

const GLOBAL_SCHEDULES = [
  {
    Id: 801,
    Name: 'Global Prayer Night',
    CategoryId: 644,
    IsActive: true,
    iCalendarContent: PRAYER_ICAL,
    WeeklyTimeOfDay: '18:00:00',
    EffectiveEndDate: null,
  },
];

/** A Rock org-local (Asia/Manila, UTC+8) timestamp from `ageMs` ago, as Rock serialises it. */
function rockTimestampAgo(ageMs: number): string {
  return new Date(Date.now() + 8 * 3_600_000 - ageMs).toISOString().replace('Z', '');
}

function makeSession(overrides: Record<string, unknown> = {}) {
  return {
    personId: 101,
    contact: { id: 101, fullName: 'Rico Tiongson', email: 'rico@favor.church', campusId: 1 },
    rolesMap: { editor: ['7001'], viewer: ['7001'] },
    access: {
      campusIds: [1],
      runsheetCampuses: ['MNL'],
      runsheetEditCampuses: ['MNL'],
      teamRunsheetCampuses: ['MNL'],
    },
    ...overrides,
  } as never;
}

describe('createGlobalRunsheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBulkSave.mockResolvedValue({ success: true } as never);
    mockRockPatch.mockResolvedValue(null as never);
    mockRockDelete.mockResolvedValue(null as never);
  });

  it('creates one channel from Empty and returns already-created with first creator name on second create', async () => {
    const storedChannels = new Map<string, { Id: number; Name: string; Guid: string; Description: string }>();
    let nextId = 500;

    mockRockGet.mockImplementation((async (path: string, params?: Record<string, unknown>) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      if (path === '/ContentChannels') {
        const filter = String(params?.$filter || '');
        const m = /guid'([^']+)'/i.exec(filter);
        const found = m ? storedChannels.get(m[1].toLowerCase()) : undefined;
        return found ? [found] : [];
      }
      return [];
    }) as never);

    mockRockPost.mockImplementation((async (path: string, body: any) => {
      if (path === '/ContentChannels') {
        const key = String(body.Guid).toLowerCase();
        if (storedChannels.has(key)) throw new Error('Duplicate Guid');
        const id = nextId++;
        storedChannels.set(key, { Id: id, Name: body.Name, Guid: body.Guid, Description: body.Description });
        return id;
      }
      return null;
    }) as never);

    // First create by Rico (MNL editor)
    mockSession.mockResolvedValue(makeSession());
    const first = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'empty' },
    });

    expect(first).toEqual({
      ok: true,
      status: 'created',
      channelId: 500,
      title: 'Global Prayer Night // December 20, 2026 // 6PM',
      guid: globalRunsheetGuid(801, '2026-12-20'),
      createdBy: 'Rico Tiongson',
    });
    expect(mockRockPost).toHaveBeenCalledTimes(1);
    expect(mockBulkSave).not.toHaveBeenCalled();

    // Second create by another editor (BNE editor) for the same schedule + Manila date
    mockSession.mockResolvedValue(
      makeSession({
        personId: 202,
        contact: { id: 202, fullName: 'Sarah Lee', email: 'sarah@favor.church', campusId: 2 },
        access: {
          campusIds: [2],
          runsheetCampuses: ['BNE'],
          runsheetEditCampuses: ['BNE'],
          teamRunsheetCampuses: ['BNE'],
        },
      }),
    );
    const second = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'empty' },
    });

    expect(second).toEqual({
      ok: true,
      status: 'already-created',
      channelId: 500,
      title: 'Global Prayer Night // December 20, 2026 // 6PM',
      guid: globalRunsheetGuid(801, '2026-12-20'),
      createdBy: 'Rico Tiongson',
    });
    // Never creates a second runsheet!
    expect(mockRockPost).toHaveBeenCalledTimes(1);
    expect(storedChannels.size).toBe(1);
  });

  it('handles a concurrent POST race by returning already-created with the winner creator name', async () => {
    const guid = globalRunsheetGuid(801, '2026-12-20');
    let contentChannelReads = 0;

    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      if (path === '/ContentChannels') {
        contentChannelReads++;
        if (contentChannelReads <= 2) return []; // both pre-POST checks (Guid + Name) see nothing
        return [
          {
            Id: 501,
            Name: 'Global Prayer Night // December 20, 2026 // 6PM',
            Guid: guid,
            Description: 'Created by First Editor',
            ForeignId: null,
          },
        ];
      }
      return [];
    }) as never);
    mockRockPost.mockRejectedValue(new Error('Rock API error: 500 duplicate guid') as never);

    mockSession.mockResolvedValue(makeSession());
    const result = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'empty' },
    });

    expect(mockRockPost).toHaveBeenCalledTimes(1);
    expect(contentChannelReads).toBe(3);
    expect(result).toEqual({
      ok: true,
      status: 'already-created',
      channelId: 501,
      title: 'Global Prayer Night // December 20, 2026 // 6PM',
      guid,
      createdBy: 'First Editor',
    });
  });

  it('seeds from a template the editor can already use and refuses templates from another campus', async () => {
    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      return [];
    }) as never);
    mockRockPost.mockResolvedValue(600 as never);

    mockSession.mockResolvedValue(makeSession());

    // BNE template is refused for an MNL editor before any Rock write.
    mockGetDetails.mockResolvedValueOnce({
      success: true,
      data: { name: 'BNE // Sunday // Runsheet Master Template', items: [] },
    } as never);
    const refused = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'template', templateId: 88 },
    });
    expect(refused).toMatchObject({ ok: false, code: 'forbidden' });
    expect(mockRockPost).not.toHaveBeenCalled();

    // Non-template runsheet id is refused with validation error before any Rock write.
    mockGetDetails.mockResolvedValueOnce({
      success: true,
      data: { name: 'MNL Crowne // December 20, 2026 // 9AM', items: [] },
    } as never);
    const notTemplate = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'template', templateId: 89 },
    });
    expect(notTemplate).toMatchObject({ ok: false, code: 'validation' });
    expect(mockRockPost).not.toHaveBeenCalled();

    // Template access denial from rockGetRunsheetDetails ('Runsheet not found.') maps to forbidden.
    mockGetDetails.mockResolvedValueOnce({
      success: false,
      error: 'Runsheet not found.',
    } as never);
    const deniedTemplate = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'template', templateId: 90 },
    });
    expect(deniedTemplate).toMatchObject({ ok: false, code: 'forbidden' });
    expect(mockRockPost).not.toHaveBeenCalled();

    // Template Rock failure maps to rock-error with zero Rock writes.
    mockGetDetails.mockResolvedValueOnce({
      success: false,
      error: 'Rock API timeout',
    } as never);
    const failedTemplate = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'template', templateId: 91 },
    });
    expect(failedTemplate).toMatchObject({ ok: false, code: 'rock-error' });
    expect(mockRockPost).not.toHaveBeenCalled();

    // MNL template succeeds and copies non-Roster, non-deleted items with cleared SiblingKey.
    mockGetDetails.mockResolvedValueOnce({
      success: true,
      data: {
        name: 'MNL // Prayer Night // Runsheet Master Template',
        items: [
          { id: 1, title: 'Opening Prayer', order: 1, attributeValues: { [SIBLINGKEY_ATTRIBUTE_KEY]: 'old-key', Notes: 'Warm welcome' } },
          { id: 2, title: 'Roster: Worship Leader', order: 2, attributeValues: {} },
          { id: 3, title: 'Deleted Segment', order: 3, isDeleted: true, attributeValues: {} },
        ],
      },
    } as never);
    const created = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'template', templateId: 77 },
    });
    expect(created).toMatchObject({ ok: true, status: 'created', channelId: 600 });
    expect(mockBulkSave).toHaveBeenCalledTimes(1);
    const [, rows] = mockBulkSave.mock.calls[0];
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe('Opening Prayer');
    expect(rows[0].attributeValues?.[SIBLINGKEY_ATTRIBUTE_KEY]).toBe('');
  });

  it('validates inputs, unauthenticated/missing-actor sessions, campus-named schedules, date-only DTSTART, and existing random-Guid channels', async () => {
    // Unauthenticated
    mockSession.mockRejectedValueOnce(new Error('No session'));
    expect(
      await createGlobalRunsheet({ scheduleId: 801, date: '2026-12-20', startFrom: { kind: 'empty' } }),
    ).toMatchObject({ ok: false, code: 'unauthorized' });

    // Missing actor personId
    mockSession.mockResolvedValueOnce(makeSession({ personId: 0, contact: { id: 0 } }));
    expect(
      await createGlobalRunsheet({ scheduleId: 801, date: '2026-12-20', startFrom: { kind: 'empty' } }),
    ).toMatchObject({ ok: false, code: 'unauthorized' });

    // Validation failures (zero Rock calls)
    mockSession.mockResolvedValue(makeSession());
    expect(
      await createGlobalRunsheet({ scheduleId: 0, date: '2026-12-20', startFrom: { kind: 'empty' } }),
    ).toMatchObject({ ok: false, code: 'validation' });
    expect(
      await createGlobalRunsheet({ scheduleId: 801, date: '2026-02-30', startFrom: { kind: 'empty' } }),
    ).toMatchObject({ ok: false, code: 'validation' });
    expect(
      await createGlobalRunsheet({ scheduleId: 801, date: '2026-12-20', startFrom: { kind: 'template', templateId: -5 } }),
    ).toMatchObject({ ok: false, code: 'validation' });
    expect(mockRockGet).not.toHaveBeenCalled();

    // Schedule name containing a campus code fails validation (not rock-error)
    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') {
        return [{ Id: 810, Name: 'Global Prayer (Manila Host)', CategoryId: 644, IsActive: true, iCalendarContent: PRAYER_ICAL }];
      }
      return [];
    }) as never);
    expect(
      await createGlobalRunsheet({ scheduleId: 810, date: '2026-12-20', startFrom: { kind: 'empty' } }),
    ).toMatchObject({ ok: false, code: 'validation' });

    // Date-only DTSTART falls back to WeeklyTimeOfDay (18:00 -> 6PM, not 12AM),
    // and existing random-Guid channel with the canonical title returns already-created.
    const DATE_ONLY_ICAL = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20261220\r\nEND:VEVENT\r\nEND:VCALENDAR';
    mockRockGet.mockImplementation((async (path: string, params?: Record<string, unknown>) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') {
        return [
          {
            Id: 811,
            Name: 'Global Prayer Night',
            CategoryId: 644,
            IsActive: true,
            iCalendarContent: DATE_ONLY_ICAL,
            WeeklyTimeOfDay: '18:00:00',
          },
        ];
      }
      if (path === '/ContentChannels') {
        const filter = String(params?.$filter || '');
        if (filter.includes("Name eq 'Global Prayer Night // December 20, 2026 // 6PM'")) {
          return [
            {
              Id: 777,
              Name: 'Global Prayer Night // December 20, 2026 // 6PM',
              Guid: '33333333-3333-4333-8333-333333333333',
              Description: 'Created by Manual Creator',
            },
          ];
        }
        return [];
      }
      return [];
    }) as never);

    const existingManual = await createGlobalRunsheet({
      scheduleId: 811,
      date: '2026-12-20',
      startFrom: { kind: 'empty' },
    });
    expect(existingManual).toEqual({
      ok: true,
      status: 'already-created',
      channelId: 777,
      title: 'Global Prayer Night // December 20, 2026 // 6PM',
      guid: '33333333-3333-4333-8333-333333333333',
      createdBy: 'Manual Creator',
    });
    expect(mockRockPost).not.toHaveBeenCalled();
  });

  it('refuses users who cannot edit any campus with zero Rock writes', async () => {
    const nonEditors = [
      makeSession({ rolesMap: { viewer: ['20001'] }, access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: [] } }),
      makeSession({ rolesMap: { viewer: ['103375'] }, access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: [] } }),
      makeSession({ rolesMap: { rosteredViewer: ['global:801:2026-12-20'] }, access: { runsheetCampuses: [], runsheetEditCampuses: [] } }),
      makeSession({ rolesMap: { growEditor: ['19108'] }, access: { runsheetCampuses: [], runsheetEditCampuses: [] } }),
    ];

    for (const s of nonEditors) {
      mockSession.mockResolvedValue(s);
      const res = await createGlobalRunsheet({
        scheduleId: 801,
        date: '2026-12-20',
        startFrom: { kind: 'empty' },
      });
      expect(res).toMatchObject({ ok: false, code: 'forbidden' });
    }
    expect(mockRockGet).not.toHaveBeenCalled();
    expect(mockRockPost).not.toHaveBeenCalled();
  });

  it('returns refused with nothing created on Rock failure', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockSession.mockResolvedValue(makeSession());
    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      return [];
    }) as never);
    mockRockPost.mockRejectedValue(new Error('Rock API error: 503') as never);

    const res = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'empty' },
    });

    expect(res).toMatchObject({ ok: false, code: 'rock-error' });
    expect(mockBulkSave).not.toHaveBeenCalled();
  });

  it('refuses a schedule outside category 644 with nothing created', async () => {
    mockSession.mockResolvedValue(makeSession());
    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') {
        return [
          ...GLOBAL_SCHEDULES,
          { Id: 9999, Name: 'Campusless Event', CategoryId: 999, IsActive: true, iCalendarContent: PRAYER_ICAL },
          { Id: 9998, Name: 'Uncategorized Event', CategoryId: null, IsActive: true, iCalendarContent: PRAYER_ICAL },
        ];
      }
      return [];
    }) as never);

    const resOutside = await createGlobalRunsheet({
      scheduleId: 9999,
      date: '2026-12-20',
      startFrom: { kind: 'empty' },
    });
    expect(resOutside).toMatchObject({ ok: false, code: 'not-found' });

    const resUncategorized = await createGlobalRunsheet({
      scheduleId: 9998,
      date: '2026-12-20',
      startFrom: { kind: 'empty' },
    });
    expect(resUncategorized).toMatchObject({ ok: false, code: 'not-found' });
    expect(mockRockPost).not.toHaveBeenCalled();
  });

  it('rejects before any Rock write when no schedule occurrence matches the requested Manila date', async () => {
    mockSession.mockResolvedValue(makeSession());
    const EXDATE_ICAL = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'DTSTART:20261220T180000',
      'RRULE:FREQ=WEEKLY;COUNT=3',
      'EXDATE:20261227/P1D',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') {
        return [
          ...GLOBAL_SCHEDULES,
          {
            Id: 820,
            Name: 'Global Excluded Prayer',
            CategoryId: 644,
            IsActive: true,
            iCalendarContent: EXDATE_ICAL,
            WeeklyTimeOfDay: '18:00:00',
            EffectiveStartDate: '2026-12-21T00:00:00',
            EffectiveEndDate: '2027-01-01T00:00:00',
          },
          {
            Id: 821,
            Name: 'Global Empty Ical',
            CategoryId: 644,
            IsActive: true,
            iCalendarContent: '',
            WeeklyTimeOfDay: '18:00:00',
          },
        ];
      }
      return [];
    }) as never);

    // Date not on RRULE (2026-12-21 is Monday; schedule runs Sundays Dec 20 & Dec 27)
    const nonOcc = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-21',
      startFrom: { kind: 'template', templateId: 77 },
    });
    expect(nonOcc).toMatchObject({ ok: false, code: 'validation' });

    // Date excluded by EXDATE
    const excluded = await createGlobalRunsheet({
      scheduleId: 820,
      date: '2026-12-27',
      startFrom: { kind: 'empty' },
    });
    expect(excluded).toMatchObject({ ok: false, code: 'validation' });

    // Date before EffectiveStartDate (2026-12-20 < 2026-12-21)
    const beforeStart = await createGlobalRunsheet({
      scheduleId: 820,
      date: '2026-12-20',
      startFrom: { kind: 'empty' },
    });
    expect(beforeStart).toMatchObject({ ok: false, code: 'validation' });

    // Date after EffectiveEndDate (2027-01-03 > 2027-01-01)
    const afterEnd = await createGlobalRunsheet({
      scheduleId: 820,
      date: '2027-01-03',
      startFrom: { kind: 'empty' },
    });
    expect(afterEnd).toMatchObject({ ok: false, code: 'validation' });

    // Schedule with empty iCalendarContent
    const emptyIcal = await createGlobalRunsheet({
      scheduleId: 821,
      date: '2026-12-20',
      startFrom: { kind: 'empty' },
    });
    expect(emptyIcal).toMatchObject({ ok: false, code: 'validation' });

    expect(mockGetDetails).not.toHaveBeenCalled();
    expect(mockRockPost).not.toHaveBeenCalled();
    expect(mockBulkSave).not.toHaveBeenCalled();
  });

  it('rolls back the created channel and partial items and returns rock-error when template seeding fails', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockSession.mockResolvedValue(makeSession());
    mockRockDelete.mockResolvedValue(null as never);

    const templateData = {
      success: true,
      data: {
        name: 'MNL // Prayer Night // Runsheet Master Template',
        items: [
          { id: 1, title: 'Opening Prayer', order: 1, attributeValues: {} },
          { id: 2, title: 'Worship', order: 2, attributeValues: {} },
        ],
      },
    };

    // Case 1: rockBulkSaveRunsheetItems returns { success: false } after creating 1 partial item.
    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      if (path === '/ContentChannelItems') return [{ Id: 901 }];
      return [];
    }) as never);
    mockRockPost.mockResolvedValueOnce(610 as never);
    mockGetDetails.mockResolvedValueOnce(templateData as never);
    mockBulkSave.mockResolvedValueOnce({ success: false, error: 'Rock write timeout' } as never);

    const resFailed = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'template', templateId: 77 },
    });

    expect(resFailed).toEqual({
      ok: false,
      code: 'rock-error',
      error: 'Could not apply template items to the Global runsheet. Nothing was created; please try again.',
    });
    expect(mockRockGet).toHaveBeenCalledWith(
      '/ContentChannelItems',
      expect.objectContaining({ $filter: 'ContentChannelId eq 610' }),
      true,
      { mustBeList: true },
    );
    expect(mockRockDelete).toHaveBeenNthCalledWith(1, '/ContentChannelItems/901', undefined, [404]);
    expect(mockRockDelete).toHaveBeenNthCalledWith(2, '/ContentChannels/610', undefined, [404]);

    // Case 2: rockBulkSaveRunsheetItems throws an exception.
    mockRockDelete.mockClear();
    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      if (path === '/ContentChannelItems') return [];
      return [];
    }) as never);
    mockRockPost.mockResolvedValueOnce(611 as never);
    mockGetDetails.mockResolvedValueOnce(templateData as never);
    mockBulkSave.mockRejectedValueOnce(new Error('Rock API error: 503') as never);

    const resThrown = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'template', templateId: 77 },
    });

    expect(resThrown).toEqual({
      ok: false,
      code: 'rock-error',
      error: 'Could not apply template items to the Global runsheet. Nothing was created; please try again.',
    });
    expect(mockRockDelete).toHaveBeenCalledTimes(1);
    expect(mockRockDelete).toHaveBeenCalledWith('/ContentChannels/611', undefined, [404]);

    // Case 3: rollback itself fails — logs rollback failure and does NOT claim nothing was created.
    mockRockDelete.mockClear();
    errorSpy.mockClear();
    mockRockDelete.mockRejectedValueOnce(new Error('Rock delete failed') as never);
    mockRockPost.mockResolvedValueOnce(612 as never);
    mockGetDetails.mockResolvedValueOnce(templateData as never);
    mockBulkSave.mockResolvedValueOnce({ success: false } as never);

    const resRollbackFailed = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'template', templateId: 77 },
    });

    expect(resRollbackFailed).toEqual({
      ok: false,
      code: 'rock-error',
      error:
        'Could not apply template items to the Global runsheet, and automatic cleanup failed. Please contact an admin before retrying.',
    });
    expect(errorSpy).toHaveBeenCalledWith(
      '[v3/global] failed to roll back Global runsheet channel after seed failure',
      expect.objectContaining({ channelId: 612 }),
    );
    errorSpy.mockRestore();
  });

  it('recovers and finishes template seeding when POST commits in Rock but drops its response', async () => {
    const guid = globalRunsheetGuid(801, '2026-12-20');
    let postedFillToken: number | null = null;
    let contentChannelReads = 0;

    mockSession.mockResolvedValue(makeSession());
    mockGetDetails.mockResolvedValueOnce({
      success: true,
      data: {
        name: 'MNL // Prayer Night // Runsheet Master Template',
        items: [{ id: 1, title: 'Opening Prayer', order: 1, attributeValues: {} }],
      },
    } as never);

    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      if (path === '/ContentChannels') {
        contentChannelReads++;
        if (contentChannelReads <= 2) return [];
        return [
          {
            Id: 620,
            Name: 'Global Prayer Night // December 20, 2026 // 6PM',
            Guid: guid,
            Description: 'Created by Rico Tiongson',
            ForeignId: postedFillToken,
          },
        ];
      }
      return [];
    }) as never);

    mockRockPost.mockImplementationOnce((async (_path: string, body: any) => {
      postedFillToken = Number(body.ForeignId);
      throw new Error('socket hang up');
    }) as never);

    const result = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'template', templateId: 77 },
    });

    expect(postedFillToken).toBeGreaterThan(0);
    expect(result).toEqual({
      ok: true,
      status: 'created',
      channelId: 620,
      title: 'Global Prayer Night // December 20, 2026 // 6PM',
      guid,
      createdBy: 'Rico Tiongson',
    });
    expect(mockBulkSave).toHaveBeenCalledTimes(1);
    expect(mockBulkSave).toHaveBeenCalledWith(620, expect.any(Array), []);
    expect(mockRockPatch).toHaveBeenCalledWith('/ContentChannels/620', { ForeignId: null });
  });

  it('returns retryable rock-error instead of already-created while a fresh fill token is set', async () => {
    const guid = globalRunsheetGuid(801, '2026-12-20');
    mockSession.mockResolvedValue(makeSession());
    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      if (path === '/ContentChannels') {
        return [
          {
            Id: 625,
            Name: 'Global Prayer Night // December 20, 2026 // 6PM',
            Guid: guid,
            Description: 'Created by First Editor',
            ForeignId: 987654,
            CreatedDateTime: rockTimestampAgo(60_000),
            ModifiedDateTime: rockTimestampAgo(60_000),
          },
        ];
      }
      return [];
    }) as never);

    jest.useFakeTimers();
    try {
      const pending = createGlobalRunsheet({ scheduleId: 801, date: '2026-12-20', startFrom: { kind: 'empty' } });
      await jest.advanceTimersByTimeAsync(60_000);
      expect(await pending).toEqual({
        ok: false,
        code: 'rock-error',
        error: 'This Global runsheet is being created. Try again shortly.',
      });
    } finally {
      jest.useRealTimers();
    }
    expect(mockRockPost).not.toHaveBeenCalled();
    expect(mockRockDelete).not.toHaveBeenCalled();
  });

  describe('duplicate create while the first template seed is filling', () => {
    const guid = globalRunsheetGuid(801, '2026-12-20');
    const TITLE = 'Global Prayer Night // December 20, 2026 // 6PM';
    const filling = {
      Id: 630,
      Name: TITLE,
      Guid: guid,
      Description: 'Created by First Editor',
      ForeignId: 987654,
      CreatedDateTime: rockTimestampAgo(10_000),
      ModifiedDateTime: rockTimestampAgo(10_000),
    };

    function mockChannelReads(readChannel: () => Array<Record<string, unknown>>) {
      mockRockGet.mockImplementation((async (path: string) => {
        if (path === '/Categories') return CATEGORIES;
        if (path === '/Schedules') return GLOBAL_SCHEDULES;
        if (path === '/ContentChannels') return readChannel();
        return [];
      }) as never);
    }

    async function createWithFakeTimers() {
      jest.useFakeTimers();
      try {
        const pending = createGlobalRunsheet({ scheduleId: 801, date: '2026-12-20', startFrom: { kind: 'empty' } });
        await jest.advanceTimersByTimeAsync(60_000);
        return await pending;
      } finally {
        jest.useRealTimers();
      }
    }

    it('waits for the seed to finish and returns already-created with the first creator', async () => {
      mockSession.mockResolvedValue(makeSession());
      let reads = 0;
      mockChannelReads(() => [++reads <= 3 ? filling : { ...filling, ForeignId: null }]);

      const res = await createWithFakeTimers();

      expect(res).toEqual({
        ok: true,
        status: 'already-created',
        channelId: 630,
        title: TITLE,
        guid,
        createdBy: 'First Editor',
      });
      expect(mockRockPost).not.toHaveBeenCalled();
      expect(mockRockDelete).not.toHaveBeenCalled();
    });

    it('creates afresh when the first creator rolls its channel back while we wait', async () => {
      mockSession.mockResolvedValue(makeSession());
      let reads = 0;
      mockChannelReads(() => (++reads <= 2 ? [filling] : []));
      mockRockPost.mockResolvedValue(631 as never);

      const res = await createWithFakeTimers();

      expect(res).toMatchObject({ ok: true, status: 'created', channelId: 631 });
      expect(mockRockPost).toHaveBeenCalledTimes(1);
    });

    it('waits on a lost POST race against a still-filling winner and returns the winner creator', async () => {
      mockSession.mockResolvedValue(makeSession());
      let reads = 0;
      mockChannelReads(() => {
        reads += 1;
        if (reads <= 1) return []; // pre-POST Guid check
        if (reads <= 2) return []; // pre-POST title check
        return [reads <= 4 ? filling : { ...filling, ForeignId: null }];
      });
      mockRockPost.mockRejectedValue(new Error('Rock API error: 500 duplicate guid') as never);

      const res = await createWithFakeTimers();

      expect(res).toMatchObject({ ok: true, status: 'already-created', channelId: 630, createdBy: 'First Editor' });
    });
  });

  it('rolls back a stale fill token left by a crashed seed and creates the runsheet afresh', async () => {
    const guid = globalRunsheetGuid(801, '2026-12-20');
    mockSession.mockResolvedValue(makeSession());
    let stalePresent = true;
    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      if (path === '/ContentChannelItems') return [{ Id: 951 }, { Id: 952 }];
      if (path === '/ContentChannels') {
        return stalePresent
          ? [
              {
                Id: 626,
                Name: 'Global Prayer Night // December 20, 2026 // 6PM',
                Guid: guid,
                Description: 'Created by First Editor',
                ForeignId: 987654,
                CreatedDateTime: rockTimestampAgo(10 * 60_000),
                ModifiedDateTime: rockTimestampAgo(6 * 60_000),
              },
            ]
          : [];
      }
      return [];
    }) as never);
    mockRockDelete.mockImplementation((async (path: string) => {
      if (path === '/ContentChannels/626') stalePresent = false;
      return null;
    }) as never);
    mockRockPost.mockResolvedValueOnce({ Id: 627 } as never);

    const res = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'empty' },
    });

    expect(res).toMatchObject({ ok: true, status: 'created', channelId: 627, createdBy: 'Rico Tiongson' });
    expect(mockRockDelete).toHaveBeenCalledWith('/ContentChannelItems/951', undefined, [404]);
    expect(mockRockDelete).toHaveBeenCalledWith('/ContentChannelItems/952', undefined, [404]);
    expect(mockRockDelete).toHaveBeenCalledWith('/ContentChannels/626', undefined, [404]);
    expect(mockRockPost).toHaveBeenCalledTimes(1);
    expect(mockRockPost).toHaveBeenCalledWith('/ContentChannels', expect.objectContaining({ Guid: guid }));
  });

  it('refuses without creating when rolling back a stale fill token fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const guid = globalRunsheetGuid(801, '2026-12-20');
    mockSession.mockResolvedValue(makeSession());
    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      if (path === '/ContentChannelItems') return [];
      if (path === '/ContentChannels') {
        return [
          {
            Id: 628,
            Name: 'Global Prayer Night // December 20, 2026 // 6PM',
            Guid: guid,
            ForeignId: 987654,
            CreatedDateTime: rockTimestampAgo(30 * 60_000),
          },
        ];
      }
      return [];
    }) as never);
    mockRockDelete.mockRejectedValue(new Error('Rock delete failed') as never);

    const res = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'empty' },
    });

    expect(res).toMatchObject({ ok: false, code: 'rock-error', error: expect.stringContaining('cleanup failed') });
    expect(mockRockPost).not.toHaveBeenCalled();
  });

  it('refuses invalid POST channel ids and rolls back an orphaned channel if Rock actually created it', async () => {
    const guid = globalRunsheetGuid(801, '2026-12-20');
    mockSession.mockResolvedValue(makeSession());

    const templateData = {
      success: true,
      data: {
        name: 'MNL // Prayer Night // Runsheet Master Template',
        items: [{ id: 1, title: 'Opening Prayer', order: 1, attributeValues: {} }],
      },
    };

    // Case A: POST returns null and no channel exists in Rock -> rock-error, no deletes, no seeding.
    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      return [];
    }) as never);
    mockGetDetails.mockResolvedValueOnce(templateData as never);
    mockRockPost.mockResolvedValueOnce(null as never);

    const noOrphan = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'template', templateId: 77 },
    });
    expect(noOrphan).toMatchObject({ ok: false, code: 'rock-error' });
    expect(mockBulkSave).not.toHaveBeenCalled();
    expect(mockRockDelete).not.toHaveBeenCalled();

    // Case B: POST returns 0 but Rock created the channel with our fillToken -> rolls back orphan.
    let postedToken: number | null = null;
    let channelReads = 0;
    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      if (path === '/ContentChannels') {
        channelReads++;
        if (channelReads <= 2) return [];
        return [{ Id: 630, Name: 'Global Prayer Night // December 20, 2026 // 6PM', Guid: guid, ForeignId: postedToken }];
      }
      return [];
    }) as never);
    mockGetDetails.mockResolvedValueOnce(templateData as never);
    mockRockPost.mockImplementationOnce((async (_path: string, body: any) => {
      postedToken = Number(body.ForeignId);
      return 0;
    }) as never);

    const withOrphan = await createGlobalRunsheet({
      scheduleId: 801,
      date: '2026-12-20',
      startFrom: { kind: 'template', templateId: 77 },
    });
    expect(withOrphan).toMatchObject({ ok: false, code: 'rock-error' });
    expect(mockBulkSave).not.toHaveBeenCalled();
    expect(mockRockDelete).toHaveBeenCalledWith('/ContentChannels/630', undefined, [404]);
  });
});

describe('listGlobalTemplates', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('groups templates by campus and filters to templates the editor can use', async () => {
    mockReadTemplates.mockResolvedValue([
      { id: 1, name: 'Sunday Default', channelName: 'MNL // Template // Sunday Default', campus: 'MNL', type: 'sunday', isDefault: true },
      { id: 2, name: 'Prayer Night', channelName: 'MNL // Template // Prayer Night', campus: 'MNL', type: 'events', isDefault: false },
      { id: 3, name: 'BNE Sunday', channelName: 'BNE // Template // BNE Sunday', campus: 'BNE', type: 'sunday', isDefault: true },
    ] as never);

    // MNL editor sees only MNL templates
    mockSession.mockResolvedValue(makeSession());
    const mnlResult = await listGlobalTemplates();
    expect(mnlResult).toEqual({
      ok: true,
      groups: [
        {
          campus: 'MNL',
          templates: [
            { id: 1, name: 'Sunday Default', type: 'sunday', isDefault: true },
            { id: 2, name: 'Prayer Night', type: 'events', isDefault: false },
          ],
        },
      ],
    });

    // ALL editor sees MNL and BNE grouped by campus
    mockSession.mockResolvedValue(
      makeSession({
        rolesMap: { editor: ['2'], viewer: ['2'] },
        access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'], teamRunsheetCampuses: ['ALL'] },
      }),
    );
    const allResult = await listGlobalTemplates();
    expect(allResult.ok && allResult.groups.map((g) => g.campus)).toEqual(['MNL', 'BNE']);
  });

  it('refuses non-editors, unauthenticated callers, and reports Rock failures', async () => {
    const nonEditors = [
      makeSession({ rolesMap: { viewer: ['20001'] }, access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: [] } }),
      makeSession({ rolesMap: { viewer: ['46'] }, access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: [] } }),
      makeSession({ rolesMap: { viewer: ['103375'] }, access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: [] } }),
      makeSession({ rolesMap: { rosteredViewer: ['global:801:2026-12-20'] }, access: { runsheetCampuses: [], runsheetEditCampuses: [] } }),
      makeSession({ rolesMap: { growEditor: ['19108'] }, access: { runsheetCampuses: [], runsheetEditCampuses: [] } }),
    ];
    for (const s of nonEditors) {
      mockSession.mockResolvedValue(s);
      expect(await listGlobalTemplates()).toMatchObject({ ok: false, code: 'forbidden' });
    }
    expect(mockReadTemplates).not.toHaveBeenCalled();

    mockSession.mockRejectedValueOnce(new Error('No session'));
    expect(await listGlobalTemplates()).toMatchObject({ ok: false, code: 'unauthorized' });

    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockSession.mockResolvedValue(makeSession());
    mockReadTemplates.mockRejectedValueOnce(new Error('Rock 500'));
    expect(await listGlobalTemplates()).toMatchObject({ ok: false, code: 'rock-error' });
  });
});

describe('listGlobalEvents and direct channel load access', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('lists all Global occurrences for editors/Group 46/ALL-tier, only rostered occurrence for volunteers, and refuses others', async () => {
    const guidDec20 = globalRunsheetGuid(801, '2026-12-20');
    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      if (path === '/ContentChannels') {
        return [
          {
            Id: 500,
            Name: 'Global Prayer Night // December 20, 2026 // 6PM',
            Guid: guidDec20,
            Description: 'Created by Rico Tiongson',
          },
        ];
      }
      return [];
    }) as never);

    // 1. Campus editor sees both occurrences and canEdit/canCreate
    mockSession.mockResolvedValue(makeSession());
    const editorRes = await listGlobalEvents({ fromDate: '2026-12-20' });
    expect(editorRes.ok).toBe(true);
    if (editorRes.ok) {
      expect(editorRes.canCreate).toBe(true);
      expect(editorRes.canEdit).toBe(true);
      expect(editorRes.events).toHaveLength(2);
      expect(editorRes.events[0]).toMatchObject({
        scheduleId: 801,
        manilaDate: '2026-12-20',
        manilaTimeLabel: '6PM',
        runsheetId: 500,
        createdBy: 'Rico Tiongson',
      });
    }

    // 1b. Group 46 view-only (without ALL) and ALL-tier view-only see both occurrences, view-only
    for (const viewOnlySession of [
      makeSession({ rolesMap: { viewer: ['46'] }, access: { runsheetCampuses: [], runsheetEditCampuses: [] } }),
      makeSession({ rolesMap: { viewer: ['103375'] }, access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: [] } }),
    ]) {
      mockSession.mockResolvedValue(viewOnlySession);
      const res = await listGlobalEvents({ fromDate: '2026-12-20' });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.canCreate).toBe(false);
        expect(res.canEdit).toBe(false);
        expect(res.events).toHaveLength(2);
      }
    }

    // 2. Rostered volunteer on Dec 20 sees ONLY Dec 20 (not Dec 27), view-only
    mockSession.mockResolvedValue(
      makeSession({
        rolesMap: { rosteredViewer: ['global:801:2026-12-20'] },
        access: { campusIds: [1], runsheetCampuses: [], runsheetEditCampuses: [] },
      }),
    );
    const volRes = await listGlobalEvents({ fromDate: '2026-12-20' });
    expect(volRes.ok).toBe(true);
    if (volRes.ok) {
      expect(volRes.canCreate).toBe(false);
      expect(volRes.canEdit).toBe(false);
      expect(volRes.events.map((e) => e.manilaDate)).toEqual(['2026-12-20']);
      expect(volRes.events[0].youServe).toBe(true);
    }

    // 2b. Rostered volunteer on a later occurrence (Dec 27) still sees it even when limitPerSchedule=1
    mockSession.mockResolvedValue(
      makeSession({
        rolesMap: { rosteredViewer: ['global:801:2026-12-27'] },
        access: { campusIds: [1], runsheetCampuses: [], runsheetEditCampuses: [] },
      }),
    );
    const volLaterRes = await listGlobalEvents({ fromDate: '2026-12-20', limitPerSchedule: 1 });
    expect(volLaterRes.ok).toBe(true);
    if (volLaterRes.ok) {
      expect(volLaterRes.events.map((e) => e.manilaDate)).toEqual(['2026-12-27']);
      expect(volLaterRes.events[0].youServe).toBe(true);
    }

    // 3. Roster lookup failure denies volunteer
    mockSession.mockResolvedValue(
      makeSession({
        rolesMap: { rosteredViewer: ['global:801:2026-12-20'] },
        rosterLookupFailed: true,
        access: { campusIds: [1], runsheetCampuses: [], runsheetEditCampuses: [] },
      }),
    );
    const failedRes = await listGlobalEvents({ fromDate: '2026-12-20' });
    expect(failedRes).toMatchObject({ ok: false, code: 'forbidden' });

    // 4. Campus-only viewer is refused
    mockSession.mockResolvedValue(
      makeSession({
        rolesMap: { viewer: ['20001'] },
        access: { campusIds: [1], runsheetCampuses: ['MNL'], runsheetEditCampuses: [] },
      }),
    );
    const viewerRes = await listGlobalEvents({ fromDate: '2026-12-20' });
    expect(viewerRes).toMatchObject({ ok: false, code: 'forbidden' });

    // 5. Unauthenticated, invalid inputs, effectiveStartDate, date-only DTSTART, and Rock error
    mockSession.mockRejectedValueOnce(new Error('No session'));
    expect(await listGlobalEvents()).toMatchObject({ ok: false, code: 'unauthorized' });

    mockSession.mockResolvedValue(makeSession());
    expect(await listGlobalEvents({ fromDate: 'not-a-date' })).toMatchObject({ ok: false, code: 'validation' });
    expect(await listGlobalEvents({ limitPerSchedule: -1 })).toMatchObject({ ok: false, code: 'validation' });

    // EffectiveStartDate + date-only DTSTART + title-matched manually-created runsheet
    const DATE_ONLY_ICAL = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20261220\r\nRRULE:FREQ=WEEKLY;COUNT=2\r\nEND:VEVENT\r\nEND:VCALENDAR';
    mockRockGet.mockImplementation((async (path: string, params?: Record<string, unknown>) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') {
        return [
          {
            Id: 801,
            Name: 'Global Prayer Night',
            CategoryId: 644,
            IsActive: true,
            iCalendarContent: DATE_ONLY_ICAL,
            WeeklyTimeOfDay: '18:00:00',
            EffectiveStartDate: '2026-12-25T00:00:00',
          },
        ];
      }
      if (path === '/ContentChannels') {
        const filter = String(params?.$filter || '');
        if (filter.includes("Name eq 'Global Prayer Night // December 27, 2026 // 6PM'")) {
          return [
            {
              Id: 778,
              Name: 'Global Prayer Night // December 27, 2026 // 6PM',
              Guid: '44444444-4444-4444-8444-444444444444',
              Description: 'Created by Manual Creator',
            },
          ];
        }
        return [];
      }
      return [];
    }) as never);
    const effRes = await listGlobalEvents({ fromDate: '2026-12-20' });
    expect(effRes.ok).toBe(true);
    if (effRes.ok) {
      // Dec 20 is before EffectiveStartDate (Dec 25), so only Dec 27 is returned, at 6PM (not 12AM), linked to 778.
      expect(effRes.events).toHaveLength(1);
      expect(effRes.events[0]).toMatchObject({
        manilaDate: '2026-12-27',
        manilaTimeLabel: '6PM',
        runsheetId: 778,
        createdBy: 'Manual Creator',
      });
    }

    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockRockGet.mockRejectedValueOnce(new Error('Rock 500'));
    expect(await listGlobalEvents({ fromDate: '2026-12-20' })).toMatchObject({ ok: false, code: 'rock-error' });
  });

  it('enforces direct channel load (requireV3ChannelViewAccess) and edit gate (assertRunsheetEditAccess)', async () => {
    const guidDec20 = globalRunsheetGuid(801, '2026-12-20');
    const guidDec27 = globalRunsheetGuid(801, '2026-12-27');

    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/ContentChannels/500') {
        return {
          Id: 500,
          Name: 'Global Prayer Night // December 20, 2026 // 6PM',
          Guid: guidDec20,
          ContentChannelTypeId: 13,
        };
      }
      if (path === '/ContentChannels/501') {
        return {
          Id: 501,
          Name: 'Global Prayer Night // December 27, 2026 // 6PM',
          Guid: guidDec27,
          ContentChannelTypeId: 13,
        };
      }
      if (path === '/ContentChannels/502') {
        return {
          Id: 502,
          Name: 'Global Prayer Night // December 20, 2026 // 6PM',
          Guid: '55555555-5555-4555-8555-555555555555', // non-deterministic Rock Guid
          ContentChannelTypeId: 13,
        };
      }
      if (path === '/ContentChannels/503') {
        return {
          Id: 503,
          Name: 'Global Prayer Night // December 27, 2026 // 6PM',
          Guid: '66666666-6666-4666-8666-666666666666', // non-deterministic Rock Guid, wrong date
          ContentChannelTypeId: 13,
        };
      }
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      if (path === '/ContentChannels/600') {
        return {
          Id: 600,
          Name: 'MNL Crowne // December 20, 2026 // 6PM',
          Guid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          ContentChannelTypeId: 13,
        };
      }
      return [];
    }) as never);

    // Rostered Global volunteer on Dec 20:
    const rosteredSession = makeSession({
      rolesMap: { rosteredViewer: ['global:801:2026-12-20'] },
      access: { campusIds: [1], runsheetCampuses: [], runsheetEditCampuses: [] },
    });
    mockSession.mockResolvedValue(rosteredSession);

    // Can view their exact Global runsheet (500), view-only
    const allow500 = await requireV3ChannelViewAccess(500);
    expect(allow500).toMatchObject({ allowed: true, canEdit: false });

    // Random Rock Guid falls back to live Global schedule title matching: Dec 20 allowed, Dec 27 denied.
    expect(await requireV3ChannelViewAccess(502)).toMatchObject({ allowed: true, canEdit: false });
    expect(await requireV3ChannelViewAccess(503)).toMatchObject({ allowed: false, notFound: true });

    // Cannot view another Global date (501)
    const deny501 = await requireV3ChannelViewAccess(501);
    expect(deny501).toMatchObject({ allowed: false, notFound: true });

    // Cannot view a campus runsheet (600)
    const deny600 = await requireV3ChannelViewAccess(600);
    expect(deny600).toMatchObject({ allowed: false, notFound: true });

    // Cannot edit Global runsheet (500)
    const denyEdit = await assertRunsheetEditAccess(rosteredSession, 500);
    expect(denyEdit.allowed).toBe(false);

    // Roster lookup failure denies even channel 500
    mockSession.mockResolvedValue(
      makeSession({
        rolesMap: { rosteredViewer: ['global:801:2026-12-20'] },
        rosterLookupFailed: true,
        access: { campusIds: [1], runsheetCampuses: [], runsheetEditCampuses: [] },
      }),
    );
    const denyFailed = await requireV3ChannelViewAccess(500);
    expect(denyFailed).toMatchObject({ allowed: false, notFound: true });

    // MNL editor can view AND edit Global channel 500
    const editorSession = makeSession();
    mockSession.mockResolvedValue(editorSession);
    expect(await requireV3ChannelViewAccess(500)).toMatchObject({ allowed: true, canEdit: true });
    expect(await assertRunsheetEditAccess(editorSession, 500)).toMatchObject({ allowed: true });

    // Group 46 Global Staff (without ALL) and ALL-tier view-only can view Global channel 500, view-only
    for (const viewOnlySession of [
      makeSession({ rolesMap: { viewer: ['46'] }, access: { runsheetCampuses: [], runsheetEditCampuses: [] } }),
      makeSession({ rolesMap: { viewer: ['103375'] }, access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: [] } }),
    ]) {
      mockSession.mockResolvedValue(viewOnlySession);
      expect(await requireV3ChannelViewAccess(500)).toMatchObject({ allowed: true, canEdit: false });
      expect(await assertRunsheetEditAccess(viewOnlySession, 500)).toMatchObject({ allowed: false });
    }

    // A campus viewer may load Global channel 500, view-only (543 C1)
    const campusViewerSession = makeSession({ rolesMap: { viewer: ['20001'] }, access: { campusIds: [1], runsheetCampuses: ['MNL'], runsheetEditCampuses: [] } });
    mockSession.mockResolvedValue(campusViewerSession);
    expect(await requireV3ChannelViewAccess(500)).toMatchObject({ allowed: true, canEdit: false });
    expect(await assertRunsheetEditAccess(campusViewerSession, 500)).toMatchObject({ allowed: false });

    // Grow-only editor and unprivileged user are denied direct load on Global channel 500
    for (const deniedSession of [
      makeSession({ rolesMap: { growEditor: ['19108'] }, access: { campusIds: [1], runsheetCampuses: [], runsheetEditCampuses: [] } }),
      makeSession({ rolesMap: {}, access: { campusIds: [], runsheetCampuses: [], runsheetEditCampuses: [] } }),
    ]) {
      mockSession.mockResolvedValue(deniedSession);
      expect(await requireV3ChannelViewAccess(500)).toMatchObject({ allowed: false });
      expect(await assertRunsheetEditAccess(deniedSession, 500)).toMatchObject({ allowed: false });
    }
  });

  it('treats a channel with an active fill token as not created, for list rows and direct loads', async () => {
    const guidDec20 = globalRunsheetGuid(801, '2026-12-20');
    let foreignId: number | null = 424242;
    const channel = () => ({
      Id: 700,
      Name: 'Global Prayer Night // December 20, 2026 // 6PM',
      Guid: guidDec20,
      Description: 'Created by Rico Tiongson',
      ForeignId: foreignId,
      ContentChannelTypeId: 13,
    });
    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      if (path === '/ContentChannels') return [channel()];
      if (path === '/ContentChannels/700') return channel();
      return [];
    }) as never);

    const editor = makeSession();
    const rostered = makeSession({
      rolesMap: { rosteredViewer: ['global:801:2026-12-20'] },
      access: { campusIds: [1], runsheetCampuses: [], runsheetEditCampuses: [] },
    });
    const staff = makeSession({ rolesMap: { viewer: ['46'] }, access: { runsheetCampuses: [], runsheetEditCampuses: [] } });

    // While filling: the list select asks for ForeignId and the row reads as not created.
    for (const session of [editor, rostered, staff]) {
      mockSession.mockResolvedValue(session);
      const listed = await listGlobalEvents({ fromDate: '2026-12-20' });
      expect(listed.ok).toBe(true);
      if (!listed.ok) continue;
      const dec20 = listed.events.find((e) => e.manilaDate === '2026-12-20');
      expect(dec20).toMatchObject({ runsheetId: null, runsheetTitle: null, createdBy: null });
    }
    mockSession.mockResolvedValue(editor);
    const editorList = await listGlobalEvents({ fromDate: '2026-12-20' });
    expect(editorList).toMatchObject({ ok: true, canCreate: true });
    expect(mockRockGet).toHaveBeenCalledWith(
      '/ContentChannels',
      expect.objectContaining({ $select: expect.stringContaining('ForeignId') }),
      true,
    );

    // Direct loads are denied as not found for everyone who could otherwise view it.
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    for (const session of [editor, rostered, staff]) {
      mockSession.mockResolvedValue(session);
      expect(await requireV3ChannelViewAccess(700)).toMatchObject({ allowed: false, notFound: true });
    }

    // Once the token clears the same channel lists and loads normally.
    foreignId = null;
    mockSession.mockResolvedValue(editor);
    const cleared = await listGlobalEvents({ fromDate: '2026-12-20' });
    expect(cleared.ok && cleared.events.find((e) => e.manilaDate === '2026-12-20')).toMatchObject({
      runsheetId: 700,
      createdBy: 'Rico Tiongson',
    });
    expect(await requireV3ChannelViewAccess(700)).toMatchObject({ allowed: true, canEdit: true });
  });
});

describe('listGlobalEvents youServeRole', () => {
  const volunteer = () =>
    makeSession({
      rolesMap: { rosteredViewer: ['global:801:2026-12-20'] },
      access: { campusIds: [1], runsheetCampuses: [], runsheetEditCampuses: [] },
    });

  const attendance = (id: number, occurrenceId: number) => ({
    Id: id,
    OccurrenceId: occurrenceId,
    PersonAliasId: 5001,
    RSVP: null,
    ScheduledToAttend: true,
    StartDateTime: '2026-12-20T18:00:00',
  });

  function mockRock(opts: { failAttendances?: boolean } = {}) {
    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      if (path === '/PersonAlias') return [{ Id: 5001, PersonId: 101 }];
      if (path === '/Attendances') {
        if (opts.failAttendances) throw new Error('Rock 500');
        return [attendance(1, 60), attendance(2, 61)];
      }
      if (path === '/AttendanceOccurrences') {
        return [
          { Id: 60, GroupId: 70, LocationId: 80, ScheduleId: 801, OccurrenceDate: '2026-12-20' },
          // Another day of the same schedule, in a different role: not what the viewer is rostered on here.
          { Id: 61, GroupId: 70, LocationId: 81, ScheduleId: 801, OccurrenceDate: '2026-12-27' },
        ];
      }
      if (path === '/Groups') return [{ Id: 70, Name: 'Prayer', GroupTypeId: 9, CampusId: 1 }];
      if (path === '/Locations') {
        return [
          { Id: 80, Name: 'Prayer Team', ParentLocationId: null },
          { Id: 81, Name: 'Usher', ParentLocationId: null },
        ];
      }
      return [];
    }) as never);
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('names the rostered role beside youServe for that schedule and Manila date only', async () => {
    mockRock();
    mockSession.mockResolvedValue(volunteer());
    const res = await listGlobalEvents({ fromDate: '2026-12-20' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.events).toHaveLength(1);
    expect(res.events[0]).toMatchObject({ manilaDate: '2026-12-20', youServe: true, youServeRole: 'Prayer Team' });
  });

  it('keeps youServe and leaves the role off when the role lookup fails', async () => {
    mockRock({ failAttendances: true });
    mockSession.mockResolvedValue(volunteer());
    const res = await listGlobalEvents({ fromDate: '2026-12-20' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.events[0].youServe).toBe(true);
    expect(res.events[0]).not.toHaveProperty('youServeRole');
  });

  it('reads no roster for a person who is not rostered on any Global occurrence', async () => {
    mockRock();
    mockSession.mockResolvedValue(makeSession());
    const res = await listGlobalEvents({ fromDate: '2026-12-20' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.events.every((e) => e.youServe === false && !('youServeRole' in e))).toBe(true);
    expect(mockRockGet.mock.calls.map(([path]) => path)).not.toContain('/PersonAlias');
  });
});

describe('Global title fallback with duplicate name, Manila date and start time', () => {
  const SCHEDULES = [
    { Id: 801, Name: 'Global Prayer Night', CategoryId: 644, IsActive: true, iCalendarContent: PRAYER_ICAL, WeeklyTimeOfDay: '18:00:00' },
    { Id: 802, Name: 'Global Prayer Night', CategoryId: 644, IsActive: true, iCalendarContent: PRAYER_ICAL, WeeklyTimeOfDay: '18:00:00' },
  ];
  const TITLE = 'Global Prayer Night // December 20, 2026 // 6PM';

  beforeEach(() => {
    jest.clearAllMocks();
    mockSession.mockResolvedValue(makeSession());
  });

  function mockRock(channels: Array<Record<string, unknown>>) {
    mockRockGet.mockImplementation((async (path: string, params?: Record<string, unknown>) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return SCHEDULES;
      if (path === '/ContentChannels') {
        const filter = String(params?.$filter || '');
        const guids = [...filter.matchAll(/guid'([^']+)'/gi)].map((m) => m[1].toLowerCase());
        if (guids.length) return channels.filter((c) => guids.includes(String(c.Guid).toLowerCase()));
        if (filter.includes("Name eq '")) return channels.filter((c) => filter.includes(`Name eq '${c.Name}'`));
      }
      return [];
    }) as never);
  }

  it('create never returns the other schedule\'s channel found only by title, and refuses without a write', async () => {
    mockRock([{ Id: 900, Name: TITLE, Guid: globalRunsheetGuid(801, '2026-12-20'), Description: 'Created by First Editor', ForeignId: null }]);

    const res = await createGlobalRunsheet({ scheduleId: 802, date: '2026-12-20', startFrom: { kind: 'empty' } });

    expect(res).toMatchObject({ ok: false, code: 'validation', error: expect.stringContaining('same name and time') });
    expect(mockRockPost).not.toHaveBeenCalled();
  });

  it('create still returns already-created for the schedule whose own Guid channel exists', async () => {
    mockRock([{ Id: 900, Name: TITLE, Guid: globalRunsheetGuid(801, '2026-12-20'), Description: 'Created by First Editor', ForeignId: null }]);

    const res = await createGlobalRunsheet({ scheduleId: 801, date: '2026-12-20', startFrom: { kind: 'empty' } });

    expect(res).toMatchObject({ ok: true, status: 'already-created', channelId: 900, createdBy: 'First Editor' });
    expect(mockRockPost).not.toHaveBeenCalled();
  });

  it('list links each occurrence only to its own Guid channel and never aliases by title', async () => {
    mockRock([{ Id: 900, Name: TITLE, Guid: globalRunsheetGuid(801, '2026-12-20'), Description: 'Created by First Editor', ForeignId: null }]);

    const listed = await listGlobalEvents({ fromDate: '2026-12-20', limitPerSchedule: 1 });

    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    const byId = (id: number) => listed.events.find((e) => e.scheduleId === id && e.manilaDate === '2026-12-20');
    expect(byId(801)).toMatchObject({ runsheetId: 900, createdBy: 'First Editor' });
    expect(byId(802)).toMatchObject({ runsheetId: null, runsheetTitle: null, createdBy: null });
  });

  it('list does not link a Guid-less title match when two schedules share the title', async () => {
    mockRock([{ Id: 901, Name: TITLE, Guid: '33333333-3333-4333-8333-333333333333', Description: 'Created by Manual Creator', ForeignId: null }]);

    const listed = await listGlobalEvents({ fromDate: '2026-12-20', limitPerSchedule: 1 });

    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    for (const e of listed.events.filter((ev) => ev.manilaDate === '2026-12-20')) {
      expect(e.runsheetId).toBeNull();
    }
  });
});

describe('createGlobalRunsheet for a caller in the read lane', () => {
  const TITLE = 'Global Prayer Night // December 20, 2026 // 6PM';
  const GUID = globalRunsheetGuid(801, '2026-12-20');

  beforeEach(() => {
    jest.clearAllMocks();
    mockSession.mockResolvedValue(makeSession());
    mockRockGet.mockImplementation((async (path: string, params?: Record<string, unknown>) => {
      if (path === '/Categories') return CATEGORIES;
      if (path === '/Schedules') return GLOBAL_SCHEDULES;
      if (path === '/ContentChannels' && String(params?.$filter).includes(`guid'${GUID}'`)) {
        return [{ Id: 900, Name: TITLE, Guid: GUID, Description: 'Created by First Editor', ForeignId: null }];
      }
      return [];
    }) as never);
  });

  it('refuses before it looks for the existing runsheet, and writes nothing', async () => {
    const res = await runAsCaller({ personId: 101, personIds: [101] } as CallerSession, () =>
      createGlobalRunsheet({ scheduleId: 801, date: '2026-12-20', startFrom: { kind: 'empty' } }),
    );

    expect(res).toEqual({ ok: false, code: 'forbidden', error: 'Rock writes are not available on this path.' });
    const channelLookups = mockRockGet.mock.calls.filter(([path]) => path === '/ContentChannels');
    expect(channelLookups).toEqual([]);
    expect(mockRockPost).not.toHaveBeenCalled();
    expect(mockRockPatch).not.toHaveBeenCalled();
    expect(mockRockDelete).not.toHaveBeenCalled();
    expect(mockBulkSave).not.toHaveBeenCalled();
  });
});
