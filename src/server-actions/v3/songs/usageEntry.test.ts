/**
 * What the shared usage entry holds: only the rows that link a song. Most rows of a runsheet link none, and with
 * them the entry would grow past what Next stores.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { editorOf } from '@/lib/v3/services/testSessions';
import { rockGetPublic } from '@/server-actions/internal/rockFetch';
import { fakeDataCache } from '@/server-actions/v3/plan/__fixtures__/fakeDataCache';

jest.mock('next/cache', () => jest.requireActual<typeof import('@/server-actions/v3/plan/__fixtures__/fakeDataCache')>('@/server-actions/v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn(), rockGetPublic: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));

const SERVICES = 2000;
const OTHER_ROWS_EACH = 12;

describe('the usage entry', () => {
  it('leaves out the rows that link no song, and stays small', async () => {
    const channels = Array.from({ length: SERVICES }, (_, i) => ({ Id: 5000 + i, Name: 'MNL Crowne // December 6, 2020 // 9AM' }));
    const rows = channels.flatMap((channel, i) => [
      { Id: 100_000 + i, ContentChannelId: channel.Id, Order: 0, Title: 'Worship' },
      ...Array.from({ length: OTHER_ROWS_EACH }, (_, j) => ({
        Id: 200_000 + i * OTHER_ROWS_EACH + j,
        ContentChannelId: channel.Id,
        Order: j + 1,
        Title: 'A made-up activity with no song in it',
      })),
    ]);
    const values = channels.map((_, i) => ({ AttributeId: 10302, EntityId: 100_000 + i, Value: '1' }));
    jest.mocked(getRockSession).mockResolvedValue(editorOf('MNL') as never);
    jest.mocked(rockGetPublic).mockImplementation((async (path: string) => {
      if (path === '/Attributes') return [{ Id: 10302, Key: 'SONGITEMID' }];
      if (path === '/AttributeValues') return values;
      return path === '/ContentChannels' ? channels : rows;
    }) as never);

    // Loaded here, so that without the action this is a failed test and not a file that cannot be loaded.
    const { readPageUsage } = jest.requireActual<Record<string, (ids: number[]) => Promise<unknown>>>('./readSongUsage');
    expect(await readPageUsage([1])).toMatchObject({ ok: true, usage: { 1: { sung: SERVICES } } });

    const kept = fakeDataCache.contents();
    expect(kept).toContain('Worship');
    expect(kept).not.toContain('with no song in it');
    // Under the size that is logged; all the rows together are well over it.
    expect(JSON.stringify(rows).length).toBeGreaterThan(1_500_000);
    expect(kept.length).toBeLessThan(1_500_000);
  });
});
