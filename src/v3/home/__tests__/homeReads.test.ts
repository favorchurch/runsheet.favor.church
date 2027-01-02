import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { getServerSession } from '@/auth0-hooks/server/getServerSession';
import { resolvePageUser } from '@/components/auth/resolvePageUser';
import HomePage from '@/app/(v3)/page';
import ServiceWorkspacePage from '@/app/(v3)/services/[channelId]/page';
import { clearRosterScheduleMapCache } from '@/server-actions/internal/rockRosterQueries';
import { getRockRosterRole, ROCK_ROSTER_ROLES } from '@/lib/rockRosterRoles';
import { requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { ROSTER_CACHE_SECONDS } from '@/server-actions/v3/internal/rosterCache';
import { rockPost, rockPut } from '@/server-actions/internal/rockFetch';
import { rockGetRosterAssignments } from '@/server-actions/rockGetRosterAssignments';
import { readRolePeople } from '@/server-actions/v3/keyRoles/roleRock';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';

/*
 * Issue 644: what opening Home and loading its runsheets ahead ask of Rock, with the app's own server code and
 * only Rock's answers, the sign-in lookup and Next's cache stood in for.
 */
const mockCache = new Map<string, { at: number; json: string; tags: string[] }>();
/** Reads Next makes behind an answer it has already given. */
const mockBehind: Promise<unknown>[] = [];
/** Every read of the cache, by its key parts. */
const mockCacheReads: string[] = [];
jest.mock('next/cache', () => ({
  // As Next's data cache: an entry past its time is served once more and read again behind the answer; an error is not kept.
  unstable_cache: (fn: any, keys: string[], opts: any) => async (...args: any[]) => {
    const key = JSON.stringify([keys, args]);
    mockCacheReads.push(keys.join());
    const hit = mockCache.get(key);
    const fill = async () => {
      const value = await fn(...args);
      mockCache.set(key, { at: Date.now(), json: JSON.stringify(value), tags: opts?.tags ?? [] });
      return value;
    };
    if (!hit) return fill();
    if (opts?.revalidate && Date.now() - hit.at >= opts.revalidate * 1000) mockBehind.push(fill().catch(() => undefined));
    return JSON.parse(hit.json);
  },
  revalidateTag: (tag: string) => {
    for (const [key, entry] of mockCache) if (entry.tags.includes(tag)) mockCache.delete(key);
  },
  revalidatePath: jest.fn(),
}));
jest.mock('@/constants/server', () => ({ ...jest.requireActual<any>('@/constants/server'), ROCK_API_URL: 'https://rock.test.invalid/api', ROCK_API_KEY: 'x', ROCK_FETCH_REVALIDATE_SECONDS: 30 }));
jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({ assertAuthenticated: jest.fn() }));
jest.mock('@/auth0-hooks/server/getServerSession', () => ({ getServerSession: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/components/auth/resolvePageUser', () => ({ resolvePageUser: jest.fn() }));
jest.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error('redirect ' + to); }, unstable_rethrow: () => undefined }));
jest.mock('@/v3/home/home-day.css', () => ({}));
jest.mock('@/v3/roster/roster.css', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/actions/actions.css', () => ({}));
jest.mock('@/v3/arrival/home/HomeArrival', () => ({ HomeArrival: () => null }));
jest.mock('@/v3/arrival/runsheet/RunsheetStage', () => ({ RunsheetArrived: () => null, RunsheetReadFailed: () => null }));
jest.mock('@/v3/offline/ConnectedOfflineWorkspace', () => ({ ConnectedOfflineWorkspace: () => null }));
jest.mock('@/v3/workspace/ConnectedWorkspace', () => ({ ConnectedWorkspace: () => null }));
jest.mock('@/v3/workspace/states', () => ({ WorkspaceError: () => null, WorkspaceNoAccess: () => null }));

const TIMES = ['9AM', '11AM', '3PM'];
const channel = (i: number) => ({ Id: 41 + i, Name: 'MNL Crowne // January 3, 2027 // ' + TIMES[i], ContentChannelTypeId: 13, Guid: null });
const LOCATIONS = ROCK_ROSTER_ROLES.flatMap((r) => r.locationIds.map((l) => ({ g: r.groupId, l })));
const ids = (f: string, p: string) => [...f.matchAll(new RegExp('(?<![A-Za-z])' + p + ' eq (\\d+)', 'g'))].map((m) => Number(m[1]));

/** The nickname Rock has for everyone. */
let nickname = 'Ana';
/** Added to the person on each slot: other people are rostered than before. */
let others = 0;
/** What Rock answers instead, for the paths given here. */
let broken: Record<string, () => Response> = {};

/** What Rock answers. */
function rock(path: string, q: URLSearchParams): unknown {
  const f = q.get('$filter') ?? '';
  const one = /^\/ContentChannels\/(\d+)$/.exec(path);
  if (one) return { ...channel(Number(one[1]) - 41), AttributeValues: {} };
  if (path === '/ContentChannels') return [0, 1, 2].map(channel);
  if (path === '/ContentChannelItems') {
    if (f.startsWith('ContentChannelId eq 18')) return [{ Id: ids(f, 'Id')[0], Title: 'Song', Content: '' }];
    const id = ids(f, 'ContentChannelId')[0];
    return Array.from({ length: 12 }, (_, n) => ({ Id: id * 100 + n, Title: 'Cue ' + n, Order: n, AttributeValues: { ACTIVITYTITLE: { Value: 'Cue ' + n }, DURATION: { Value: '5' }, ...(n < 4 ? { SONGITEMID: { Value: String(900 + n) } } : {}) } }));
  }
  if (path === '/Attributes') return ['ACTIVITYTITLE', 'DURATION', 'SONGITEMID'].map((Key, n) => ({ Id: n + 1, Key, Name: Key, FieldTypeId: 1 }));
  if (path === '/GroupLocations') return LOCATIONS.filter((x) => x.g === ids(f, 'GroupId')[0]).map((x) => ({ GroupId: x.g, LocationId: x.l, Schedules: TIMES.map((t, i) => ({ Id: 560 + i, Name: 'MNL Crowne ' + t })) }));
  if (path === '/AttendanceOccurrences') {
    // Every service of the date, unless the read names one. Someone else is on each slot of each service.
    const schedules = ids(f, 'ScheduleId').length ? ids(f, 'ScheduleId') : [560, 561, 562];
    return schedules.flatMap((s) => ids(f, 'LocationId').map((l) => ({ Id: s * 1000 + l, GroupId: LOCATIONS.find((x) => x.l === l)!.g, LocationId: l, ScheduleId: s })));
  }
  if (path === '/Attendances') return ids(f, 'OccurrenceId').map((o) => ({ Id: o, OccurrenceId: o, RSVP: 1, PersonAliasId: o + others, RequestedToAttend: true }));
  if (path === '/PersonAlias') return ids(f, 'Id').map((n) => ({ Id: n, PersonId: n }));
  if (path === '/People') return ids(f, 'Id').map((n) => ({ Id: n, NickName: nickname, LastName: 'P' + n }));
  return [];
}

let reads: string[] = [];
let written: string[] = [];
const fetched = new Map<string, { at: number; text: string }>();
beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2027-01-01T02:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'performance'] });
  mockCache.clear();
  mockBehind.length = 0;
  mockCacheReads.length = 0;
  reads = [];
  written = [];
  nickname = 'Ana';
  others = 0;
  broken = {};
  fetched.clear();
  clearRosterScheduleMapCache();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  signIn(true);
  global.fetch = (async (raw: string, init: any) => {
    const url = new URL(raw);
    const path = url.pathname.replace('/api', '');
    const ttl = init.cache === 'no-store' ? 0 : (init.next?.revalidate ?? 0) * 1000;
    const hit = fetched.get(raw);
    if (ttl && hit && Date.now() - hit.at < ttl) return new Response(hit.text);
    if (init.method !== 'GET') {
      written.push(path);
      // Rock answers these with no body.
      if (/^\/Attendances\/ScheduledPerson(Remove|Confirm|Decline)$/.test(path)) return new Response(null, { status: 204 });
      return new Response('1');
    }
    // Rock's server refuses an address over 2048 bytes.
    expect(raw.length).toBeLessThan(1500);
    reads.push(path);
    if (broken[path]) return broken[path]();
    const text = JSON.stringify(rock(path, url.searchParams));
    if (ttl) fetched.set(raw, { at: Date.now(), text });
    return new Response(text);
  }) as never;
});

const count = (list: string[]) => list.reduce<Record<string, number>>((n, p) => ({ ...n, [p]: (n[p] ?? 0) + 1 }), {});
async function take(work: () => Promise<unknown>) {
  reads = [];
  await work();
  await Promise.all(mockBehind.splice(0));
  return { total: reads.length, ...count(reads) };
}
const home = async () => {
  // The day's part of the page; the Roster badge's number is beside it.
  const [arrival] = ((await HomePage()) as any).props.children;
  const day: any = await arrival.props.day;
  expect(day.cards.map((c: any) => [c.href, c.rundown.state])).toEqual([41, 42, 43].map((id) => ['/services/' + id + '?from=home', 'ready']));
};
const preload = async () => {
  for (const id of [41, 42, 43]) {
    const el: any = await ServiceWorkspacePage({ params: Promise.resolve({ channelId: String(id) }), searchParams: Promise.resolve({ from: 'home' }) });
    const plan = el.props.children.props.plan;
    expect(plan.activities).toHaveLength(12);
    expect(plan.keyRoles.length).toBeGreaterThan(0);
  }
};

const wait = (seconds: number) => jest.setSystemTime(Date.now() + seconds * 1000);

function signIn(edit: boolean, campus = 'MNL', grow?: 'growEditor' | 'growViewer') {
  const session = {
    personId: 505,
    personIds: [505],
    contact: { id: 505, fullName: 'A B', campusId: 1 },
    rolesMap: { ...(edit ? { editor: ['1'], viewer: ['1'] } : { viewer: ['1'] }), ...(grow ? { [grow]: ['1'] } : {}) },
    access: { campusIds: [], runsheetCampuses: [campus], runsheetEditCampuses: edit ? [campus] : [] },
  };
  jest.mocked(getServerSession).mockResolvedValue({ user: {} } as never);
  jest.mocked(resolvePageUser).mockResolvedValue(session as never);
  jest.mocked(getRockSession).mockResolvedValue(session as never);
}

const names = async (id = 41) => {
  const result = await getServicePlan(id);
  if (!result.success) throw new Error(result.error);
  return result.plan.keyRoles.flatMap((role) => role.people?.map((p) => p.name) ?? []);
};
const rosterReads = () => reads.filter((path) => ['/AttendanceOccurrences', '/Attendances', '/PersonAlias', '/People'].includes(path)).length;

describe('Rock reads of loading three services ahead', () => {
  // A sign-in lookup, Home's own reads and the shared plans are the same with and without it.
  it.each([
    ['an editor', true, { first: 29, soon: 6, later: 24 }],
    ['a viewer', false, { first: 26, soon: 3, later: 21 }],
  ])('are counted for %s', async (_who, edit, expected) => {
    signIn(edit);
    await take(home);
    const first = await take(preload);
    expect(first).toMatchObject({ total: expected.first, '/AttendanceOccurrences': 2, '/Attendances': 4, '/PersonAlias': 4, '/People': 4 });

    wait(10);
    await take(home);
    const soon = await take(preload);
    expect(soon.total).toBe(expected.soon);
    // Main's limit (2026-12-30): at most 1 a service for a viewer and 2 for an editor.
    expect(soon.total).toBeLessThanOrEqual(3 * (edit ? 2 : 1));
    expect(soon).toEqual({ total: soon.total, ...Object.fromEntries([41, 42, 43].map((id) => ['/ContentChannels/' + id, edit ? 2 : 1])) });

    wait(60);
    await take(home);
    expect((await take(preload)).total).toBe(expected.later);
  });

  // The live access check also reads /Schedules for them. Main allowed that read (2026-12-30): 3 a service for an editor, 2 for a viewer.
  it.each([
    ['an editor', true, 'growEditor', 32, 3],
    ['a viewer', false, 'growViewer', 29, 2],
  ] as const)('are one more a service for %s who also has a Grow role', async (_who, edit, grow, firstOpen, each) => {
    signIn(edit, 'MNL', grow);
    await take(home);
    expect((await take(preload)).total).toBe(firstOpen);
    wait(10);
    await take(home);
    const soon = await take(preload);
    expect(soon).toMatchObject({ total: 3 * each, '/Schedules': 3 });
  });

  it.each([['an editor', true], ['a viewer', false]])('are no more for reading old names again than for a tap, for %s', async (_who, edit) => {
    signIn(edit);
    const tap = () => ServiceWorkspacePage({ params: Promise.resolve({ channelId: '41' }), searchParams: Promise.resolve({ from: 'home' }) });
    const at = async (work: () => Promise<unknown>) => {
      mockCache.clear();
      fetched.clear();
      await take(home);
      await take(preload);
      wait(40);
      return take(work);
    };
    const tapped = await at(tap);
    const reread = await at(() => getServicePlan(41));
    expect(tapped.total).toBeGreaterThan(0);
    for (const [path, n] of Object.entries(reread)) expect([path, n <= ((tapped as Record<string, number>)[path] ?? 0)]).toEqual([path, true]);
  });

  it('cost one runsheet opened alone the roster of the whole date, once', async () => {
    await names();
    expect(rosterReads()).toBe(14);
    reads = [];
    await names();
    await names(42);
    expect(rosterReads()).toBe(0);
  });

  it('send nothing to Rock but reads', async () => {
    await take(preload);
    expect(reads.length).toBeGreaterThan(0);
    expect(written).toEqual([]);
  });
});

describe('the shared roster of a date', () => {
  it('gives each service its own people only', async () => {
    const seen = new Map<number, string[]>();
    for (const id of [41, 42, 43]) seen.set(id, await names(id));
    for (const [i, id] of [41, 42, 43].entries()) {
      expect(seen.get(id)!.length).toBeGreaterThan(5);
      // Person ids are the schedule's id and the slot's, so a name says whose service it is.
      expect(seen.get(id)!.every((name) => name.startsWith(`Ana P${560 + i}`))).toBe(true);
    }
    expect(mockCacheReads.filter((key) => key === 'v3-roster-day')).toHaveLength(3);
    expect([...mockCache.keys()].filter((key) => key.includes('v3-roster-day'))).toHaveLength(1);
  });

  it('is not touched for someone who may not see the runsheet', async () => {
    await names();
    signIn(false, 'BNE');
    mockCacheReads.length = 0;
    await expect(getServicePlan(41)).resolves.toMatchObject({ success: false });
    expect(mockCacheReads).toEqual([]);
  });

  it('is read only after the live access check answered', async () => {
    let answer!: () => void;
    const real = global.fetch;
    global.fetch = (async (raw: string, init: any) => {
      if (String(raw).endsWith('/ContentChannels/41')) await new Promise<void>((resolve) => { answer = resolve; });
      return real(raw, init);
    }) as never;
    const opening = getServicePlan(41);
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
    expect(mockCacheReads).toEqual([]);
    global.fetch = real;
    answer();
    await expect(opening).resolves.toMatchObject({ success: true });
    expect(mockCacheReads).toContain('v3-roster-day');
  });

  it.each([
    ['a person taken off', () => rockPut('/Attendances/ScheduledPersonRemove', { attendanceId: 1 })],
    ['an assignment accepted', () => rockPut('/Attendances/ScheduledPersonConfirm', { attendanceId: 1 })],
    ['an assignment declined', () => rockPut('/Attendances/ScheduledPersonDecline', { attendanceId: 1 })],
    ['a person added', () => rockPut('/Attendances/ScheduledPersonAddConfirmed', { personId: 1, attendanceOccurrenceId: 1 })],
    ['a slot opened', () => rockPost('/AttendanceOccurrences', { GroupId: 1 })],
  ])('is read again at once after %s in Runsheet', async (_what, write) => {
    expect((await names())[0]).toMatch(/^Ana/);
    nickname = 'Bea';
    expect((await names())[0]).toMatch(/^Ana/);
    await write();
    expect((await names())[0]).toMatch(/^Bea/);
  });

  it.each(['Remove', 'Confirm', 'Decline'])('is not kept from a read that began before a write (%s) and ended after it', async (write) => {
    const real = global.fetch;
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    let reached!: () => void;
    const reading = new Promise<void>((resolve) => { reached = resolve; });
    global.fetch = (async (raw: string, init: any) => {
      // Rock has answered with those from before; the answer is still on its way.
      const response = await real(raw, init);
      if (init.method === 'GET' && new URL(raw).pathname.endsWith('/Attendances')) {
        reached();
        await held;
      }
      return response;
    }) as never;
    const opening = names();
    await reading;
    global.fetch = real;
    others = 9_000_000;
    await rockPut(`/Attendances/ScheduledPerson${write}`, { attendanceId: 1 });
    release();
    expect((await opening)[0]).toMatch(/^Ana P56/);
    expect((await names())[0]).toMatch(/^Ana P95/);
    reads = [];
    expect((await names())[0]).toMatch(/^Ana P95/);
    expect(rosterReads()).toBe(0);
  });

  it.each([
    ['refused by Rock', async () => new Response('busy', { status: 500 })],
    ['cut off', async () => { throw new TypeError('fetch failed'); }],
  ])('is read again at once after a write that was %s, since Rock may hold it', async (_what, fail) => {
    await names();
    nickname = 'Bea';
    const real = global.fetch;
    global.fetch = fail as never;
    await expect(rockPut('/Attendances/ScheduledPersonDecline', { attendanceId: 1 })).rejects.toThrow();
    global.fetch = real;
    expect((await names())[0]).toMatch(/^Bea/);
  });

  it('comes with its age at the answer', async () => {
    const age = async () => {
      const result = await getServicePlan(41);
      return result.success && result.plan.rosterAgeMs;
    };
    expect(await age()).toBe(0);
    wait(12);
    expect(await age()).toBe(12_000);
  });

  it('is never what a write or its checks read', async () => {
    await names();
    nickname = 'Bea';
    mockCacheReads.length = 0;
    const live = await rockGetRosterAssignments(channel(0).Name);
    expect(live.roles[0].people[0].name).toMatch(/^Bea/);
    const role = getRockRosterRole('Roster: Service Director')!;
    const [onRole] = await readRolePeople({ role, scheduleId: 560, isoDate: '2027-01-03', locationIds: role.locationIds });
    expect(onRole.name).toMatch(/^Bea/);
    expect(mockCacheReads).toEqual([]);
  });

  it('answers with no name older than 30 seconds, also after a quiet hour', async () => {
    await names();
    nickname = 'Bea';
    wait(ROSTER_CACHE_SECONDS);
    // Next itself would hand out the old entry here, and an hour later too.
    wait(3600);
    reads = [];
    expect((await names())[0]).toMatch(/^Bea/);
    // The read Next started behind the old entry is the one that is waited for, not a second one.
    expect(rosterReads()).toBe(14);
    await Promise.all(mockBehind.splice(0));
    reads = [];
    expect((await names())[0]).toMatch(/^Bea/);
    expect(rosterReads()).toBe(0);
  });

  it.each([
    ['an error', () => new Response('down', { status: 500 })],
    ['an empty answer', () => new Response('')],
    ['an answer that is no list', () => new Response('{"Message":"busy"}')],
  ])('keeps nothing of a read that got %s', async (_what, answer) => {
    broken = { '/Attendances': answer };
    const failed = await getServicePlan(41);
    expect(failed.success && failed.plan.keyRoles.every((role) => role.state === 'unavailable')).toBe(true);
    expect(failed.success && failed.plan.readIncomplete).toBe(true);
    broken = {};
    expect((await names())[0]).toMatch(/^Ana/);
    const whole = await getServicePlan(41);
    expect(whole.success && 'readIncomplete' in whole.plan).toBe(false);
  });

  it('says the roster cannot be read, not the old names, when an old entry cannot be replaced', async () => {
    await names();
    wait(3600);
    broken = { '/Attendances': () => new Response('down', { status: 500 }) };
    const failed = await getServicePlan(41);
    expect(failed.success && failed.plan.keyRoles.every((role) => role.state === 'unavailable')).toBe(true);
  });

  it('checks the access of a repeat open live', async () => {
    await names();
    reads = [];
    await requireV3ChannelViewAccess(41);
    expect(reads).toEqual(['/ContentChannels/41']);
  });
});
