import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { fakeDataCache } from './__fixtures__/fakeDataCache';
import {
  editorSession,
  MNL_CHANNEL,
  seedRunsheets,
  unconfigureStore,
  viewerSession,
} from './__fixtures__/fakeRock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('./__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('./__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
jest.mock('@/server-actions/internal/rockPreacherNotesAttribute', () => ({ getPreacherNotesAttributeValue: jest.fn() }));
jest.mock('@/server-actions/v3/internal/rosterCache', () => ({ readSharedRosterAssignments: jest.fn() }));
// A preview deployment: roster links must point at preview Rock, not production.
jest.mock('@/constants/server', () => ({
  ...jest.requireActual<any>('@/constants/server'),
  ROCK_API_URL: 'https://rock-preview.favor.church/api',
}));

const mockSession = jest.mocked(getRockSession);
const originalEnv = { ...process.env };
const originalFetch = global.fetch;

beforeEach(() => {
  jest.clearAllMocks();
  fakeDataCache.reset();
  seedRunsheets();
  unconfigureStore();
  mockSession.mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
});

import { toServicePlanExport } from '@/lib/v3/plan/exportPayload';
import { ATTRIBUTES, fakeRock } from './__fixtures__/fakeRock';
import { getPreacherNotesAttributeValue } from '@/server-actions/internal/rockPreacherNotesAttribute';
import { readSharedRosterAssignments } from '@/server-actions/v3/internal/rosterCache';
import { getServicePlan } from './getServicePlan';

const mockNotes = jest.mocked(getPreacherNotesAttributeValue);
const mockRoster = jest.mocked(readSharedRosterAssignments);
const NOTES = [{ name: 'Secret sermon.pdf', path: 'BinaryFile/0b9c3f5e-0000-4000-8000-0000000000aa' }];

beforeEach(() => {
  mockNotes.mockResolvedValue(NOTES);
  mockRoster.mockResolvedValue({
    success: true,
    rockManaged: true,
    linked: true,
    scheduleId: 565,
    isoDate: '2026-08-16',
    roles: [{ roleTitle: 'Roster: Service Director', groupId: 19100, locationIds: [475], people: [{ personId: 1, name: 'Dee Director' }] }],
  });
});

describe('getServicePlan', () => {
  it('returns the plan with planned times from the service start', async () => {
    const result = await getServicePlan(MNL_CHANNEL);
    if (!result.success) throw new Error(result.error);

    // 10AM service: the runsheet starts an hour earlier, at 9:00.
    expect(result.plan.serviceStartMinutes).toBe(9 * 60);
    expect(result.plan.activities.map((a) => [a.id, a.plannedStartMinutes, a.plannedEndMinutes])).toEqual([
      [1, 540, 545],
      [2, 545, 565],
      [3, 565, 600],
    ]);
    expect(result.plan.plannedEndMinutes).toBe(600);
    expect(result.plan.activities[1]).toMatchObject({
      songItemId: 555,
      people: [{ key: 'PLATFORM', names: ['Jo Leader'] }],
      fields: expect.objectContaining({ ACTIVITYTITLE: '<p>Worship</p>', DURATION: '20', SONGITEMID: '555' }),
    });
    expect(result.plan.keyRoles.find((r) => r.role === 'Service Director')).toEqual({
      role: 'Service Director',
      state: 'linked',
      value: 'Dee Director',
      people: [{ personId: 1, name: 'Dee Director' }],
      rosterUrl: 'https://rock-preview.favor.church/GroupScheduler/19100?ScheduleIds=565&LocationIds=475',
    });
    expect(result.plan.rosterUrl).toBe('https://rock-preview.favor.church/GroupScheduler/19100?ScheduleIds=565');
  });

  it('keeps Rock links out of the export', async () => {
    const result = await getServicePlan(MNL_CHANNEL);
    if (!result.success) throw new Error(result.error);
    expect(JSON.stringify(toServicePlanExport(result.plan))).not.toContain('GroupScheduler');
  });

  it('includes preacher notes for an editor of the runsheet', async () => {
    const result = await getServicePlan(MNL_CHANNEL);
    if (!result.success) throw new Error(result.error);
    expect(result.plan.canEdit).toBe(true);
    expect(result.plan.preacherNotes).toEqual(NOTES);
  });

  it('never gives a viewer (or an editor) a PreacherNotes item attribute in activities or the export', async () => {
    ATTRIBUTES.push({ Id: 9901, Key: 'PreacherNotes', Name: 'Preacher Notes', FieldTypeId: 1 }, { Id: 9902, Key: 'STAGE', Name: 'Stage', FieldTypeId: 1 });
    try {
      fakeRock.setValue(3, 'PreacherNotes', '<p>Restricted sermon text</p>');
      fakeRock.setValue(3, 'STAGE', '<p>Visible stage note</p>');
      for (const session of [viewerSession(), editorSession('MNL')]) {
        mockSession.mockResolvedValue(session);
        const result = await getServicePlan(MNL_CHANNEL);
        if (!result.success) throw new Error(result.error);

        expect(result.plan.activities.length).toBe(3);
        // Positive control: an unrestricted attribute set the same way does reach the plan.
        expect(result.plan.activities[2].fields.STAGE).toBe('<p>Visible stage note</p>');
        expect(JSON.stringify(result.plan)).not.toContain('Restricted sermon text');
        expect(result.plan.columns.map((c) => c.key)).not.toContain('PreacherNotes');
        expect(JSON.stringify(toServicePlanExport(result.plan))).not.toContain('Restricted sermon text');
      }
    } finally {
      ATTRIBUTES.splice(-2, 2);
    }
  });

  it("gives a row's link to the day's other services to an editor only, and never to the export", async () => {
    const editors = await getServicePlan(MNL_CHANNEL);
    if (!editors.success) throw new Error(editors.error);
    expect(editors.plan.activities[0].siblingKey).toBe('sib-1');
    expect(editors.plan.activities[0].fields).not.toHaveProperty('SIBLINGKEY');
    expect(JSON.stringify(toServicePlanExport(editors.plan))).not.toMatch(/sib-1|siblingKey/);

    mockSession.mockResolvedValue(viewerSession());
    const viewers = await getServicePlan(MNL_CHANNEL);
    if (!viewers.success) throw new Error(viewers.error);
    expect(JSON.stringify(viewers.plan)).not.toMatch(/sib-1|siblingKey/);
  });

  it('marks music with no song picked for an editor only, and never in the export (issue 499)', async () => {
    fakeRock.setValue(2, 'SONGITEMID', '0');
    const editors = await getServicePlan(MNL_CHANNEL);
    if (!editors.success) throw new Error(editors.error);
    expect(editors.plan.activities.map((a) => a.unpickedMusic)).toEqual([undefined, true, undefined]);
    expect(editors.plan.activities[1]).toMatchObject({ songItemId: null, fields: { SONGITEMID: '' } });
    expect(JSON.stringify(toServicePlanExport(editors.plan))).not.toContain('unpickedMusic');

    mockSession.mockResolvedValue(viewerSession());
    const viewers = await getServicePlan(MNL_CHANNEL);
    if (!viewers.success) throw new Error(viewers.error);
    expect(JSON.stringify(viewers.plan)).not.toContain('unpickedMusic');
  });

  it('says that it is incomplete when the preacher notes could not be read', async () => {
    mockNotes.mockRejectedValue(new Error('down'));
    const result = await getServicePlan(MNL_CHANNEL);
    expect(result.success && result.plan.readIncomplete).toBe(true);
    mockNotes.mockResolvedValue(NOTES);
    const whole = await getServicePlan(MNL_CHANNEL);
    expect(whole.success && 'readIncomplete' in whole.plan).toBe(false);
  });

  it('omits preacher notes for a viewer and never reads them', async () => {
    mockSession.mockResolvedValue(viewerSession());

    const result = await getServicePlan(MNL_CHANNEL);
    if (!result.success) throw new Error(result.error);

    expect(result.plan.canEdit).toBe(false);
    expect('preacherNotes' in result.plan).toBe(false);
    expect(JSON.stringify(result.plan)).not.toContain('Secret sermon');
    expect(mockNotes).not.toHaveBeenCalled();
  });

  it('never puts preacher notes in the export payload, even for an editor', async () => {
    const result = await getServicePlan(MNL_CHANNEL);
    if (!result.success) throw new Error(result.error);

    const exported = toServicePlanExport(result.plan);
    expect('preacherNotes' in exported).toBe(false);
    expect(JSON.stringify(exported)).not.toContain('Secret sermon');
    expect(JSON.stringify(exported)).not.toContain('BinaryFile/');
  });

  it('marks key roles unavailable when the Rock roster cannot be read', async () => {
    mockRoster.mockResolvedValue({ success: false, rockManaged: true, linked: false, scheduleId: null, isoDate: null, roles: [], error: 'x' });
    const result = await getServicePlan(MNL_CHANNEL);
    if (!result.success) throw new Error(result.error);
    expect(new Set(result.plan.keyRoles.map((r) => r.state))).toEqual(new Set(['unavailable']));
  });

  it('denies a runsheet outside the caller\'s campus as not found', async () => {
    mockSession.mockResolvedValue(editorSession('BNE'));
    const result = await getServicePlan(MNL_CHANNEL);
    expect(result).toMatchObject({ success: false, notFound: true });
    expect(mockNotes).not.toHaveBeenCalled();
  });
});
