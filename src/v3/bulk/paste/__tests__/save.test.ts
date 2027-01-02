/**
 * Issue 671 on issue 251: what a pasted block writes, saved by the real Save against a fake Rock. All data is made up.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { buildServicePlan } from '@/lib/v3/plan/planModel';
import { fakeDataCache } from '@/server-actions/v3/plan/__fixtures__/fakeDataCache';
import { ATTRIBUTES, configureStore, editorSession, fakeRock, seedRunsheets, unconfigureStore } from '@/server-actions/v3/plan/__fixtures__/fakeRock';
import { saveDraft } from '@/server-actions/v3/plan/saveDraft';
import { loadSharedPlanDetails } from '@/server-actions/v3/internal/sharedPlanSource';
import { applyDraft, createDraft, toSaveInput } from '@/v3/draft/model';
import { planPaste } from '../plan';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: () => false, redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

const SERVICE = 42;
const KEYS = { Id: 7100, Key: 'SONGKEYS', Name: 'Song keys', FieldTypeId: 1 };
const env = { ...process.env };
const fetched = global.fetch;

beforeEach(() => {
  fakeDataCache.reset();
  ATTRIBUTES.push(KEYS);
  seedRunsheets();
  // "Worship" is song 555, whose key is typed in its name.
  fakeRock.setValue(2, 'ACTIVITYTITLE', '<p>Worship (C)</p>');
  configureStore();
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  ATTRIBUTES.splice(ATTRIBUTES.indexOf(KEYS), 1);
  process.env = { ...env };
  global.fetch = fetched;
  unconfigureStore();
  jest.restoreAllMocks();
});

describe('saving a pasted block with songs', () => {
  it('stores the names, the songs and their keys, and holds no title back', async () => {
    const { details } = await loadSharedPlanDetails(SERVICE, true);
    const plan = buildServicePlan({ details, canEdit: true, roster: null });
    const pasted = planPaste(
      {
        v: 1,
        columns: [{ key: 'ACTIVITYTITLE', label: 'Activity', kind: 'title' }],
        // The new name drops the typed key, which the Save would hold back were the new song not stored.
        rows: [{ cells: [{ kind: 'title', title: 'Worship', song: { id: 556, title: 'Made Up', key: 'A#' } }] }],
      },
      {
        rows: plan.activities,
        table: [{ key: 'ACTIVITYTITLE', kind: 'title', label: 'Activity', width: 'team' }],
        at: { row: 1, col: 0 },
        value: () => '',
        deleted: () => false,
        unsaved: () => false,
        songKeys: Boolean(plan.songKeysEnabled),
        holdsKey: () => false,
      },
    );
    const writes = pasted.writes.map(([id, field, value]) => ({ id, field, value }));
    const input = toSaveInput(plan, applyDraft(plan, createDraft(plan, 'paste-1'), { kind: 'cells', writes }))!;
    const result = await saveDraft(input);

    expect(result).toMatchObject({ status: 'saved' });
    expect(fakeRock.value(2, 'SONGITEMID')).toBe('556');
    expect(fakeRock.value(2, 'SONGKEYS')).toBe('Bb');
    expect(fakeRock.value(2, 'ACTIVITYTITLE')).not.toContain('(C)');
  });
});
