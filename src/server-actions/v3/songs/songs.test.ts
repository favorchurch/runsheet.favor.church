import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { SignedOutError } from '@/lib/signedOut';
import { editorOf, growEditor, rosteredVolunteer, viewerOf } from '@/lib/v3/services/testSessions';
import { SATURDAY_5PM } from '@/server-actions/v3/services/testRock';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { readLibrary } from './readLibrary';
import { readLibraryWords } from './readLibraryWords';
import { readSong } from './readSong';
import { readSongHistory, readSongUsage } from './readSongUsage';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));

const session = jest.mocked(getRockSession);
const rock = jest.mocked(rockGet);
const grow = jest.mocked(fetchGrowSchedules);

const SONG_FIELD = 10302;
const TITLE_FIELD = 9010;

interface Data {
  songs: Array<Record<string, unknown> & { Id: number }>;
  rows: Array<{ Id: number; ContentChannelId: number; Order: number; Title: string }>;
  values: Array<{ AttributeId: number; EntityId: number; Value: string }>;
  channels: Array<{ Id: number; Name: string }>;
}

const lyrics = Array.from({ length: 24 }, (_, i) => `A made-up line of the song, number ${i}`).join('\n');

const song = (Id: number, over: Record<string, unknown> = {}) => ({
  Id,
  ContentChannelId: 18,
  Title: `A Song With A Fairly Long Title Number ${Id}`,
  Content: `**Artist:** Northfield Collective Choir\n**Key:** G\n**BPM:** 72\n**Time:** 4/4\n**CCLI:** 7104412\n**Themes:** Trust, Thanksgiving\n---\n## Verse 1\n${lyrics}`,
  Status: 2,
  CreatedDateTime: '2025-03-04T10:00:00',
  ModifiedDateTime: '2026-12-01T09:30:00',
  ...over,
});

/** `songCount` songs, and `rowCount` rows spread over `serviceCount` Manila and Brisbane services. */
function library(songCount: number, rowCount: number, serviceCount: number): Data {
  const songs = Array.from({ length: songCount }, (_, i) => song(1000 + i));
  const channels = Array.from({ length: serviceCount }, (_, i) => ({
    Id: 5000 + i,
    Name: `${i % 2 ? 'BNE Sunday' : 'MNL Crowne'} // December ${1 + (i % 28)}, 2026 // 9AM`,
  }));
  const rows = Array.from({ length: rowCount }, (_, i) => ({
    Id: 20000 + i,
    ContentChannelId: 5000 + (i % serviceCount),
    Order: i,
    Title: 'Worship',
  }));
  const values = rows.flatMap((row, i) => [
    { AttributeId: SONG_FIELD, EntityId: row.Id, Value: String(1000 + (i % songCount)) },
    { AttributeId: TITLE_FIELD, EntityId: row.Id, Value: `<p>Song ${i} (G)</p>` },
  ]);
  return { songs, rows, values, channels };
}

let data: Data;

/** Rock as these reads ask it. Any other request fails the test. */
function answer(path: string, params: Record<string, string>): unknown {
  switch (path) {
    case '/Attributes':
      return [{ Id: SONG_FIELD, Key: 'SONGITEMID' }, { Id: TITLE_FIELD, Key: 'ACTIVITYTITLE' }];
    case '/AttributeValues':
      return data.values;
    case '/ContentChannels':
      return data.channels;
    case '/ContentChannelItems':
      return params.$filter === 'ContentChannelId eq 18' ? data.songs : [...data.rows, ...data.songs];
    default:
      throw new Error(`Unexpected Rock read ${path}`);
  }
}

beforeEach(() => {
  jest.resetAllMocks();
  // Sunday 13 December 2026, 10:00 in Manila.
  jest.useFakeTimers({ now: new Date('2026-12-13T02:00:00Z') });
  data = library(3, 6, 4);
  data.songs.push(song(2000, { Title: 'Put Away', Status: 1 }));
  rock.mockImplementation((async (path: string, params: Record<string, string>) => answer(path, params)) as never);
  grow.mockResolvedValue([{ id: 477, name: 'MNL Grow - Basics', iCalendarContent: SATURDAY_5PM, effectiveEndDate: null }]);
  session.mockResolvedValue(editorOf('MNL') as never);
});

afterEach(() => {
  jest.useRealTimers();
});

const ACTIONS = {
  readLibrary: () => readLibrary(),
  readLibraryWords: () => readLibraryWords(),
  readSong: () => readSong(1000),
  readSongUsage: () => readSongUsage(),
  readSongHistory: () => readSongHistory(1000),
};
const EVERY_ACTION = Object.entries(ACTIONS);

const ok = <T extends { ok: boolean }>(result: T) => {
  if (!result.ok) throw new Error(`refused: ${JSON.stringify(result)}`);
  return result as Extract<T, { ok: true }>;
};

describe('who may read', () => {
  it.each(EVERY_ACTION)('%s refuses a signed-out person without reading Rock', async (_name, act) => {
    session.mockRejectedValue(new SignedOutError());
    expect(await act()).toEqual({ ok: false, error: "You're signed out. Sign in again to keep going." });
    expect(rock).not.toHaveBeenCalled();
    expect(grow).not.toHaveBeenCalled();
  });

  it.each(EVERY_ACTION)('%s refuses a person with no role without reading Rock', async (_name, act) => {
    session.mockResolvedValue({ rolesMap: {} } as never);
    expect(await act()).toEqual({ ok: false, error: 'You do not have access to runsheets.' });
    expect(rock).not.toHaveBeenCalled();
    expect(grow).not.toHaveBeenCalled();
  });

  const ALLOWED: Array<[string, unknown, boolean]> = [
    ['a reader', viewerOf('MNL'), false],
    ['a rostered-only person', rosteredVolunteer(['MNL:2026-12-13:09:00:00']), false],
    ['a Grow-only volunteer', { rolesMap: { growViewer: ['477:2026-12-19'] }, access: { runsheetCampuses: ['MNL'] } }, false],
    ['a Grow-only editor', growEditor, true],
    ['an editor', editorOf('MNL'), true],
  ];

  it.each(ALLOWED)('answers every action for %s, with archived songs for editors only', async (_who, who, canEdit) => {
    session.mockResolvedValue(who as never);
    for (const [, act] of EVERY_ACTION) expect((await act()).ok).toBe(true);

    const list = ok(await readLibrary());
    expect(list.canEdit).toBe(canEdit);
    expect(list.songs.map((s) => s.id).includes(2000)).toBe(canEdit);
    expect(list.songs.some((s) => 'missing' in s)).toBe(canEdit);
    expect('2000' in ok(await readLibraryWords()).words).toBe(canEdit);
    // An archived song opens by its id for everyone: a service that used it still shows it.
    expect(ok(await readSong(2000)).song).toMatchObject({ id: 2000, archived: true });
    expect(ok(await readSongHistory(2000)).history.past).toEqual([]);
  });
});

describe('readLibrary', () => {
  it('reads the library once and answers 479 songs in under 200 KB, with no lyrics', async () => {
    data = library(479, 0, 1);
    const result = ok(await readLibrary());

    expect(rock.mock.calls).toEqual([
      ['/ContentChannelItems', expect.objectContaining({ $filter: 'ContentChannelId eq 18' }), undefined, { mustBeList: true }],
    ]);
    expect(result.songs).toHaveLength(479);
    const json = JSON.stringify(result);
    expect(Buffer.byteLength(json)).toBeLessThan(200_000);
    expect(json).not.toContain('made-up line');
  });

  it('marks doubles for an editor and not for a reader', async () => {
    data.songs = [song(1, { Title: 'Unfailing' }), song(2, { Title: 'Unfailing (Live)' })];
    expect(ok(await readLibrary()).songs.map((s) => s.double)).toEqual([true, true]);
    session.mockResolvedValue(viewerOf('MNL') as never);
    expect(ok(await readLibrary()).songs.some((s) => 'double' in s)).toBe(false);
  });

  it('shares one cached read with the words and one song', async () => {
    await readLibrary();
    await readLibraryWords();
    await readSong(1000);
    expect(rock.mock.calls).toHaveLength(3);
    expect(rock.mock.calls[1]).toEqual(rock.mock.calls[0]);
    expect(rock.mock.calls[2]).toEqual(rock.mock.calls[0]);
  });
});

describe('readSong', () => {
  it('gives lyrics in sections and the dates', async () => {
    const { song: page } = ok(await readSong(1000));
    expect(page).toMatchObject({ added: '2025-03-04', changed: '2026-12-01', sections: [{ title: 'Verse 1' }] });
    expect(page.sections[0].content).toContain('number 23');
  });

  it('gives a reader no missing details', async () => {
    session.mockResolvedValue(viewerOf('MNL') as never);
    data.songs.push(song(2001, { Content: '', Status: 1 }));
    expect(ok(await readSong(2001)).song).not.toHaveProperty('missing');
    expect(ok(await readSong(1000)).song).not.toHaveProperty('missing');
  });

  it.each([999999, 0, -1, 1.5, Number.NaN])('answers not found for the song id %s', async (id) => {
    const missing = { ok: false, error: 'This song is not in the library.', notFound: true };
    expect(await readSong(id)).toEqual(missing);
    expect(await readSongHistory(id)).toEqual(missing);
    // An id that cannot name a song is not looked up.
    if (id !== 999999) expect(rock).not.toHaveBeenCalled();
  });

  it('does not take a runsheet row for a song', async () => {
    expect(await readSongHistory(20000)).toMatchObject({ ok: false, notFound: true });
  });
});

describe('usage', () => {
  it('answers the summary and the history of what this reader may see', async () => {
    session.mockResolvedValue(viewerOf('MNL') as never);
    // Song 1000 is in services 5000 (MNL, 1 December) and 5003 (BNE, 4 December).
    expect(ok(await readSongUsage()).usage[1000]).toEqual({ sung: 1, coming: 0, last: { date: '2026-12-01', campus: 'MNL' } });
    expect(ok(await readSongHistory(1000)).history).toMatchObject({
      past: [{ serviceId: 5000, date: '2026-12-01', campus: 'MNL', time: '9AM', name: 'MNL Crowne', key: 'G' }],
      keys: [{ key: 'G', count: 1, original: true }],
    });
  });

  it('reads the Grow schedules for a Grow session only, so it can count its Grow services', async () => {
    data.channels = [{ Id: 5000, Name: 'MNL Grow - Basics // December 12, 2026 // 2PM' }];
    session.mockResolvedValue(growEditor as never);
    expect(ok(await readSongUsage()).usage[1000]).toMatchObject({ sung: 1 });
    expect(grow).toHaveBeenCalledTimes(1);
    expect(grow).toHaveBeenCalledWith();

    grow.mockClear();
    session.mockResolvedValue(editorOf('MNL') as never);
    await readSongUsage();
    await readSongHistory(1000);
    expect(grow).not.toHaveBeenCalled();
  });

  const ALLOWED_PATHS = ['/Attributes', '/AttributeValues', '/ContentChannelItems', '/ContentChannels'];
  /** The address Rock is asked, as rockFetch builds it. */
  const address = ([path, params]: unknown[]) =>
    `https://rock.favor.church/api${path}?${new URLSearchParams(params as Record<string, string>)}`;

  it.each([
    ['readSongUsage', () => readSongUsage()],
    ['readSongHistory', () => readSongHistory(1000)],
  ])('%s makes four reads for 500 songs, 3000 rows and 200 services', async (_name, act) => {
    for (const size of [library(1, 1, 1), library(500, 3000, 200)]) {
      data = size;
      rock.mockClear();
      expect((await act()).ok).toBe(true);
      expect(rock.mock.calls.map((call) => call[0]).sort()).toEqual([...ALLOWED_PATHS].sort());
      for (const call of rock.mock.calls) expect(address(call).length).toBeLessThan(2048);
    }
  });

  it('asks Rock the same four things for the summary and the history, so the cache serves both', async () => {
    await readSongUsage();
    await readSongHistory(1000);
    expect(rock.mock.calls.slice(4)).toEqual(rock.mock.calls.slice(0, 4));
  });

  it('adds one read for a Grow session, whatever the size', async () => {
    data = library(500, 3000, 200);
    session.mockResolvedValue(growEditor as never);
    await readSongUsage();
    expect(rock).toHaveBeenCalledTimes(4);
    expect(grow).toHaveBeenCalledTimes(1);
  });
});

describe('when Rock cannot be read', () => {
  const FAILED = { ok: false, error: 'Could not load songs from Rock. Try again.' };

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it.each(EVERY_ACTION)('%s answers an error, not an empty answer', async (_name, act) => {
    rock.mockRejectedValue(new Error('Rock API error: 500'));
    expect(await act()).toEqual(FAILED);
  });

  it.each(['/Attributes', '/AttributeValues', '/ContentChannelItems', '/ContentChannels'])(
    'never counts zero when only %s fails',
    async (failing) => {
      rock.mockImplementation((async (path: string, params: Record<string, string>) => {
        if (path === failing) throw new Error('Rock API error: 500');
        return answer(path, params);
      }) as never);
      expect(await readSongUsage()).toEqual(FAILED);
      expect(await readSongHistory(1000)).toEqual(FAILED);
    },
  );

  it('fails when Rock has no song field, rather than counting zero', async () => {
    rock.mockImplementation((async (path: string, params: Record<string, string>) =>
      path === '/Attributes' ? [] : answer(path, params)) as never);
    expect(await readSongUsage()).toEqual(FAILED);
  });

  it('fails when the Grow schedules cannot be read', async () => {
    session.mockResolvedValue(growEditor as never);
    grow.mockRejectedValue(new Error('Rock API error: 500'));
    expect(await readSongUsage()).toEqual(FAILED);
  });
});
