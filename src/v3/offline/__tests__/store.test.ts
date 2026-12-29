import type { ServicePlan } from '@/lib/v3/plan/types';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { createDraft, recordField } from '../draft';
import { OFFLINE_DB_NAME, OfflineStore, createMemoryArea, offlineKey, openIndexedDbArea, toCachedServicePlan } from '../store';
import { createFakeIndexedDb } from '../__fixtures__/fakeIndexedDb';

const MARA = { personId: 4021, campus: 'MNL' };
const BEA = { personId: 5150, campus: 'MNL' };

function entitledPlan(): ServicePlan {
  const plan = fixturePlan({ canEdit: true, entitled: true });
  // A restricted field that slipped into an activity must not be kept either.
  plan.activities[0] = { ...plan.activities[0], fields: { ACTIVITYTITLE: 'Runsheet Huddle', PreacherNotes: 'secret outline' } };
  return plan;
}

function entry(plan: ServicePlan) {
  return { channelId: plan.channelId, plan, title: 'Sunday Service', sub: 'Sun 13 Dec · Manila', songs: {}, confirmedAt: plan.loadedAt };
}

describe('offline store', () => {
  it('keeps a plan per person and campus, without preacher notes or restricted fields', async () => {
    const area = createMemoryArea();
    const store = new OfflineStore(area);
    await store.ensureIdentity(MARA.personId);
    const plan = entitledPlan();
    expect(plan.preacherNotes).toHaveLength(1);

    await store.savePlan(MARA, entry(plan));

    expect(await area.keys('plans')).toEqual([offlineKey(MARA, plan.channelId)]);
    expect(offlineKey(MARA, plan.channelId)).toBe('4021|MNL|2291');
    const raw = JSON.stringify(await area.get('plans', offlineKey(MARA, plan.channelId)));
    expect(raw).not.toContain('preacherNotes');
    expect(raw).not.toContain('rooted-3.pdf');
    expect(raw).not.toContain('secret outline');
    const cached = await store.loadPlan(MARA, plan.channelId);
    expect(cached?.plan.activities).toHaveLength(plan.activities.length);
    expect(cached?.plan.activities[0].fields).toEqual({ ACTIVITYTITLE: 'Runsheet Huddle' });
    // Another campus is another key.
    expect(await store.loadPlan({ ...MARA, campus: 'BNE' }, plan.channelId)).toBeNull();
  });

  it('never caches preacher notes kept in an offline draft base', async () => {
    const area = createMemoryArea();
    const store = new OfflineStore(area);
    await store.ensureIdentity(MARA.personId);
    const plan = entitledPlan();
    const draft = recordField(createDraft(MARA, plan.channelId, plan as never), {
      itemId: 1,
      field: 'DESCRIPTION',
      value: 'x',
      loaded: '',
    });
    await store.saveDraft({ ...draft, fields: [...draft.fields, { ...draft.fields[0], key: '1|PREACHERNOTES', field: 'PREACHERNOTES' }] });
    const raw = JSON.stringify(await area.get('drafts', offlineKey(MARA, plan.channelId)));
    expect(raw).not.toContain('rooted-3.pdf');
    expect(raw).not.toContain('PREACHERNOTES');
    expect((await store.loadDraft(MARA, plan.channelId))?.fields).toHaveLength(1);
  });

  it('clears every plan and draft when a different person signs in', async () => {
    const store = new OfflineStore(createMemoryArea());
    await store.ensureIdentity(MARA.personId);
    const plan = fixturePlan({ canEdit: true });
    await store.savePlan(MARA, entry(plan));
    await store.saveDraft(
      recordField(createDraft(MARA, plan.channelId, plan), { itemId: 1, field: 'DESCRIPTION', value: 'x', loaded: '' }),
    );

    expect(await store.ensureIdentity(MARA.personId)).toBe(false);
    expect(await store.loadPlan(MARA, plan.channelId)).not.toBeNull();

    expect(await store.ensureIdentity(BEA.personId)).toBe(true);
    expect(await store.currentPersonId()).toBe(BEA.personId);
    expect(await store.listPlans(MARA.personId)).toEqual([]);
    expect(await store.loadPlan(MARA, plan.channelId)).toBeNull();
    // Even read back as Bea, nothing of Mara's is left.
    await store.ensureIdentity(MARA.personId);
    expect(await store.loadPlan(MARA, plan.channelId)).toBeNull();
    expect(await store.loadDraft(MARA, plan.channelId)).toBeNull();
  });

  it('ignores writes and reads for anyone but the current person', async () => {
    const store = new OfflineStore(createMemoryArea());
    const plan = fixturePlan({ canEdit: false });
    // Nobody signed in on this device yet.
    await store.savePlan(MARA, entry(plan));
    await store.ensureIdentity(MARA.personId);
    expect(await store.loadPlan(MARA, plan.channelId)).toBeNull();

    await store.savePlan(BEA, entry(plan));
    await store.saveDraft(createDraft(BEA, plan.channelId, plan));
    expect(await store.listPlans(BEA.personId)).toEqual([]);
    expect(await store.loadDraft(BEA, plan.channelId)).toBeNull();
  });

  it('clear() removes everything, including whose copy it was (sign-out)', async () => {
    const store = new OfflineStore(createMemoryArea());
    await store.ensureIdentity(MARA.personId);
    const plan = fixturePlan({ canEdit: true });
    await store.savePlan(MARA, entry(plan));
    await store.clear();
    expect(await store.currentPersonId()).toBeNull();
    await store.ensureIdentity(MARA.personId);
    expect(await store.listPlans(MARA.personId)).toEqual([]);
  });

  it("lists plans newest confirmation first, only the person's own", async () => {
    const store = new OfflineStore(createMemoryArea());
    await store.ensureIdentity(MARA.personId);
    const older = fixturePlan({ canEdit: true, channelId: 11 });
    const newer = fixturePlan({ canEdit: true, channelId: 12 });
    await store.savePlan(MARA, { ...entry(older), confirmedAt: '2026-12-12T01:00:00.000Z' });
    await store.savePlan(MARA, { ...entry(newer), confirmedAt: '2026-12-13T01:00:00.000Z' });
    expect((await store.listPlans(MARA.personId)).map((p) => p.channelId)).toEqual([12, 11]);
  });

  it('toCachedServicePlan drops preacher notes and keeps the rest', () => {
    const plan = fixturePlan({ canEdit: true, entitled: true });
    const cached = toCachedServicePlan(plan);
    expect('preacherNotes' in cached).toBe(false);
    expect(cached.activities).toEqual(plan.activities);
    expect(plan.preacherNotes).toBeDefined();
  });

  it('toCachedServicePlan drops key role people and photo flags and keeps the names', () => {
    const plan = fixturePlan({ canEdit: true });
    const people = [{ personId: 7, name: 'Mara Santos', initials: 'MS', hasPhoto: true }];
    plan.keyRoles = plan.keyRoles.map((role) => ({ ...role, people }));
    const cached = toCachedServicePlan(plan);
    expect(JSON.stringify(cached)).not.toMatch(/hasPhoto|initials|"people":\[\{"personId"/);
    expect(cached.keyRoles.map(({ role, value }) => [role, value])).toEqual(plan.keyRoles.map(({ role, value }) => [role, value]));
    expect(plan.keyRoles[0].people).toEqual(people);
  });
});

describe('saved copies of a runsheet', () => {
  it.each<[string, (store: OfflineStore) => Promise<unknown>]>([
    ['sign-out', (store) => store.clear()],
    ['sign-in of another person', (store) => store.ensureIdentity(BEA.personId)],
  ])('leaves no plan behind when its save crosses a %s', async (_name, change) => {
    const area = createMemoryArea();
    const other = new OfflineStore(area);
    await other.ensureIdentity(MARA.personId);
    const plan = fixturePlan({ canEdit: true });
    // The other tab's change lands between the save's identity check and its write.
    const store = new OfflineStore({
      ...area,
      put: async (name, key, value) => {
        if (name === 'plans') await change(other);
        await area.put(name, key, value);
      },
    });

    await store.savePlan(MARA, entry(plan));

    expect(await area.keys('plans')).toEqual([]);
  });

  it('reads a copy that has lost any part of its shape as no copy', async () => {
    // Required here, so the rest of this file loads without the module.
    const { loadSavedPlan } = jest.requireActual<{
      loadSavedPlan: (person: { personId: number; accessStamp: string }, channelId: number, store: OfflineStore) => Promise<unknown>;
    }>('../savedCopies');
    const area = createMemoryArea();
    const store = new OfflineStore(area);
    await store.ensureIdentity(MARA.personId);
    const plan = toCachedServicePlan(fixturePlan({ canEdit: true }));
    const whole = { ...entry(fixturePlan({ canEdit: true })), ...MARA, plan, stamp: 'stamp' };
    const load = async (record: unknown) => {
      await area.put('plans', offlineKey(MARA, plan.channelId), record);
      return loadSavedPlan({ personId: MARA.personId, accessStamp: 'stamp' }, plan.channelId, store);
    };
    expect(await load(whole)).not.toBeNull();

    const damaged = [
      { channelId: 1 },
      { title: undefined },
      { sub: undefined },
      { confirmedAt: 'yesterday' },
      { songs: undefined },
      { plan: { ...plan, channelId: 1 } },
      { plan: { ...plan, activities: undefined } },
      { plan: { ...plan, columns: undefined } },
      { plan: { ...plan, keyRoles: undefined } },
    ];
    for (const part of damaged) expect([part, await load({ ...whole, ...part })]).toEqual([part, null]);
  });
});

describe('IndexedDB area', () => {
  it('creates its stores and reads back what it wrote, in the shared database', async () => {
    const factory = createFakeIndexedDb();
    const area = await openIndexedDbArea(factory);
    expect(area).not.toBeNull();
    expect(factory.opened).toEqual([OFFLINE_DB_NAME]);
    await area!.put('plans', 'a', { n: 1 });
    await area!.put('plans', 'b', { n: 2 });
    expect(await area!.get('plans', 'a')).toEqual({ n: 1 });
    expect(await area!.keys('plans')).toEqual(['a', 'b']);
    await area!.delete('plans', 'a');
    expect(await area!.get('plans', 'a')).toBeUndefined();
    await area!.clear('plans');
    expect(await area!.keys('plans')).toEqual([]);
  });

  it('opens a new connection after another tab deletes the database (sign-out), so writes still land', async () => {
    const factory = createFakeIndexedDb();
    const area = await openIndexedDbArea(factory);
    await area!.put('drafts', 'a', { n: 1 });
    // Another tab signs out: this connection is asked to close and does.
    factory.versionChange();
    await area!.put('drafts', 'b', { n: 2 });
    expect(await area!.get('drafts', 'b')).toEqual({ n: 2 });
    expect(await area!.keys('drafts')).toEqual(['a', 'b']);
    expect(factory.opened).toEqual([OFFLINE_DB_NAME, OFFLINE_DB_NAME]);
  });

  it('rejects a write whose commit is refused, after the request itself succeeded', async () => {
    const factory = createFakeIndexedDb();
    const area = (await openIndexedDbArea(factory))!;
    factory.failWrites = true;
    await expect(area.put('plans', 'a', { n: 1 })).rejects.toThrow('QuotaExceededError');
    expect(await area.get('plans', 'a')).toBeUndefined();
  });

  it('asks whether a clear is still wanted just before it starts, not when it was asked for', async () => {
    const factory = createFakeIndexedDb();
    const area = (await openIndexedDbArea(factory))!;
    await area.put('plans', 'next', { n: 1 });
    // The connection has to be opened again first, as after another tab's sign-out.
    factory.versionChange();
    let wanted = true;
    const clear = area.clear('plans', () => wanted);
    // No longer wanted by the time the connection is there.
    wanted = false;
    await clear;
    expect(await area.keys('plans')).toEqual(['next']);
  });

  it('resolves null when IndexedDB is missing or refuses to open', async () => {
    expect(await openIndexedDbArea(undefined)).toBeNull();
    expect(await openIndexedDbArea(createFakeIndexedDb({ refuse: true }))).toBeNull();
  });
});
