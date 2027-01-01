import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import type { AuthUser } from '@/types/AuthUser';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { createFakeIndexedDb } from '../__fixtures__/fakeIndexedDb';
import { HOME_COPY_KEY, TAB_SERVICE_KEY, loadHome, loadSavedPlan, loadTabService, saveHome, saveTabService } from '../savedCopies';
import { OFFLINE_DB_NAME, OfflineStore, createMemoryArea, offlineKey, openIndexedDbArea, type KeyValueArea } from '../store';
import type { ConfirmedPerson, HomeCopy } from '../types';

const user = (id: number, over: Partial<AuthUser> = {}): AuthUser => ({
  contact: { id, campusId: 1 },
  rolesMap: { viewer: ['900'], rosteredViewer: ['MNL:2026-12-27:09:00:00'] },
  access: {
    campusIds: [1],
    connectLeaderGroupIds: [],
    regionalLeaderSections: [],
    clusterHeadSections: [],
    departmentHeadSections: [],
    runsheetCampuses: ['MNL', 'BNE'],
    kidsTeamCampuses: ['MNL'],
    growTeamCampuses: ['MNL'],
  },
  ...over,
});

const confirmed = (u: AuthUser): ConfirmedPerson => ({ personId: u.contact!.id, accessStamp: viewerStamp(u)! });

const MARA = confirmed(user(4021));
const BEA = confirmed(user(5150));
const CHANNEL = 2291;
const NOW = new Date('2026-12-27T01:00:00Z'); // 9 AM in Manila.

const HOME: HomeCopy = {
  campus: 'MNL',
  readAt: NOW.toISOString(),
  day: {
    state: 'ready',
    date: '2026-12-27',
    heading: 'Sunday, Dec 27',
    meta: ['Manila', '1 service'],
    cards: [
      {
        id: CHANNEL,
        heading: '9AM',
        meta: 'Crowne · Sunday service',
        serving: { role: 'Camera 1' },
        rundown: { state: 'ready', cues: [{ id: 1, title: 'Huddle', time: '8:00' }] },
        href: '/services/2291',
      },
    ],
  },
};

function planEntry(stamp: string | undefined, over: { confirmedAt?: string; entitled?: boolean } = {}) {
  const plan = fixturePlan({ canEdit: true, entitled: over.entitled ?? true, channelId: CHANNEL });
  plan.keyRoles = plan.keyRoles.map((role) => ({ ...role, people: [{ personId: 7, name: 'Jun', initials: 'J', hasPhoto: true }] }));
  return {
    channelId: CHANNEL,
    plan,
    title: 'Sunday Service',
    sub: 'Sun 27 Dec · Manila',
    songs: {},
    confirmedAt: over.confirmedAt ?? NOW.toISOString(),
    ...(stamp === undefined ? {} : { stamp }),
  };
}

/** A device holding every kind of copy for Mara. */
async function saved(area: KeyValueArea = createMemoryArea()) {
  const store = new OfflineStore(area);
  await store.ensureIdentity(MARA.personId);
  await saveHome(MARA, HOME, store);
  await saveTabService(MARA, { channelId: CHANNEL, timeZone: 'Asia/Manila' }, NOW, store);
  await store.savePlan({ personId: MARA.personId, campus: 'MNL' }, planEntry(MARA.accessStamp));
  return { area, store };
}

const loadAll = async (person: ConfirmedPerson, store: OfflineStore) => [
  await loadHome(person, store),
  await loadTabService(person, NOW, store),
  await loadSavedPlan(person, CHANNEL, store),
];
const NOTHING = [null, null, null];

/** The same area, running `hook` once, just before or after the first call that matches. */
function hooked(area: KeyValueArea, when: 'before' | 'after', method: 'get' | 'put' | 'clear', store: string, hook: () => Promise<unknown>) {
  let armed = false;
  const run = async (name: string, at: string, call: () => Promise<unknown>) => {
    const match = armed && name === method && at === store;
    if (match) armed = false;
    if (match && when === 'before') await hook();
    const result = await call();
    if (match && when === 'after') await hook();
    return result;
  };
  const wrapped = {
    ...area,
    get: (at: never, key: string) => run('get', at, () => area.get(at, key)),
    put: (at: never, key: string, value: unknown, over?: (held: unknown) => boolean) => run('put', at, () => area.put(at, key, value, over)),
    clear: (at: never) => run('clear', at, () => area.clear(at)),
  } as unknown as KeyValueArea;
  return { wrapped, arm: () => (armed = true) };
}

describe('saved copies', () => {
  it('retains a played song key in an offline copy', async () => {
    const { store } = await saved();
    const copy = planEntry(MARA.accessStamp);
    copy.plan.activities[0] = { ...copy.plan.activities[0], songKeys: 'Bb-B', fields: { ...copy.plan.activities[0].fields, SONGKEYS: 'Bb-B' } };
    await store.savePlan({ personId: MARA.personId, campus: 'MNL' }, copy);
    expect((await loadSavedPlan(MARA, CHANNEL, store))?.plan.activities[0]).toMatchObject({ songKeys: 'Bb-B', fields: { SONGKEYS: 'Bb-B' } });
  });
  it('gives the person back what was saved, with the time Home was read', async () => {
    const { store } = await saved();
    expect(await loadHome(MARA, store)).toEqual({ ...HOME, personId: MARA.personId, stamp: MARA.accessStamp });
    expect(await loadTabService(MARA, NOW, store)).toMatchObject({ channelId: CHANNEL, date: '2026-12-27' });
    expect(await loadSavedPlan(MARA, CHANNEL, store)).toMatchObject({ channelId: CHANNEL, stamp: MARA.accessStamp });
    expect(await loadSavedPlan(MARA, 999, store)).toBeNull();
  });

  const access = user(4021).access!;
  it.each<[string, ConfirmedPerson]>([
    ['another person', BEA],
    ['the same person with a lost campus', confirmed(user(4021, { access: { ...access, runsheetCampuses: ['MNL'] } }))],
    ['a lost Kids team', confirmed(user(4021, { access: { ...access, kidsTeamCampuses: [] } }))],
    ['a lost Grow team', confirmed(user(4021, { access: { ...access, growTeamCampuses: [] } }))],
    ['a lost rostered key', confirmed(user(4021, { rolesMap: { viewer: ['900'] } }))],
  ])('gives nothing to %s', async (_name, person) => {
    const { store } = await saved();
    expect(await loadAll(person, store)).toEqual(NOTHING);
  });

  it("gives nothing of one person's records to another who now owns the device", async () => {
    const { area, store } = await saved();
    await area.put('meta', 'identity', { personId: BEA.personId });
    // Even with Bea's own stamp on them, records that name Mara are not Bea's.
    for (const key of await area.keys('plans')) {
      await area.put('plans', key, { ...(await area.get<object>('plans', key)), stamp: BEA.accessStamp });
    }
    expect(await loadAll(BEA, store)).toEqual(NOTHING);
    expect(await loadAll({ ...MARA, accessStamp: BEA.accessStamp }, store)).toEqual(NOTHING);
  });

  it('never shows a copy saved without a stamp, which stays readable offline', async () => {
    const store = new OfflineStore(createMemoryArea());
    await store.ensureIdentity(MARA.personId);
    await store.savePlan({ personId: MARA.personId, campus: 'MNL' }, planEntry(undefined));
    expect(await loadSavedPlan(MARA, CHANNEL, store)).toBeNull();
    expect(await loadSavedPlan({ ...MARA, accessStamp: undefined as unknown as string }, CHANNEL, store)).toBeNull();
    expect(await store.listPlans(MARA.personId)).toHaveLength(1);
  });

  const record = { personId: MARA.personId, stamp: MARA.accessStamp };
  const day = HOME.day as Extract<HomeCopy['day'], { state: 'ready' }>;
  it.each<[string, string, unknown]>([
    ['text', HOME_COPY_KEY, 'junk'],
    ['no day', HOME_COPY_KEY, { ...record, readAt: HOME.readAt }],
    ['no read time', HOME_COPY_KEY, { ...record, day }],
    ['cards that are not a list', HOME_COPY_KEY, { ...record, readAt: HOME.readAt, day: { ...day, cards: {} } }],
    ['a card with no rundown', HOME_COPY_KEY, { ...record, readAt: HOME.readAt, day: { ...day, cards: [{ id: 1 }] } }],
    [
      'a ready card with nothing to open',
      HOME_COPY_KEY,
      { ...record, readAt: HOME.readAt, day: { ...day, cards: [{ ...day.cards[0], href: null }] } },
    ],
    [
      'an empty card with nothing to open',
      HOME_COPY_KEY,
      { ...record, readAt: HOME.readAt, day: { ...day, cards: [{ ...day.cards[0], rundown: { state: 'empty' }, href: null }] } },
    ],
    [
      'a card with no runsheet yet but something to open',
      HOME_COPY_KEY,
      { ...record, readAt: HOME.readAt, day: { ...day, cards: [{ ...day.cards[0], rundown: { state: 'awaiting' } }] } },
    ],
    [
      'a rundown with no cues',
      HOME_COPY_KEY,
      { ...record, readAt: HOME.readAt, day: { ...day, cards: [{ ...day.cards[0], rundown: { state: 'ready' } }] } },
    ],
    ['a tab record with no channel', TAB_SERVICE_KEY, { ...record, date: '2026-12-27', timeZone: 'Asia/Manila' }],
    ['a tab record with a broken zone', TAB_SERVICE_KEY, { ...record, channelId: 1, date: '2026-12-27', timeZone: 'Nowhere/City' }],
    ['a null plan record', offlineKey({ personId: MARA.personId, campus: 'MNL' }, CHANNEL), null],
  ])('reads a damaged record (%s) as no copy', async (_name, key, damaged) => {
    const { area, store } = await saved();
    await area.put('plans', key, damaged);
    const [home, tab, plan] = await loadAll(MARA, store);
    expect(key === HOME_COPY_KEY ? home : key === TAB_SERVICE_KEY ? tab : plan).toBeNull();
  });

  it.each<[string, (store: OfflineStore) => Promise<unknown>]>([
    ['a sign-out', (store) => store.clear()],
    ['another account', (store) => store.ensureIdentity(BEA.personId)],
  ])('gives nothing when %s in another tab lands during the read', async (_name, change) => {
    const { area } = await saved();
    const other = new OfflineStore(area);
    for (const load of [
      (store: OfflineStore) => loadHome(MARA, store),
      (store: OfflineStore) => loadTabService(MARA, NOW, store),
      (store: OfflineStore) => loadSavedPlan(MARA, CHANNEL, store),
    ]) {
      await other.ensureIdentity(MARA.personId);
      await saveHome(MARA, HOME, other);
      await saveTabService(MARA, { channelId: CHANNEL, timeZone: 'Asia/Manila' }, NOW, other);
      await other.savePlan({ personId: MARA.personId, campus: 'MNL' }, planEntry(MARA.accessStamp));
      const { wrapped, arm } = hooked(area, 'after', 'get', 'plans', () => change(other));
      arm();
      expect(await load(new OfflineStore(wrapped))).toBeNull();
    }
  });

  it.each<[string, (store: OfflineStore) => Promise<unknown>]>([
    ['sign-out', (store) => store.clear()],
    ['sign-in of another person', (store) => store.ensureIdentity(BEA.personId)],
  ])('leaves no copy behind when a save crosses a %s', async (_name, change) => {
    const save = async (store: OfflineStore) => {
      await saveHome(MARA, HOME, store);
      await saveTabService(MARA, { channelId: CHANNEL, timeZone: 'Asia/Manila' }, NOW, store);
    };
    // The change lands between the save's identity check and its write.
    for (const one of [
      (store: OfflineStore) => saveHome(MARA, HOME, store),
      (store: OfflineStore) => saveTabService(MARA, { channelId: CHANNEL, timeZone: 'Asia/Manila' }, NOW, store),
    ]) {
      const area = createMemoryArea();
      await new OfflineStore(area).ensureIdentity(MARA.personId);
      const { wrapped, arm } = hooked(area, 'before', 'put', 'plans', () => change(new OfflineStore(area)));
      arm();
      await one(new OfflineStore(wrapped));
      expect(await area.keys('plans')).toEqual([]);
    }
    // The save lands while the change is emptying the device, after the copies were cleared.
    const area = createMemoryArea();
    await new OfflineStore(area).ensureIdentity(MARA.personId);
    const { wrapped, arm } = hooked(area, 'before', 'clear', 'drafts', () => save(new OfflineStore(area)));
    arm();
    await change(new OfflineStore(wrapped));
    expect(await area.keys('plans')).toEqual([]);
  });

  it('removes the Home copy and the tab record on sign-out and on another sign-in', async () => {
    const signedOut = await saved();
    await signedOut.store.clear();
    expect(await signedOut.area.keys('plans')).toEqual([]);

    const switched = await saved();
    await switched.store.ensureIdentity(BEA.personId);
    expect(await switched.area.keys('plans')).toEqual([]);
  });

  it('removes them with clearOfflineData', async () => {
    const factory = createFakeIndexedDb();
    globalThis.indexedDB = factory;
    try {
      await jest.isolateModulesAsync(async () => {
        const { getOfflineStore } = await import('../store');
        const { clearOfflineData } = await import('../OfflineSupport');
        const copies = await import('../savedCopies');
        const { newDocumentForTests } = await import('../deviceTurn');
        await (await getOfflineStore()).ensureIdentity(MARA.personId);
        await copies.saveHome(MARA, HOME);
        await copies.saveTabService(MARA, { channelId: CHANNEL, timeZone: 'Asia/Manila' }, NOW);
        expect(await copies.loadHome(MARA)).not.toBeNull();

        await clearOfflineData();

        expect(factory.raw(OFFLINE_DB_NAME)).not.toContain('view|');
        expect(await copies.loadHome(MARA)).toBeNull();
        expect(await copies.loadTabService(MARA, NOW)).toBeNull();
        // Closes the link to the other tabs, which would keep Node running.
        newDocumentForTests();
      });
    } finally {
      delete (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    }
  });

  it('keeps the database at the version and stores the live release opens, out of its runsheet list', async () => {
    const factory = createFakeIndexedDb();
    const { store } = await saved((await openIndexedDbArea(factory))!);
    expect(factory.version(OFFLINE_DB_NAME)).toBe(1);
    expect((JSON.parse(factory.raw(OFFLINE_DB_NAME)) as [string][]).map(([name]) => name).sort()).toEqual(['drafts', 'meta', 'plans']);
    expect((await store.listPlans(MARA.personId)).map((p) => p.channelId)).toEqual([CHANNEL]);
  });

  it('keeps only that a preacher notes section was shown, and no key role people', async () => {
    const { area, store } = await saved();
    const copy = (await loadSavedPlan(MARA, CHANNEL, store))!;
    expect(copy.plan.notesSectionShown).toBe(true);
    const raw = JSON.stringify(await Promise.all((await area.keys('plans')).map((key) => area.get('plans', key))));
    expect(raw).not.toMatch(/rooted-3\.pdf|preacherNotes|hasPhoto|initials/);
    expect(copy.plan.keyRoles.filter((role) => 'people' in role)).toEqual([]);

    // Saving the copy again (an offline draft does) keeps the mark; without the section there is none.
    await store.savePlan({ personId: MARA.personId, campus: 'MNL' }, { ...planEntry(MARA.accessStamp), plan: copy.plan });
    expect((await loadSavedPlan(MARA, CHANNEL, store))!.plan.notesSectionShown).toBe(true);
    await store.savePlan({ personId: MARA.personId, campus: 'MNL' }, planEntry(MARA.accessStamp, { entitled: false }));
    expect((await loadSavedPlan(MARA, CHANNEL, store))!.plan.notesSectionShown).toBeUndefined();
  });

  it('finds a runsheet under any campus, the newest confirmation first', async () => {
    const { store } = await saved();
    const later = '2026-12-27T02:00:00.000Z';
    await store.savePlan({ personId: MARA.personId, campus: 'BNE' }, planEntry(MARA.accessStamp, { confirmedAt: later }));
    expect(await loadSavedPlan(MARA, CHANNEL, store)).toMatchObject({ campus: 'BNE', confirmedAt: later });
  });

  it('keeps the tab service for its campus-local day only', async () => {
    const { store } = await saved();
    // 11:59 PM on the 27th in Manila, then midnight.
    expect(await loadTabService(MARA, new Date('2026-12-27T15:59:00Z'), store)).toMatchObject({ channelId: CHANNEL });
    expect(await loadTabService(MARA, new Date('2026-12-27T16:00:00Z'), store)).toBeNull();
    // Brisbane is already on the 28th at 11 PM Manila time, and dates its own service that day.
    const late = new Date('2026-12-27T15:00:00Z');
    await saveTabService(MARA, { channelId: 7, timeZone: 'Australia/Brisbane' }, late, store);
    expect(await loadTabService(MARA, late, store)).toMatchObject({ channelId: 7, date: '2026-12-28' });
  });

  it('leaves the last good Home in place when a read failed, and keeps a day with no service', async () => {
    const { store } = await saved();
    await saveHome(MARA, { campus: 'MNL', readAt: HOME.readAt, day: { state: 'error', campusName: 'Manila' } }, store);
    expect((await loadHome(MARA, store))?.day).toEqual(HOME.day);
    await saveHome(MARA, { ...HOME, day: { state: 'none', campusName: 'Manila' } }, store);
    expect((await loadHome(MARA, store))?.day).toEqual({ state: 'none', campusName: 'Manila' });
  });

  it('does not replace a Home with one read before it, except under other access', async () => {
    const { store } = await saved();
    const older = { ...HOME, day: { state: 'none', campusName: 'Older' } as const, readAt: new Date(Date.parse(HOME.readAt) - 1).toISOString() };
    await saveHome(MARA, older, store);
    expect(await loadHome(MARA, store)).toMatchObject(HOME);
    const changed = { ...MARA, accessStamp: `${MARA.accessStamp}-changed` };
    await saveHome(changed, older, store);
    expect(await loadHome(changed, store)).toMatchObject(older);
  });

  it('keeps the newer Home when another tab saves it just before an older one is written', async () => {
    const area = createMemoryArea();
    const other = new OfflineStore(area);
    await other.ensureIdentity(MARA.personId);
    const newer = { ...HOME, readAt: new Date(Date.parse(HOME.readAt) + 1).toISOString() };
    const { wrapped, arm } = hooked(area, 'before', 'put', 'plans', () => saveHome(MARA, newer, other));
    arm();
    await saveHome(MARA, HOME, new OfflineStore(wrapped));
    expect((await loadHome(MARA, other))?.readAt).toBe(newer.readAt);
  });

  describe('fails soft', () => {
    const tryAll = async (store: OfflineStore | Promise<OfflineStore>) => {
      await expect(saveHome(MARA, HOME, store)).resolves.toBeUndefined();
      await expect(saveTabService(MARA, { channelId: CHANNEL, timeZone: 'Asia/Manila' }, NOW, store)).resolves.toBeUndefined();
      expect(await loadHome(MARA, store)).toBeNull();
      expect(await loadTabService(MARA, NOW, store)).toBeNull();
      expect(await loadSavedPlan(MARA, CHANNEL, store)).toBeNull();
    };

    it('when the device has no storage', async () => {
      await jest.isolateModulesAsync(async () => {
        const { getOfflineStore } = await import('../store');
        const store = await getOfflineStore();
        expect(store.onDevice).toBe(false);
        await store.ensureIdentity(MARA.personId);
        await tryAll(store);
      });
    });

    it('when storage is full', async () => {
      const factory = createFakeIndexedDb();
      const store = new OfflineStore((await openIndexedDbArea(factory))!);
      await store.ensureIdentity(MARA.personId);
      factory.failWrites = true;
      await tryAll(store);
    });

    it('when storage is refused', async () => {
      const refuse = () => Promise.reject(new Error('SecurityError'));
      await tryAll(new OfflineStore({ ...createMemoryArea(), get: refuse, put: refuse, keys: refuse }));
      await tryAll(Promise.reject(new Error('SecurityError')));
    });
  });
});
