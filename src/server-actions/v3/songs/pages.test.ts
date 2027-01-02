/**
 * The page, title check and page usage actions: who is answered, and with what. How the shared entry is kept and
 * what it costs Rock is in sharedSongs.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { SignedOutError } from '@/lib/signedOut';
import { editorOf, viewerOf } from '@/lib/v3/services/testSessions';
import { rockGetPublic } from '@/server-actions/internal/rockFetch';
import { fakeDataCache } from '@/server-actions/v3/plan/__fixtures__/fakeDataCache';
import { checkSongTitle } from './checkSongTitle';
import { readArtistsPage } from './readArtistsPage';
import { readSongsPage } from './readSongsPage';
import { readPageUsage } from './readSongUsage';

jest.mock('next/cache', () => jest.requireActual<typeof import('@/server-actions/v3/plan/__fixtures__/fakeDataCache')>('@/server-actions/v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn(), rockGetPublic: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));

const session = jest.mocked(getRockSession);
const rock = jest.mocked(rockGetPublic);

const song = (Id: number, Title: string, Status = 2) => ({ Id, Title, Status, Content: `**Key:** G\n---\n## Verse 1\nLyric of ${Id}` });
const SONGS = [song(1, 'Harbor Light'), song(2, 'Harbor Light (Live)'), song(3, 'Put Away', 1)];
const ROWS = [{ Id: 100, ContentChannelId: 5000, Order: 1, Title: 'Worship' }];

beforeEach(() => {
  jest.resetAllMocks();
  fakeDataCache.reset();
  session.mockResolvedValue(editorOf('MNL') as never);
  rock.mockImplementation((async (path: string, params: Record<string, string>) => {
    if (path === '/Attributes') return [{ Id: 10302, Key: 'SONGITEMID' }];
    if (path === '/AttributeValues') return [{ AttributeId: 10302, EntityId: 100, Value: '1' }];
    if (path === '/ContentChannels') return [{ Id: 5000, Name: 'MNL Crowne // December 6, 2020 // 9AM' }];
    return params.$filter === 'ContentChannelId eq 18' ? SONGS : ROWS;
  }) as never);
});

afterEach(() => {
  jest.restoreAllMocks();
});

const FAILED = { ok: false, error: 'Could not load songs from Rock. Try again.' };
const ACTIONS = {
  readSongsPage: () => readSongsPage({ sort: 'last' }),
  checkSongTitle: () => checkSongTitle('Harbor Light'),
  readPageUsage: () => readPageUsage([1]),
  readArtistsPage: () => readArtistsPage({ page: 1 }),
};

describe.each(Object.entries(ACTIONS))('%s', (_name, act) => {
  it.each([
    ['a signed-out person', () => session.mockRejectedValue(new SignedOutError())],
    ['a person with no role', () => session.mockResolvedValue({ rolesMap: {} } as never)],
  ])('refuses %s without reading Rock, also when the list is cached', async (_who, as) => {
    expect((await act()).ok).toBe(true);
    rock.mockClear();
    as();
    expect((await act()).ok).toBe(false);
    expect(rock).not.toHaveBeenCalled();
  });

  it('answers an error when Rock cannot be read, and reads again the next time', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const working = rock.getMockImplementation()!;
    rock.mockRejectedValue(new Error('Rock API error: 500'));
    expect(await act()).toEqual(FAILED);
    rock.mockImplementation(working);
    expect((await act()).ok).toBe(true);
  });
});

describe('one shared entry, cut to the person asking', () => {
  it('gives an editor archived songs, missing details and double marks', async () => {
    const page = await readSongsPage();
    expect(page).toMatchObject({ ok: true, canEdit: true, total: 2, songCount: 2, songs: [{ id: 1, double: true }, { id: 2, double: true }] });
    expect(await readSongsPage({ archived: true })).toMatchObject({ total: 1, songs: [{ id: 3 }] });
    expect(page.ok && page.songs[0].missing).toContain('BPM');
  });

  it('gives a reader none of them, also after an editor filled the cache and when the request asks', async () => {
    await readSongsPage();
    session.mockResolvedValue(viewerOf('MNL') as never);
    for (const query of [{}, { archived: true }, { missing: 'BPM' as const }]) {
      const page = await readSongsPage(query);
      expect(page).toMatchObject({ ok: true, canEdit: false, total: 2, songCount: 2, facets: { missing: { BPM: 0 } } });
      const text = JSON.stringify(page);
      expect(text).not.toContain('Put Away');
      expect(text).not.toContain('Lyric of');
      expect(text).not.toMatch(/"(missing|double)":(true|\[)/);
    }
    expect(await readSongsPage({ find: 'put away' })).toMatchObject({ total: 0, songs: [] });
  });

  it('keeps nothing in the cache that depends on who asked', async () => {
    const kept = () =>
      [...fakeDataCache.entries.values()].map((entry) => JSON.parse(entry.json)).flatMap((entry) => (entry.value ? [entry.value] : []));
    await readSongsPage({ sort: 'last' });
    const byEditor = kept();
    fakeDataCache.entries.clear();
    session.mockResolvedValue(viewerOf('MNL') as never);
    await readSongsPage({ sort: 'last' });
    expect(byEditor).toHaveLength(2);
    expect(kept()).toEqual(byEditor);
  });

  it('says a title is taken to an editor, never by an archived song, and answers no reader', async () => {
    expect(await checkSongTitle('harbor light')).toEqual({ ok: true, twin: { id: 1, title: 'Harbor Light', key: 'G' } });
    expect(await checkSongTitle('Put Away')).toEqual({ ok: true });
    session.mockResolvedValue(viewerOf('MNL') as never);
    expect(await checkSongTitle('Harbor Light')).toEqual({ ok: false, error: 'Only runsheet editors can change songs.' });
  });
});

describe('usage with a page', () => {
  it('comes with the rows when the list is sorted by it', async () => {
    const page = await readSongsPage({ sort: 'most' });
    expect(page).toMatchObject({ sort: 'most', songs: [{ id: 1 }, { id: 2 }], usage: { 1: { sung: 1, coming: 0 } } });
    expect(page).not.toHaveProperty('usageFailed');
  });

  it('is not read for A to Z or for newest', async () => {
    for (const sort of ['az', 'new'] as const) expect(await readSongsPage({ sort })).not.toHaveProperty('usage');
    expect(rock.mock.calls.map((call) => call[0])).toEqual(['/ContentChannelItems']);
  });

  it('leaves the list A to Z and says so when it cannot be read', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const working = rock.getMockImplementation()!;
    rock.mockImplementation((async (path: string, params: Record<string, string>) => {
      if (path === '/AttributeValues') throw new Error('Rock API error: 500');
      return working(path, params);
    }) as never);
    const page = await readSongsPage({ sort: 'most' });
    expect(page).toMatchObject({ ok: true, sort: 'az', usageFailed: true, songs: [{ id: 1 }, { id: 2 }] });
    expect(page).not.toHaveProperty('usage');
  });

  it('orders the songs of each artist, and without it the artists still come', async () => {
    expect(await readArtistsPage()).toMatchObject({
      ok: true,
      artists: [{ name: null, songs: 2, recent: ['Harbor Light', 'Harbor Light (Live)'], last: { date: '2020-12-06', campus: 'MNL' } }],
      letters: [],
    });
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    fakeDataCache.reset();
    const working = rock.getMockImplementation()!;
    rock.mockImplementation((async (path: string, params: Record<string, string>) => {
      if (path === '/AttributeValues') throw new Error('Rock API error: 500');
      return working(path, params);
    }) as never);
    const page = await readArtistsPage();
    expect(page).toMatchObject({ ok: true, usageFailed: true, artists: [{ songs: 2 }] });
    expect(JSON.stringify(page)).not.toContain('last');
  });

  it('is given for the songs of a page, and for nothing else', async () => {
    expect(await readPageUsage([1, 2])).toMatchObject({ ok: true, usage: { 1: { sung: 1 } } });
    expect(await readPageUsage([2])).toEqual({ ok: true, usage: {} });
  });

  it.each([[[]], [[0, -1, 1.5]], [undefined], ['1'], [{ length: 1 }]])('reads nothing for the ids %p', async (ids) => {
    expect(await readPageUsage(ids as never)).toEqual({ ok: true, usage: {} });
    expect(rock).not.toHaveBeenCalled();
  });

  it('answers for no more songs than one page holds', async () => {
    const past = [...Array.from({ length: 50 }, (_, i) => 900 + i), 1];
    expect(await readPageUsage(past)).toEqual({ ok: true, usage: {} });
  });
});
