/**
 * Adding and saving a song against a fake Rock: who may, what is sent, and what a lost answer comes to.
 * No call leaves the test.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { inspect } from 'util';
import { runAsCaller } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { SignedOutError } from '@/lib/signedOut';
import { editorOf, viewerOf } from '@/lib/v3/services/testSessions';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { revalidateTag } from 'next/cache';
import { rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn(), rockPatch: jest.fn(), rockPost: jest.fn() }));
jest.mock('@/lib/v3/fieldLock', () => ({ acquireFieldLock: jest.fn() }));
/* Only the purge is used here: the shared list itself is tested in sharedSongs.test.ts. */
jest.mock('next/cache', () => ({ revalidateTag: jest.fn(), unstable_cache: jest.fn() }));

/* The actions are loaded inside the tests, so that without them they fail one by one. */
type Answer = Record<string, any>;
type SongChanges = Record<string, unknown>;
const action =
  (file: string, name: string) =>
  (...args: unknown[]): Promise<Answer> =>
    jest.requireActual<Record<string, (...a: unknown[]) => Promise<Answer>>>(file)[name](...args);
const saveSong = action('./saveSong', 'saveSong');
const addSong = action('./saveSong', 'addSong');
const readSongForm = action('./readSongForm', 'readSongForm');
const emptySong = () => jest.requireActual<{ emptySong: () => Answer }>('@/lib/v3/songs/edit').emptySong();
const { acquireFieldLock: realLock } = jest.requireActual<{ acquireFieldLock: typeof acquireFieldLock }>('@/lib/v3/fieldLock');

const session = jest.mocked(getRockSession);

interface Item {
  Id: number;
  ContentChannelId: number;
  Title: string;
  Content: string;
  Status: number;
  Guid: string;
}

const GUID = '0f7c1f0a-2b7e-4d55-9c3a-6c1f2a9b4e10';
const CONTENT = '**Artist:** Quiet Harbor\n**Key:** G\n**BPM:** 4/4\n---\n## Verse 1\nPaper lanterns over water\n';

let items: Item[];
/** Every Rock call, as "GET", "PATCH" or "POST". */
let calls: string[];
/** What the next calls of a method do in place of answering: 'lost' writes and then throws. */
let faults: Partial<Record<'GET' | 'PATCH' | 'POST', Array<'ok' | 'down' | 'lost' | 401 | 403 | 500>>>;
let logged: jest.SpiedFunction<typeof console.error>;

const httpError = (status: number) =>
  Object.assign(new Error(`Rock API error: ${status} Paper lanterns over water`), { name: 'RockHttpError', status });

function rock(method: 'GET' | 'PATCH' | 'POST', act: () => unknown): unknown {
  calls.push(method);
  const fault = faults[method]?.shift() ?? 'ok';
  if (typeof fault === 'number') throw httpError(fault);
  if (fault === 'down') throw new TypeError('fetch failed');
  const answer = act();
  if (fault === 'lost') throw new TypeError('fetch failed');
  return answer;
}

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(acquireFieldLock).mockImplementation(realLock);
  items = [{ Id: 1, ContentChannelId: 18, Title: 'Harbor Light', Content: CONTENT, Status: 2, Guid: 'a' }];
  calls = [];
  faults = {};
  logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  session.mockResolvedValue(editorOf('MNL') as never);
  jest.mocked(rockGet).mockImplementation((async (path: string, params: Record<string, string>) =>
    rock('GET', () => {
      expect(path).toBe('/ContentChannelItems');
      const byId = /^Id eq (\d+)$/.exec(params.$filter);
      const byGuid = /^Guid eq guid'([^']+)'$/.exec(params.$filter);
      return items.filter((item) => item.Id === Number(byId?.[1]) || item.Guid === byGuid?.[1]).map((item) => ({ ...item }));
    })) as never);
  jest.mocked(rockPatch).mockImplementation((async (path: string, body: Partial<Item>) =>
    rock('PATCH', () => {
      const id = Number(path.split('/').at(-1));
      items = items.map((item) => (item.Id === id ? { ...item, ...body } : item));
      return null;
    })) as never);
  jest.mocked(rockPost).mockImplementation((async (_path: string, body: Omit<Item, 'Id'>) =>
    rock('POST', () => {
      const Id = 100 + items.length;
      items.push({ ...body, Id });
      return Id;
    })) as never);
});

afterEach(() => {
  logged.mockRestore();
});

const NOT_ALLOWED = { ok: false, error: 'Songs cannot be saved yet. Rock does not let Runsheet change them.' };
const NOT_REACHED = { ok: false, error: 'Could not reach Rock. Nothing was saved. Try again.' };
const NOT_SAVED = { ok: false, error: 'Rock did not save the song. Try again.' };
/** Something was logged, and nothing of the song: an Error would show its message here. */
const noLyricsLogged = () => {
  expect(logged).toHaveBeenCalled();
  expect(inspect(logged.mock.calls, { depth: 10 })).not.toContain('lanterns');
};

const toD = () => saveSong(1, { key: 'G' }, { key: 'D' });
const NEW_SONG: SongChanges = { title: 'Morning Tide', key: 'A', sections: [{ title: 'Verse 1', content: 'Carry it in' }] };

const WHO: Array<[string, () => void, string]> = [
  ['a signed-out person', () => session.mockRejectedValue(new SignedOutError()), "You're signed out. Sign in again to keep going."],
  ['a person with no role', () => session.mockResolvedValue({ rolesMap: {} } as never), 'You do not have access to runsheets.'],
  ['a reader', () => session.mockResolvedValue(viewerOf('MNL') as never), 'Only runsheet editors can change songs.'],
];

describe('who may change songs', () => {
  it.each(WHO)('refuses %s before Rock is read or written', async (_who, as, error) => {
    as();
    expect(await toD()).toEqual({ ok: false, error });
    expect(await addSong(GUID, NEW_SONG)).toEqual({ ok: false, error });
    expect(await readSongForm(1)).toEqual({ ok: false, error });
    expect(calls).toEqual([]);
  });

  it('refuses a read-only caller before Rock is read or written', async () => {
    const caller = { ...editorOf('MNL'), personId: 1, personIds: [1] } as never;
    const refused = { ok: false, error: 'Rock writes are not available on this path.' };
    expect(await runAsCaller(caller, toD)).toEqual(refused);
    expect(await runAsCaller(caller, () => addSong(GUID, NEW_SONG))).toEqual(refused);
    expect(calls).toEqual([]);
  });
});

describe('saveSong', () => {
  it('reads fresh, writes the Content alone and reads the song back', async () => {
    const answer = await toD();
    expect(calls).toEqual(['GET', 'PATCH', 'GET']);
    expect(jest.mocked(rockPatch).mock.calls).toEqual([['/ContentChannelItems/1', { Content: CONTENT.replace('** G', '** D') }]]);
    for (const call of jest.mocked(rockGet).mock.calls) expect(call[2]).toBe(true);
    expect(answer).toMatchObject({ ok: true, song: { id: 1, key: 'D' }, form: { key: 'D', bpm: '4/4' } });
  });

  it('writes the Title alone when only the title changed', async () => {
    expect((await saveSong(1, { title: 'Harbor Light' }, { title: ' Harbor Lights ' })).ok).toBe(true);
    expect(jest.mocked(rockPatch).mock.calls).toEqual([['/ContentChannelItems/1', { Title: 'Harbor Lights' }]]);
  });

  it('writes both together in one request', async () => {
    await saveSong(1, { title: 'Harbor Light', key: 'G' }, { title: 'Harbor Lights', key: 'D' });
    expect(calls).toEqual(['GET', 'PATCH', 'GET']);
    expect(Object.keys(jest.mocked(rockPatch).mock.calls[0][1]).sort()).toEqual(['Content', 'Title']);
  });

  it('writes nothing when nothing differs', async () => {
    expect((await saveSong(1, { key: 'G' }, { key: 'G' })).ok).toBe(true);
    expect(calls).toEqual(['GET']);
  });

  it('answers a conflict with the current value of the changed details only, and writes nothing', async () => {
    items[0].Content = CONTENT.replace('** G', '** A').replace('Quiet Harbor', 'Someone Else');
    const answer = await saveSong(1, { key: 'G', bpm: '4/4' }, { key: 'D', bpm: '90' });
    expect(answer).toEqual({ ok: false, error: 'Someone else changed this song. Nothing was saved.', conflict: { key: 'A' } });
    expect(calls).toEqual(['GET']);
  });

  it.each([
    [150_000, '2 min ago'],
    [5 * 3_600_000, '5 h ago'],
    // Rock's clock runs ahead of this one.
    [-20_000, 'just now'],
  ])('says with a conflict how long ago Rock saw the last change (%s ms)', async (age, when) => {
    // Rock writes Manila's clock, with no zone.
    const ModifiedDateTime = new Date(Date.now() - age + 8 * 3_600_000).toISOString().slice(0, 23);
    items[0] = { ...items[0], Content: CONTENT.replace('** G', '** A'), ModifiedDateTime } as Item;
    expect(await toD()).toEqual({ ok: false, error: 'Someone else changed this song. Nothing was saved.', conflict: { key: 'A' }, when });
  });

  it('takes the pick after a conflict as a new save, and catches a third change', async () => {
    items[0].Content = CONTENT.replace('** G', '** A');
    expect(await toD()).toMatchObject({ conflict: { key: 'A' } });
    items[0].Content = CONTENT.replace('** G', '** E');
    expect(await saveSong(1, { key: 'A' }, { key: 'D' })).toMatchObject({ conflict: { key: 'E' } });
    expect((await saveSong(1, { key: 'E' }, { key: 'D' })).ok).toBe(true);
    expect(items[0].Content).toContain('**Key:** D');
  });

  it('saves one of two saves sent at once and gives the other a conflict', async () => {
    const answers = await Promise.all([toD(), saveSong(1, { key: 'G' }, { key: 'E' })]);
    expect(answers.map((answer) => answer.ok)).toEqual([true, false]);
    expect(answers[0]).toMatchObject({ form: { key: 'D' } });
    expect(answers[1]).toMatchObject({ conflict: { key: 'D' } });
    expect(jest.mocked(rockPatch)).toHaveBeenCalledTimes(1);
  });

  it('is done when sent again after its answer was lost, with no second write', async () => {
    const send = () => saveSong(1, { title: 'Harbor Light', key: 'G' }, { title: 'Harbor Lights', key: 'D' });
    const first = await send();
    calls = [];
    expect(await send()).toEqual(first);
    expect(calls).toEqual(['GET']);
  });

  it('writes what is still to write beside a detail Rock already holds, and leaves that line', async () => {
    items[0].Content = CONTENT.replace('**Key:** G', '**Key:**   D');
    expect((await saveSong(1, { key: 'G', bpm: '4/4' }, { key: 'D', bpm: '90' })).ok).toBe(true);
    expect(items[0].Content).toBe(CONTENT.replace('**Key:** G', '**Key:**   D').replace('4/4', '90'));
    expect(Object.keys(jest.mocked(rockPatch).mock.calls[0][1])).toEqual(['Content']);
  });

  it('leaves a detail the person did not change as Rock holds it now', async () => {
    items[0].Content = CONTENT.replace('4/4', '80');
    expect((await saveSong(1, { key: 'G', bpm: '4/4' }, { key: 'D', bpm: '4/4' })).ok).toBe(true);
    expect(items[0].Content).toBe(CONTENT.replace('4/4', '80').replace('** G', '** D'));
  });

  it('waits for the lock of the song, and reads nothing without it', async () => {
    const release = await acquireFieldLock(18, 1, 'song');
    expect(await toD()).toEqual({ ok: false, error: 'Someone else is saving this song. Try again.' });
    expect(calls).toEqual([]);
    await release!();
    expect((await toD()).ok).toBe(true);
  });

  it.each([
    ['an item of another channel', () => (items[0].ContentChannelId = 13)],
    ['a song that is gone', () => (items = [])],
  ])('does not write %s', async (_name, arrange) => {
    arrange();
    expect(await toD()).toMatchObject({ ok: false, notFound: true });
    expect(calls).toEqual(['GET']);
  });

  it.each<[string, unknown[]]>([
    ['an id that names no song', [0, { key: 'G' }, { key: 'D' }]],
    ['a change with no base value', [1, {}, { key: 'D' }]],
    ['a detail that does not exist', [1, { tempo: '1' }, { tempo: '2' }]],
    ['a value of the wrong type', [1, { bpm: '4/4' }, { bpm: 90 }]],
    ['no values', [1, null, null]],
  ])('refuses %s without a Rock call', async (_name, args) => {
    expect((await saveSong(...args)).ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it('runs the checks before Rock is read', async () => {
    expect(await saveSong(1, { bpm: '4/4', title: 'Harbor Light' }, { bpm: '20', title: '' })).toEqual({
      ok: false,
      error: 'Give the song a title.',
      fields: { title: 'Give the song a title.', bpm: 'A number from 30 to 300.' },
    });
    expect(calls).toEqual([]);
  });

  it('saves past a stored value that breaks a check', async () => {
    expect((await saveSong(1, { key: 'G', bpm: '4/4' }, { key: 'D', bpm: '4/4' })).ok).toBe(true);
  });

  it.each([401, 403] as const)('says songs cannot be saved yet when Rock answers %s to the read or the write', async (status) => {
    faults = { GET: [status] };
    expect(await toD()).toEqual(NOT_ALLOWED);
    faults = { PATCH: [status] };
    calls = [];
    expect(await toD()).toEqual(NOT_ALLOWED);
    expect(calls).toEqual(['GET', 'PATCH']);
    noLyricsLogged();
  });

  it('says Rock could not be reached when the read gets no answer', async () => {
    faults = { GET: ['down'] };
    expect(await toD()).toEqual(NOT_REACHED);
    expect(calls).toEqual(['GET']);
  });

  it('finds a write that landed although its answer was lost', async () => {
    faults = { PATCH: ['lost'] };
    expect(await toD()).toMatchObject({ ok: true, form: { key: 'D' } });
    expect(calls).toEqual(['GET', 'PATCH', 'GET']);
  });

  it.each(['down', 500] as const)('says the song was not saved when the write fails (%s) and Rock still holds the old one', async (fault) => {
    faults = { PATCH: [fault] };
    expect(await toD()).toEqual(NOT_SAVED);
    noLyricsLogged();
  });

  it('says it cannot tell when the write and the read back both get no answer', async () => {
    faults = { PATCH: ['lost'], GET: ['ok', 'down'] };
    expect(await toD()).toEqual({
      ok: false,
      error: 'The connection to Rock was lost, so the song may not be saved. Open it again to check.',
    });
  });

  it('answers the saved song when only the read back fails', async () => {
    faults = { GET: ['ok', 500] };
    expect(await toD()).toMatchObject({ ok: true, form: { key: 'D', title: 'Harbor Light' } });
    noLyricsLogged();
  });
});

describe('addSong', () => {
  it('makes one approved song in the library with the Guid of the form', async () => {
    const answer = await addSong(GUID, NEW_SONG);
    expect(calls).toEqual(['GET', 'POST', 'GET']);
    expect(jest.mocked(rockPost).mock.calls).toEqual([
      [
        '/ContentChannelItems',
        {
          ContentChannelId: 18,
          ContentChannelTypeId: 8,
          Status: 2,
          Guid: GUID,
          Title: 'Morning Tide',
          Content: '**Key:** A\n---\n## Verse 1\nCarry it in',
        },
      ],
    ]);
    expect(answer).toMatchObject({ ok: true, song: { title: 'Morning Tide' }, form: { ...emptySong(), ...NEW_SONG } });
  });

  it('answers the song already made when asked again with the same Guid', async () => {
    const first = await addSong(GUID, NEW_SONG);
    calls = [];
    expect(await addSong(GUID, NEW_SONG)).toEqual(first);
    expect(calls).toEqual(['GET']);
  });

  it('makes one song of two adds sent at once', async () => {
    const answers = await Promise.all([addSong(GUID, NEW_SONG), addSong(GUID, NEW_SONG)]);
    expect(answers.map((answer) => answer.ok)).toEqual([true, true]);
    expect(jest.mocked(rockPost)).toHaveBeenCalledTimes(1);
  });

  it('finds the song when the answer to the add was lost', async () => {
    faults = { POST: ['lost'] };
    expect(await addSong(GUID, NEW_SONG)).toMatchObject({ ok: true, song: { title: 'Morning Tide' } });
    expect(calls).toEqual(['GET', 'POST', 'GET']);
  });

  it('adds nothing twice when the answer was lost and Rock could not be read back', async () => {
    faults = { POST: ['lost'], GET: ['ok', 'down'] };
    expect(await addSong(GUID, NEW_SONG)).toEqual({
      ok: false,
      error: 'The connection to Rock was lost, so the song may not be added. Add it again: it will not be added twice.',
    });
    expect(await addSong(GUID, NEW_SONG)).toMatchObject({ ok: true });
    expect(jest.mocked(rockPost)).toHaveBeenCalledTimes(1);
    expect(items).toHaveLength(2);
  });

  it('answers the new song when only the read back fails', async () => {
    faults = { GET: ['ok', 'down'] };
    expect(await addSong(GUID, NEW_SONG)).toMatchObject({ ok: true, song: { id: 101, title: 'Morning Tide', archived: false } });
  });

  it('says the song was not added when Rock did not take it', async () => {
    faults = { POST: [500] };
    expect(await addSong(GUID, NEW_SONG)).toEqual(NOT_SAVED);
    noLyricsLogged();
  });

  it.each([401, 403] as const)('says songs cannot be saved yet when Rock answers %s', async (status) => {
    faults = { POST: [status] };
    expect(await addSong(GUID, NEW_SONG)).toEqual(NOT_ALLOWED);
    expect(calls).toEqual(['GET', 'POST']);
  });

  it('writes nothing when Rock cannot be read first', async () => {
    faults = { GET: ['down'] };
    expect(await addSong(GUID, NEW_SONG)).toEqual(NOT_REACHED);
    expect(calls).toEqual(['GET']);
  });

  it.each<[string, string, SongChanges]>([
    ['a Guid that is none', "x' or 1 eq 1 or Guid eq guid'", NEW_SONG],
    ['no title', GUID, { key: 'A' }],
    ['a bad tempo', GUID, { title: 'x', bpm: '4/4' }],
  ])('refuses %s without a Rock call', async (_name, guid, song) => {
    expect((await addSong(guid, song)).ok).toBe(false);
    expect(calls).toEqual([]);
  });
});

describe('readSongForm', () => {
  it('gives an editor the values as Rock holds them now', async () => {
    const answer = await readSongForm(1);
    expect(answer).toMatchObject({ ok: true, form: { title: 'Harbor Light', artist: 'Quiet Harbor', key: 'G', bpm: '4/4' } });
    expect(calls).toEqual(['GET']);
    expect(jest.mocked(rockGet).mock.calls[0][2]).toBe(true);
  });

  it('says an archived song is one, and says nothing of a song in use', async () => {
    expect(await readSongForm(1)).not.toHaveProperty('archived');
    items[0].Status = 1;
    expect(await readSongForm(1)).toMatchObject({ ok: true, archived: true, form: { title: 'Harbor Light' } });
  });

  it('answers not found for an item that is no song', async () => {
    items[0].ContentChannelId = 13;
    expect(await readSongForm(1)).toMatchObject({ ok: false, notFound: true });
  });

  it('logs the status of a failed read and nothing Rock said', async () => {
    faults = { GET: [500] };
    expect(await readSongForm(1)).toEqual({ ok: false, error: 'Could not load songs from Rock. Try again.' });
    expect(logged.mock.calls).toEqual([['[v3/songs] song form failed', 'Rock answered 500']]);
  });
});

describe('every detail is compared and saved', () => {
  const STORED = `**Key:** G\n---\n## Verse 1\nla\n\n---\n## YouTube\nhttps://youtu.be/madeUpVid01\n\n## Sheet Music\n- [Chart](https://files.example/a)\n`;
  beforeEach(() => {
    items[0].Content = STORED;
  });

  const verse = (content: string) => [{ title: 'Verse 1', content }];
  const chart = (label: string) => [{ label, url: 'https://files.example/a' }];

  it.each<[string, unknown, unknown, unknown]>([
    ['title', 'Old Title', 'My Title', 'Harbor Light'],
    ['sections', verse('what I was shown'), verse('mine'), verse('la')],
    ['sheets', chart('Shown'), chart('Mine'), chart('Chart')],
    ['youtubeUrl', 'https://youtu.be/shownVideo1', 'https://youtu.be/madeUpVid02', 'https://youtu.be/madeUpVid01'],
  ])('writes nothing over someone else\'s %s', async (detail, base, next, theirs) => {
    expect(await saveSong(1, { [detail]: base }, { [detail]: next })).toEqual({
      ok: false,
      error: 'Someone else changed this song. Nothing was saved.',
      conflict: { [detail]: theirs },
    });
    expect(calls).toEqual(['GET']);
  });

  it('saves lyrics, files and the video in one write', async () => {
    const base = { sections: verse('la'), sheets: chart('Chart'), youtubeUrl: 'https://youtu.be/madeUpVid01' };
    const next = { sections: verse('lo'), sheets: chart('Chart (A)'), youtubeUrl: 'https://youtu.be/madeUpVid02' };
    expect(await saveSong(1, base, next)).toMatchObject({ ok: true, form: next });
    expect(calls).toEqual(['GET', 'PATCH', 'GET']);
    expect(items[0].Content).toBe(STORED.replace('\nla\n', '\nlo\n').replace('[Chart]', '[Chart (A)]').replace('Vid01', 'Vid02'));
  });
});

describe('a lock that ran out', () => {
  beforeEach(() => {
    jest.mocked(acquireFieldLock).mockResolvedValue(Object.assign(async () => undefined, { renew: async () => false }));
  });

  it.each([
    ['save', () => toD()],
    ['add', () => addSong(GUID, NEW_SONG)],
  ])('stops the %s before anything is written', async (_name, act) => {
    expect(await act()).toEqual({ ok: false, error: 'Someone else is saving this song. Try again.' });
    expect(calls).toEqual(['GET']);
  });
});

describe('answers that name no new song', () => {
  it('gives nothing of an item of another channel that holds the Guid', async () => {
    items.push({ Id: 9, ContentChannelId: 13, Title: 'Not a song', Content: 'private row', Status: 2, Guid: GUID });
    const answer = await addSong(GUID, NEW_SONG);
    expect(answer).toEqual({ ok: false, error: 'This song could not be read from the form. Reload and try again.' });
    expect(calls).toEqual(['GET']);
  });

  it('says not saved when Rock answers no id and holds no song', async () => {
    jest.mocked(rockPost).mockResolvedValue(null as never);
    expect(await addSong(GUID, NEW_SONG)).toEqual(NOT_SAVED);
  });
});

describe('the shared song list', () => {
  const dropped = () => jest.mocked(revalidateTag).mock.calls.map(([tag]) => tag);
  const toD = () => saveSong(1, { key: 'G' }, { key: 'D' });
  const add = () => addSong(GUID, NEW_SONG);

  it.each<[string, () => Promise<unknown>, typeof faults]>([
    ['a save', toD, {}],
    ['a save whose answer was lost', toD, { PATCH: ['lost'] }],
    ['a save that got no answer at all', toD, { PATCH: ['lost'], GET: ['ok', 'down'] }],
    ['a save with nothing left to write', () => saveSong(1, { key: 'A' }, { key: 'G' }), {}],
    ['an add', add, {}],
    ['an add whose answer was lost', add, { POST: ['lost'], GET: ['ok', 'down'] }],
  ])('is dropped after %s', async (_name, act, arrange) => {
    faults = arrange;
    await act();
    expect(dropped()).toEqual(['v3-songs']);
  });

  it('is dropped again when an add is sent again for a song already made', async () => {
    await add();
    jest.mocked(revalidateTag).mockClear();
    await add();
    expect(dropped()).toEqual(['v3-songs']);
  });

  it.each<[string, () => Promise<unknown>, typeof faults]>([
    ['a conflict', () => saveSong(1, { key: 'A' }, { key: 'D' }), {}],
    ['a save Rock does not allow', toD, { PATCH: [403] }],
    ['an add Rock does not allow', add, { POST: [403] }],
    ['a save when Rock cannot be read', toD, { GET: ['down'] }],
    ['a refused change', () => saveSong(1, {}, { key: 'D' }), {}],
  ])('is kept after %s', async (_name, act, arrange) => {
    faults = arrange;
    await act();
    expect(dropped()).toEqual([]);
  });
});
