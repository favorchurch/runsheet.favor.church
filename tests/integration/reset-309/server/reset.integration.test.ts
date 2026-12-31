import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { fakeDataCache } from '@/server-actions/v3/plan/__fixtures__/fakeDataCache';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { fakeRock, viewerSession } from '@/server-actions/v3/plan/__fixtures__/fakeRock';
import { saveField } from '@/server-actions/v3/plan/saveField';
import { previewPutBack, readOpenReset, readReset, startPutBack, startReset, stepReset } from '@/server-actions/v3/reset';
import { isApplyRecord } from '@/v3/awareness/model';
import { groupVersions } from '@/v3/history/model';
import { appendChannelChanges } from '@/server-actions/v3/internal/storeRepository';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import { v3GetChangeLog, v3GetVersionHistory } from '@/server-actions/v3/store/changeLog';
import { previewAppliedDeletes, restoreAppliedDeletes } from '@/server-actions/v3/store/restoreAppliedDeletes';
import {
  begin, beginPutBack, configureStore, contentNow, editor, newKey, originals, putBack, quiet, reset, rowsNow, run, seed, seenNow, SHEET, TEMPLATE, TEMPLATE_TITLES, titlesNow,
} from './world';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(() => false), redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

const mockSession = jest.mocked(getRockSession);
const originalEnv = { ...process.env };
const originalFetch = global.fetch;
let store: ReturnType<typeof configureStore>;

beforeEach(() => {
  jest.clearAllMocks();
  fakeDataCache.reset();
  seed();
  store = configureStore();
  mockSession.mockResolvedValue(editor() as any);
  quiet();
});

afterEach(() => {
  Object.assign(fakeRock, originals);
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

const points = () => store.log.filter((row) => row.field_key === 'reset-point');
const nothingWritten = () => expect(fakeRock.writes).toEqual([]);
const start = async (requestKey = newKey()) => startReset({ channelId: SHEET, requestKey, seen: await seenNow() });
const preview = async (revision: number) => {
  const answer = await previewPutBack({ channelId: SHEET, revision });
  if (answer.status !== 'ready') throw new Error(JSON.stringify(answer));
  return answer;
};
/** Lets `count` deletes through, then Rock is gone. */
function stopAfterDeletes(count: number) {
  let deletes = 0;
  fakeRock.del = async (url) => {
    if (++deletes > count) throw new Error('Rock API error: 500');
    return originals.del(url);
  };
}

/** What Rock holds on a row beside its title and values. */
const ITEM_FIELDS = { Status: 1, StartDateTime: '2027-01-10T10:20:00', ExpireDateTime: '2027-02-10T00:00:00', Content: '<p>Notes</p>', Priority: 3 };

describe('readReset', () => {
  it('names the template and counts both sides, writing nothing', async () => {
    expect(await readReset({ channelId: SHEET })).toMatchObject({
      status: 'ready', activityCount: 6, template: { id: TEMPLATE, name: 'Sunday Service', activityCount: 4 }, editing: null, blocked: null,
    });
    nothingWritten();
    expect(store.log).toEqual([]);
  });

  it('answers a viewer, a template and a runsheet with no default template without facts', async () => {
    mockSession.mockResolvedValue(viewerSession());
    expect(await readReset({ channelId: SHEET })).toMatchObject({ status: 'failed' });
    mockSession.mockResolvedValue(editor() as any);
    expect(await readReset({ channelId: TEMPLATE })).toMatchObject({ status: 'failed', reason: 'invalid' });
    seed({ template: false });
    expect(await readReset({ channelId: SHEET })).toEqual({ status: 'none' });
    fakeRock.channels.get(SHEET)!.Name = 'MNL Friday Youth // January 8, 2027 // 7PM';
    expect(await readReset({ channelId: SHEET })).toEqual({ status: 'none' });
    nothingWritten();
  });
});

it('refuses a viewer at every action, with real revisions', async () => {
  const seen = await seenNow();
  const revision = await reset();
  const { seen: list } = await preview(revision);
  fakeRock.writes = [];
  mockSession.mockResolvedValue(viewerSession());
  const answers = await Promise.all([
    readReset({ channelId: SHEET }),
    startReset({ channelId: SHEET, requestKey: newKey(), seen }),
    stepReset({ channelId: SHEET, revision }),
    previewPutBack({ channelId: SHEET, revision }),
    startPutBack({ channelId: SHEET, revision, requestKey: newKey(), seen: list }),
    readOpenReset({ channelId: SHEET }),
  ]);
  for (const answer of answers) expect(answer).toMatchObject({ status: 'failed', reason: 'unauthorized' });
  nothingWritten();
});

it('offers no template of another type or campus', async () => {
  fakeRock.channels.get(SHEET)!.Name = 'MNL Friday Youth // January 8, 2027 // 7PM';
  expect(await readReset({ channelId: SHEET })).toEqual({ status: 'none' });
  expect(await startReset({ channelId: SHEET, requestKey: newKey(), seen: 'x' })).toEqual({ status: 'none' });
  fakeRock.channels.get(SHEET)!.Name = 'BNE Service // January 10, 2027 // 10AM';
  mockSession.mockResolvedValue({ ...editor(), access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'] } } as any);
  expect(await readReset({ channelId: SHEET })).toEqual({ status: 'none' });
  nothingWritten();
});

describe('startReset refuses before any write', () => {
  it.each([
    ['the runsheet', () => fakeRock.setValue(203, 'DURATION', '6')],
    ['the order of the runsheet', () => { fakeRock.items.get(206)!.Order = 0; }],
    ['the template', () => fakeRock.setValue(304, 'DURATION', '45')],
    ...Object.entries(ITEM_FIELDS).map(([key, value]): [string, () => void] => [`${key} of a template row`, () => { Object.assign(fakeRock.items.get(304)!, { [key]: value }); }]),
  ])('when %s changed since the sheet opened', async (_what, change) => {
    const seen = await seenNow();
    change();
    const answer = await startReset({ channelId: SHEET, requestKey: newKey(), seen });
    expect(answer).toMatchObject({ status: 'changed', facts: { status: 'ready' } });
    expect((answer as any).facts.seen).toBe(await seenNow());
    nothingWritten();
    expect(points()).toEqual([]);
  });

  it('when someone else is editing, by name, or when that cannot be read', async () => {
    const seen = await seenNow();
    store.state.presence = [{ person_id: 9, display_name: 'Paolo Reyes', editing_item_id: 205 }];
    expect(await startReset({ channelId: SHEET, requestKey: newKey(), seen })).toEqual({ status: 'editing', name: 'Paolo Reyes', activity: 'Message' });
    store.state.presence = [{ person_id: 505, display_name: 'Ada Editor', editing_item_id: 205 }];
    store.state.presenceDown = true;
    expect(await startReset({ channelId: SHEET, requestKey: newKey(), seen })).toMatchObject({ status: 'failed', reason: 'unavailable' });
    expect(points()).toEqual([]);
    nothingWritten();
    store.state.presenceDown = false;
    store.state.presence.push({ person_id: 9, display_name: 'Paolo Reyes', editing_item_id: null, mode: 'viewing' });
    expect(await start()).toMatchObject({ status: 'started' });
  });

  it.each([
    ['no title', () => { fakeRock.setValue(205, 'ACTIVITYTITLE', ''); fakeRock.items.get(205)!.Title = ''; }, 'Untitled activity', 'no title'],
    ['markup a save refuses', () => fakeRock.setValue(205, 'AUDIO', '<script>x</script>'), 'Message', 'AUDIO'],
    ['a duration out of range', () => fakeRock.setValue(205, 'DURATION', '2000'), 'Message', 'duration'],
    ['a duration below zero', () => fakeRock.setValue(205, 'DURATION', '-1'), 'Message', 'duration'],
    ['a duration over a day', () => fakeRock.setValue(205, 'DURATION', '1441'), 'Message', 'duration'],
    ['a duration that is no number', () => fakeRock.setValue(205, 'DURATION', 'long'), 'Message', 'duration'],
  ])('naming an activity with %s', async (_what, change, activity, reason) => {
    change();
    expect(await start()).toMatchObject({ status: 'refused', activity, reason: expect.stringContaining(reason) });
    expect(points()).toEqual([]);
    nothingWritten();
  });

  it.each([
    ['an attribute Rock has no field for', 'OLDFIELD', { Value: 'kept' }, 'OLDFIELD'],
    ['a value that cannot be read', 'AUDIO', { Value: null, PersistedTextValue: 'shown' }, 'AUDIO'],
    ['restricted notes', 'PREACHERNOTES', { Value: 'secret' }, 'restricted'],
  ])('naming an activity that holds %s', async (_what, key, entry, reason) => {
    const base = fakeRock.get;
    fakeRock.get = async (url, params) => {
      const answer = await base(url, params);
      if (url !== '/ContentChannelItems') return answer;
      return answer.map((row: any) => (row.Id === 205 ? { ...row, AttributeValues: { ...row.AttributeValues, [key]: entry } } : row));
    };
    const answer = await start();
    expect(answer).toMatchObject({ status: 'refused', activity: 'Message', reason: expect.stringContaining(reason) });
    expect(JSON.stringify(answer)).not.toContain('secret');
    expect(points()).toEqual([]);
    nothingWritten();
  });

  it('naming a template activity that could not be copied', async () => {
    const base = fakeRock.get;
    fakeRock.get = async (url, params) => {
      const answer = await base(url, params);
      if (url !== '/ContentChannelItems') return answer;
      return answer.map((row: any) => (row.Id === 304 ? { ...row, AttributeValues: { ...row.AttributeValues, OLDFIELD: { Value: 'x' } } } : row));
    };
    expect(await start()).toMatchObject({ status: 'refused', activity: 'Template: Sermon' });
    expect(points()).toEqual([]);
  });

  it('but takes a whole day', async () => {
    fakeRock.setValue(205, 'DURATION', '1440');
    expect(await start()).toMatchObject({ status: 'started' });
  });

  it.each([
    ['is not configured', () => { delete process.env.RUNSHEET_V3_STORE_URL; }, 'failed'],
    ['refuses the copy', () => { store.faults.append = () => true; }, 'not-saved'],
    ['gives the copy back cut short', () => { store.state.snapshot = (s) => ({ ...s, activities: s.activities?.slice(1) }); }, 'not-saved'],
    ['gives the copy back changed', () => { store.state.snapshot = (s) => JSON.parse(JSON.stringify(s).replace('House music', 'House')); }, 'not-saved'],
    ['has no copy', () => { store.state.snapshot = () => null; }, 'not-saved'],
  ])('when the store %s', async (_what, breakIt, status) => {
    const seen = await seenNow();
    breakIt();
    expect(await startReset({ channelId: SHEET, requestKey: newKey(), seen })).toMatchObject({ status });
    nothingWritten();
  });

  it('and a copy that did not read back holds nothing up afterwards', async () => {
    store.state.snapshot = () => null;
    expect(await start()).toMatchObject({ status: 'not-saved' });
    expect(await readOpenReset({ channelId: SHEET })).toEqual({ status: 'none' });
    store.state.snapshot = undefined;
    expect(await stepReset({ channelId: SHEET, revision: points()[0].revision })).toMatchObject({ status: 'failed' });
    nothingWritten();
    mockSession.mockResolvedValue(editor(9, 'Paolo Reyes') as any);
    expect(await run(await begin())).toEqual({ status: 'done' });
  });

  it('and a bad copy is never used, though the note on it failed too and the same request comes again', async () => {
    const seen = await seenNow();
    const requestKey = newKey();
    store.state.snapshot = (s) => ({ ...s, activities: s.activities?.slice(1) });
    store.faults.append = (entries) => entries.some((e) => e.field_key === 'reset-mark');
    expect(await startReset({ channelId: SHEET, requestKey, seen })).toMatchObject({ status: 'not-saved' });
    delete store.faults.append;
    expect(await startReset({ channelId: SHEET, requestKey, seen })).toMatchObject({ status: 'not-saved' });
    expect(await stepReset({ channelId: SHEET, revision: points()[0].revision })).toMatchObject({ status: 'failed' });
    nothingWritten();
  });

  it('and writes nothing while the store cannot note that the work begins', async () => {
    const revision = await begin();
    store.faults.append = () => true;
    expect(await run(revision)).toMatchObject({ status: 'failed', reason: 'unavailable' });
    nothingWritten();
    delete store.faults.append;
    expect(await run(revision)).toEqual({ status: 'done' });
  });
});

describe('starting twice', () => {
  it('the same request makes one record', async () => {
    const seen = await seenNow();
    const requestKey = newKey();
    const answers = await Promise.all([1, 2].map(() => startReset({ channelId: SHEET, requestKey, seen })));
    expect(answers[0]).toMatchObject({ status: 'started' });
    expect(answers[1]).toEqual(answers[0]);
    expect(await startReset({ channelId: SHEET, requestKey, seen })).toEqual(answers[0]);
    expect(points()).toHaveLength(1);
  });

  it('of two people one starts, and the other is told who', async () => {
    const seen = await seenNow();
    mockSession.mockResolvedValueOnce(editor() as any).mockResolvedValue(editor(9, 'Paolo Reyes') as any);
    const answers = await Promise.all([1, 2].map(() => startReset({ channelId: SHEET, requestKey: newKey(), seen })));
    expect(answers.map((a) => a.status).sort()).toEqual(['busy', 'started']);
    expect(points()).toHaveLength(1);
    expect(answers.find((a) => a.status === 'busy')).toEqual({ status: 'busy', by: points()[0].actor_display_name });
  });

  it('names who holds the lock', async () => {
    await begin();
    const lock = await acquireFieldLock(SHEET, 0, 'reset');
    mockSession.mockResolvedValue(editor(9, 'Paolo Reyes') as any);
    const answer = await startReset({ channelId: SHEET, requestKey: newKey(), seen: 'x' });
    await lock!();
    expect(answer).toEqual({ status: 'busy', by: 'Ada Editor' });
  });

  it('a reset that never began holds others off for two minutes, whatever they do to the runsheet', async () => {
    await begin();
    mockSession.mockResolvedValue(editor(9, 'Paolo Reyes') as any);
    fakeRock.items.delete(206);
    expect(await start()).toEqual({ status: 'busy', by: 'Ada Editor' });
    const later = Date.now() + 121_000;
    jest.spyOn(Date, 'now').mockImplementation(() => later);
    expect(await readOpenReset({ channelId: SHEET })).toEqual({ status: 'none' });
    expect(await start()).toMatchObject({ status: 'started' });
  });

  it('the same put back makes one record, at once and later', async () => {
    const revision = await reset();
    const { seen } = await preview(revision);
    const input = { channelId: SHEET, revision, requestKey: newKey(), seen };
    const [first, second] = await Promise.all([startPutBack(input), startPutBack(input)]);
    expect(first).toMatchObject({ status: 'started' });
    expect(second).toEqual(first);
    expect(await startPutBack(input)).toEqual(first);
    expect(points()).toHaveLength(2);
  });

  it('is refused while a reset that stopped part way is open', async () => {
    const revision = await begin();
    stopAfterDeletes(1);
    await run(revision);
    expect(await start()).toEqual({ status: 'busy', by: 'Ada Editor' });
  });
});

describe('the reset', () => {
  it('leaves the template rows in order, below no one, with one version in the words of the design', async () => {
    const revision = await reset();
    expect(titlesNow()).toEqual(TEMPLATE_TITLES);
    expect(contentNow()[1].values).toEqual({ ACTIVITYTITLE: '<p>Worship</p>', DURATION: '0', SECTION: 'len:20' });
    expect(contentNow()[2].values).toEqual({ DURATION: '5', SONGITEMID: '0' });
    expect(points()).toHaveLength(1);
    expect(points()[0]).toMatchObject({ revision, summary: 'Reset to template "Sunday Service". 6 activities replaced by 4.' });
    await putBack(revision);
    const shown = (await v3GetChangeLog(SHEET)).entries!.filter((entry) => !isApplyRecord(entry));
    // Said here as well: the grouping would hide a second line of the same words.
    expect(shown.map((entry) => entry.fieldKey)).toEqual(['reset-point', 'reset-point']);
    expect(groupVersions(shown).map((version) => version.summary)).toEqual([
      'Put the runsheet back from before "Sunday Service". 6 activities came back, 4 removed.',
      'Reset to template "Sunday Service". 6 activities replaced by 4.',
    ]);
    expect(await readOpenReset({ channelId: SHEET })).toEqual({ status: 'none' });
  });

  it('leaves the roster row, the start time and the channel alone, and sends Rock nothing but own rows and their values', async () => {
    const channel = JSON.stringify(fakeRock.channels.get(SHEET));
    const revision = await reset();
    await putBack(revision);
    expect(fakeRock.writes.length).toBeGreaterThan(40);
    const own = new Set([...store.snapshots.flatMap((s: any) => [...s.snapshot.activities, ...s.snapshot.wanted].flatMap((r: any) => [r.id, r.liveId])), ...rowsNow().map((r) => r.Id)]);
    const values = new Set<number>();
    for (const { method, url, body } of fakeRock.writes as Array<{ method: string; url: string; body: any }>) {
      const [, path, id] = /^\/(\w+)(?:\/(\d+))?$/.exec(url)!;
      expect(['ContentChannelItems', 'AttributeValues']).toContain(path);
      if (path === 'ContentChannelItems') {
        if (method === 'POST') expect(body.ContentChannelId).toBe(SHEET);
        else expect(own).toContain(Number(id));
      } else if (method === 'POST') expect(own).toContain(body.EntityId);
      else values.add(Number(id));
    }
    expect(own).not.toContain(290);
    expect(values.size).toBe(0);
    expect(JSON.stringify(fakeRock.channels.get(SHEET))).toBe(channel);
    expect(fakeRock.items.get(290)).toMatchObject({ Order: 8, Title: 'Roster: Service Director' });
    expect(fakeRock.channelItems(TEMPLATE)).toHaveLength(5);
  });

  it('takes out no saved row before every template row is there', async () => {
    const revision = await begin();
    let made = 0;
    fakeRock.del = async (url) => {
      made = Math.max(made, 1);
      expect(rowsNow().filter((row) => row.ForeignKey?.startsWith(`v3op:rs-${SHEET}-${revision}-`))).toHaveLength(4);
      return originals.del(url);
    };
    expect(await run(revision)).toEqual({ status: 'done' });
    expect(made).toBe(1);
  });

  it('takes out nothing when a made row went missing while the last one was made', async () => {
    const revision = await begin();
    let marks = 0;
    fakeRock.patch = async (url, body) => {
      const answer = await originals.patch(url, body);
      if (body.ForeignKey?.startsWith('v3op:') && ++marks === 4) fakeRock.items.delete(rowsNow().find((row) => row.Title === 'Welcome')!.Id);
      return answer;
    };
    expect(await stepReset({ channelId: SHEET, revision })).toMatchObject({ status: 'working' });
    expect(fakeRock.writes.filter((w) => w.method === 'DELETE')).toEqual([]);
    expect(await run(revision)).toEqual({ status: 'done' });
    expect(titlesNow()).toEqual(TEMPLATE_TITLES);
  });

  it('takes out the second row of a create that Rock finished late', async () => {
    const revision = await begin();
    let late: (() => Promise<unknown>) | undefined;
    fakeRock.post = async (url, body) => {
      if (url !== '/ContentChannelItems' || late) return originals.post(url, body);
      late = () => originals.post(url, body);
      throw new Error('The operation was aborted due to timeout');
    };
    // Something of an earlier step is there, so the operation goes on.
    let creates = 0;
    const first = fakeRock.post;
    fakeRock.post = async (url, body) => (url === '/ContentChannelItems' && creates++ === 0 ? originals.post(url, body) : first(url, body));
    expect(await run(revision)).toMatchObject({ status: 'stopped', changed: true });
    let landed = false;
    fakeRock.del = async (url) => {
      if (!landed) { landed = true; await late!(); }
      return originals.del(url);
    };
    fakeRock.post = originals.post;
    expect(await run(revision)).toEqual({ status: 'done' });
    expect(landed).toBe(true);
    expect(titlesNow()).toEqual(TEMPLATE_TITLES);
  });

  it('does not start taking rows out because someone else deleted one meanwhile', async () => {
    const revision = await begin();
    fakeRock.items.delete(206);
    let posts = 0;
    fakeRock.post = async (url, body) => {
      if (url === '/ContentChannelItems' && ++posts === 3) throw new Error('Rock API error: 500');
      return originals.post(url, body);
    };
    expect(await run(revision)).toMatchObject({ status: 'stopped' });
    expect(rowsNow().filter((row) => row.Id < 300)).toHaveLength(5);
    fakeRock.post = originals.post;
    expect(await run(revision)).toEqual({ status: 'done' });
    expect(titlesNow()).toEqual(TEMPLATE_TITLES);
  });

  it.each([
    ['moved', () => { fakeRock.items.get(206)!.Order = 0; }, 'Close'],
    ['renamed in Rock', () => { fakeRock.items.get(206)!.Title = 'Closing'; }, 'Close'],
  ])('stops at a saved row that was %s', async (_what, change, activity) => {
    const revision = await begin();
    change();
    expect(await run(revision)).toMatchObject({ status: 'stopped', reason: 'edited', activity });
    expect(fakeRock.items.has(206)).toBe(true);
  });

  it('makes a template row with the item fields it holds in the template', async () => {
    Object.assign(fakeRock.items.get(304)!, ITEM_FIELDS);
    await reset();
    expect(fakeRock.writes.find((w: any) => w.method === 'POST' && w.body?.Title === 'Sermon')!.body).toMatchObject({ ContentChannelId: SHEET, ...ITEM_FIELDS });
  });

  it('stops at a saved row whose item fields were changed in Rock since', async () => {
    const revision = await begin();
    Object.assign(fakeRock.items.get(204)!, { Content: '<p>Written in Rock</p>' });
    expect(await run(revision)).toMatchObject({ status: 'stopped', reason: 'edited', activity: 'Song two' });
    expect(fakeRock.items.get(204)).toMatchObject({ Content: '<p>Written in Rock</p>' });
  });

  it('stops at a saved row that no longer reads as saved, and names it', async () => {
    const revision = await begin();
    fakeRock.setValue(204, 'DURATION', '6');
    expect(await run(revision)).toMatchObject({ status: 'stopped', reason: 'edited', activity: 'Song two', changed: true });
    expect(fakeRock.items.has(204)).toBe(true);
    expect((await preview(revision)).changes).toEqual([{ kind: 'changed', activity: 'Song two' }]);
    expect(await putBack(revision)).toEqual({ status: 'done' });
    expect(fakeRock.value(204, 'DURATION')).toBe('4');
  });

  it('stops at a saved row someone is saving right now', async () => {
    const revision = await begin();
    const lock = await acquireFieldLock(SHEET, 205, 'AUDIO');
    expect(await run(revision)).toMatchObject({ status: 'stopped', reason: 'busy', activity: 'Message' });
    await lock!();
    expect(await run(revision)).toEqual({ status: 'done' });
  });

  it('stops itself when its time is up, says what is left, and goes on from there', async () => {
    const revision = await begin();
    let now = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    fakeRock.post = async (url, body) => {
      if (url === '/ContentChannelItems') now += 8_000;
      return originals.post(url, body);
    };
    expect(await stepReset({ channelId: SHEET, revision })).toEqual({ status: 'working', done: 3, total: 10 });
    expect(await run(revision)).toEqual({ status: 'done' });
    expect(titlesNow()).toEqual(TEMPLATE_TITLES);
  });

  it('stops itself while taking rows out too', async () => {
    const revision = await begin();
    let now = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    fakeRock.del = async (url) => { now += 8_000; return originals.del(url); };
    expect(await stepReset({ channelId: SHEET, revision })).toEqual({ status: 'working', done: 7, total: 10 });
    expect(await run(revision)).toEqual({ status: 'done' });
  });

  it('sent again and at once makes no second copy', async () => {
    const revision = await begin();
    await Promise.all([1, 2, 3].map(() => stepReset({ channelId: SHEET, revision })));
    expect(await stepReset({ channelId: SHEET, revision })).toEqual({ status: 'done' });
    expect(titlesNow()).toEqual(TEMPLATE_TITLES);
  });

  it('asks for the edit gate and the lock at every step', async () => {
    const revision = await begin();
    mockSession.mockResolvedValue(viewerSession());
    expect(await stepReset({ channelId: SHEET, revision })).toMatchObject({ status: 'failed' });
    mockSession.mockResolvedValue(editor() as any);
    const lock = await acquireFieldLock(SHEET, 0, 'reset');
    expect(await stepReset({ channelId: SHEET, revision })).toMatchObject({ status: 'stopped', reason: 'busy' });
    nothingWritten();
    await lock!();
  });

  it('says nothing was changed when the very first write is refused', async () => {
    const revision = await begin();
    fakeRock.post = async () => { throw new Error('Rock API error: 500'); };
    expect(await run(revision)).toMatchObject({ status: 'stopped', reason: 'rock', changed: false });
    expect(await readOpenReset({ channelId: SHEET })).toEqual({ status: 'none' });
    // Nor does it come back as a stopped one when someone deletes an activity later.
    fakeRock.items.delete(206);
    expect(await readOpenReset({ channelId: SHEET })).toEqual({ status: 'none' });
    fakeRock.post = originals.post;
    expect(await start()).toMatchObject({ status: 'started' });
  });

  it('counts a write it cannot check on as done', async () => {
    const revision = await begin();
    const read = fakeRock.get;
    fakeRock.post = async (url, body) => {
      await originals.post(url, body);
      fakeRock.get = async (u, p) => { if (u === '/ContentChannelItems') throw new Error('Rock API error: 503'); return read(u, p); };
      throw new Error('socket hang up');
    };
    expect(await run(revision)).toMatchObject({ status: 'stopped', changed: true });
  });

  it('drops the cached plan after a step that wrote, also a failed one', async () => {
    const revision = await begin();
    expect(fakeDataCache.invalidatedTags).toEqual([]);
    stopAfterDeletes(0);
    await run(revision);
    expect(fakeDataCache.invalidatedTags).toEqual([`v3-plan:${SHEET}`]);
  });

  it('that stopped is open for everyone who may edit, until it is put back', async () => {
    const revision = await begin();
    stopAfterDeletes(2);
    await run(revision);
    fakeRock.del = originals.del;
    mockSession.mockResolvedValue(editor(9, 'Paolo Reyes') as any);
    expect(await readOpenReset({ channelId: SHEET })).toMatchObject({
      status: 'open', revision, kind: 'reset', template: 'Sunday Service', by: 'Ada Editor', running: false, done: 6, total: 10, putBack: revision,
    });
    expect((await preview(revision)).changes).toEqual([]);
    expect(await putBack(revision)).toEqual({ status: 'done' });
    expect(await readOpenReset({ channelId: SHEET })).toEqual({ status: 'none' });
    expect(await stepReset({ channelId: SHEET, revision })).toMatchObject({ status: 'stopped', reason: 'replaced' });
  });
});

describe('the put back', () => {
  it('returns every activity in its order with all it held, and logs one version', async () => {
    const before = contentNow();
    const revision = await reset();
    expect(await putBack(revision)).toEqual({ status: 'done' });
    expect(contentNow()).toEqual(before);
    expect(points()).toHaveLength(2);
    expect(points()[1].summary).toBe('Put the runsheet back from before "Sunday Service". 6 activities came back, 4 removed.');
  });

  it('keeps the id of a row that never left, and names the others as copies of the old ones', async () => {
    const revision = await begin();
    stopAfterDeletes(2);
    await run(revision);
    fakeRock.del = originals.del;
    await putBack(revision);
    expect(rowsNow().map((row) => (row.Id < 300 ? row.Id : Number(row.ForeignKey!.split('-').at(-1))))).toEqual([201, 202, 203, 204, 205, 206]);
    expect(rowsNow().filter((row) => row.Id < 300).map((row) => row.Id)).toEqual([203, 204, 205, 206]);
  });

  it('lists what was added, changed and removed since, and saves it first', async () => {
    const revision = await reset();
    const [welcome, , , sermon] = rowsNow();
    fakeRock.setValue(welcome.Id, 'DURATION', '9');
    fakeRock.items.delete(sermon.Id);
    fakeRock.addItem(SHEET, 700, 90, { ACTIVITYTITLE: '<p>Baptism</p>', DURATION: '15' }, 'Baptism');
    const seen = await preview(revision);
    expect(seen).toMatchObject({ back: 6, go: 4, moved: false });
    expect(seen.changes).toEqual([{ kind: 'added', activity: 'Baptism' }, { kind: 'changed', activity: 'Welcome' }, { kind: 'removed', activity: 'Sermon' }]);
    const asItWas = contentNow();
    const back = await beginPutBack(revision);
    expect(await run(back)).toEqual({ status: 'done' });
    expect(titlesNow()).not.toContain('Baptism');
    // The put back can itself be undone.
    expect(await putBack(back)).toEqual({ status: 'done' });
    expect(contentNow()).toEqual(asItWas);
  });

  it('gives back the item fields Rock held beside the values', async () => {
    const fields = { StartDateTime: '2027-01-10T10:20:00', Content: '<p>Notes</p>', Priority: 3, Status: 1 };
    Object.assign(fakeRock.items.get(205)!, fields);
    const revision = await reset();
    fakeRock.writes = [];
    await putBack(revision);
    expect(fakeRock.writes.find((w: any) => w.method === 'POST' && w.body?.Title === 'Message')!.body).toMatchObject(fields);
  });

  it('lists a whole activity another request left unmarked, and keeps the id of one that never left', async () => {
    fakeRock.items.get(205)!.ForeignKey = 'v3pend:offline-1';
    const revision = await begin();
    stopAfterDeletes(2);
    await run(revision);
    fakeRock.del = originals.del;
    fakeRock.addItem(SHEET, 702, 99, { ACTIVITYTITLE: '<p>Offline add</p>' }, 'Offline add');
    fakeRock.items.get(702)!.ForeignKey = 'v3pend:offline-2';
    expect((await preview(revision)).changes).toEqual([{ kind: 'added', activity: 'Offline add' }]);
    expect(await putBack(revision)).toEqual({ status: 'done' });
    expect(fakeRock.items.has(205)).toBe(true);
  });

  it('stops at an activity that never left and was edited while it runs, keeping the edit', async () => {
    const revision = await begin();
    stopAfterDeletes(2);
    await run(revision);
    fakeRock.del = originals.del;
    const back = await beginPutBack(revision);
    fakeRock.setValue(205, 'DURATION', '99');
    expect(await run(back)).toMatchObject({ status: 'stopped', reason: 'edited', activity: 'Message' });
    expect(fakeRock.value(205, 'DURATION')).toBe('99');
  });

  it('names activities moved or deleted while it runs', async () => {
    const revision = await reset();
    const back = await beginPutBack(revision);
    let deletes = 0;
    fakeRock.del = async (url) => {
      const answer = await originals.del(url);
      if (++deletes === 1) {
        const row = (title: string) => rowsNow().find((r) => r.Title === title)!;
        [row('Doors').Order, row('Message').Order] = [row('Message').Order, row('Doors').Order];
        fakeRock.items.delete(row('Close').Id);
      }
      return answer;
    };
    const end = await run(back);
    expect(end).toMatchObject({ status: 'differs' });
    expect((end as any).activities).toEqual(expect.arrayContaining(['Doors', 'Message', 'Close']));
  });

  it('says when activities were only moved', async () => {
    const revision = await reset();
    const rows = rowsNow();
    [rows[0].Order, rows[1].Order] = [rows[1].Order, rows[0].Order];
    expect(await preview(revision)).toMatchObject({ changes: [], moved: true });
  });

  it('is not started from a list that is no longer true', async () => {
    const revision = await reset();
    const { seen } = await preview(revision);
    fakeRock.setValue(rowsNow()[0].Id, 'DURATION', '9');
    fakeRock.writes = [];
    expect(await startPutBack({ channelId: SHEET, revision, requestKey: newKey(), seen })).toMatchObject({
      status: 'changed', preview: { changes: [{ kind: 'changed', activity: 'Welcome' }] },
    });
    nothingWritten();
    expect(points()).toHaveLength(1);
  });

  it('writes nothing when the runsheet as it is now cannot be saved', async () => {
    const revision = await reset();
    const { seen } = await preview(revision);
    fakeRock.writes = [];
    store.faults.append = () => true;
    expect(await startPutBack({ channelId: SHEET, revision, requestKey: newKey(), seen })).toMatchObject({ status: 'not-saved' });
    nothingWritten();
  });

  it('that ends with another person\'s row there names it and does not call it done', async () => {
    const revision = await reset();
    const back = await beginPutBack(revision);
    fakeRock.addItem(SHEET, 701, 95, { ACTIVITYTITLE: '<p>Late add</p>' }, 'Late add');
    expect(await run(back)).toEqual({ status: 'differs', activities: ['Late add'] });
    expect(fakeRock.items.has(701)).toBe(true);
    // Asked again, as after a lost answer, it still says so.
    expect(await stepReset({ channelId: SHEET, revision: back })).toEqual({ status: 'differs', activities: ['Late add'] });
    expect(await readOpenReset({ channelId: SHEET })).toEqual({ status: 'none' });
  });

  it('that ends with a value Rock did not keep names the activity', async () => {
    const revision = await reset();
    const back = await beginPutBack(revision);
    fakeRock.post = async (url, body) => originals.post(url, url === '/AttributeValues' && body.Value === '88' ? { ...body, Value: '89' } : body);
    expect(await run(back)).toEqual({ status: 'differs', activities: ['Song two'] });
  });

  it('held up by an edit, is started again with that edit listed', async () => {
    const revision = await reset();
    const back = await beginPutBack(revision);
    fakeRock.setValue(rowsNow()[0].Id, 'DURATION', '9');
    expect(await run(back)).toMatchObject({ status: 'stopped', reason: 'edited', activity: 'Welcome' });
    expect((await preview(revision)).changes).toContainEqual({ kind: 'changed', activity: 'Welcome' });
    expect(await putBack(revision)).toEqual({ status: 'done' });
    expect(titlesNow()).toEqual(['Doors', 'Fast Songs', 'Song one', 'Song two', 'Message', 'Close']);
  });

  it('of an even older reset makes no second copy', async () => {
    const before = contentNow();
    const first = await reset();
    await putBack(first);
    const second = await reset();
    await putBack(second);
    expect(await preview(first)).toMatchObject({ changes: [], go: 0 });
    expect(await putBack(first)).toEqual({ status: 'done' });
    expect(contentNow()).toEqual(before);
    const third = await reset();
    expect(third).toBeGreaterThan(second);
    expect(await putBack(first)).toEqual({ status: 'done' });
    expect(contentNow()).toEqual(before);
  });

  it('refuses a revision that saved no runsheet', async () => {
    expect(await previewPutBack({ channelId: SHEET, revision: 77 })).toMatchObject({ status: 'failed', reason: 'not-found' });
  });
});

describe('version history around a reset', () => {
  it('follows an activity that was put back, and restoring an older version makes no second copy', async () => {
    const saved = await saveField({ channelId: SHEET, itemId: 205, field: 'DURATION', baseValue: '35', value: '30' });
    expect(saved).toMatchObject({ status: 'saved' });
    const revision = await reset();
    await putBack(revision);
    const message = rowsNow().find((row) => row.Title === 'Message')!;
    expect(message.Id).toBeGreaterThan(5000);
    expect(await previewAppliedDeletes({ channelId: SHEET, revision: 0 })).toMatchObject({ success: true, comingBack: [], back: { 205: message.Id } });
    expect(await restoreAppliedDeletes({ channelId: SHEET, revision: 0 })).toMatchObject({ success: true, restored: 0 });
    expect(rowsNow()).toHaveLength(6);
  });

  it('does not bring back one by one what a reset took out after an apply had listed it', async () => {
    const snapshot = { activities: [{ itemId: 205, title: '<p>Message</p>', durationMinutes: 35, songItemId: null, attributeValues: {}, afterItemId: 204, position: 4 }] };
    await appendChannelChanges(getV3StoreConfig()!, { channelId: SHEET, actor: { personId: 505, displayName: 'Ada Editor' }, entries: [{ itemId: null, fieldKey: 'apply-point', summary: 'Before changes from 9AM' }], snapshot });
    await reset();
    expect(await previewAppliedDeletes({ channelId: SHEET, revision: 0 })).toMatchObject({ success: true, comingBack: [] });
    expect(await restoreAppliedDeletes({ channelId: SHEET, revision: 0 })).toMatchObject({ success: true, restored: 0 });
    expect(titlesNow()).toEqual(TEMPLATE_TITLES);
  });

  it('never sends the saved runsheet to a browser', async () => {
    await reset();
    const history = await v3GetVersionHistory(SHEET);
    expect(history.snapshots!.map((s) => s.snapshot)).toEqual([{}]);
  });
});
