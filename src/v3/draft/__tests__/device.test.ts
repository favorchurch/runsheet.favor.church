import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { OFFLINE_DB_NAME, OfflineStore, offlineKey, openIndexedDbArea } from '@/v3/offline/store';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { DRAFT_DB_NAME, openDraftDevice } from '../device/store';
import { applyDraft, createDraft, type RunsheetDraft } from '../model';

const MARA = { personId: 4021, campus: 'MNL' };
const BEA = { personId: 5150, campus: 'MNL' };
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-26T01:00:00.000Z');

const plan = fixturePlan({ canEdit: true, entitled: true });
const typed = (value = 'Haze off') =>
  applyDraft(plan, createDraft(plan, 'key1'), { kind: 'set', id: ACT.mc1, field: 'LIGHTING', value });

describe('the drafts on the device', () => {
  it('keeps one per person, campus and runsheet', async () => {
    const factory = createFakeIndexedDb();
    const device = await openDraftDevice(factory, () => NOW);
    expect(await device.save(MARA, typed(), 'table')).toEqual({ ok: true });

    expect(factory.raw(DRAFT_DB_NAME)).toContain(offlineKey(MARA, plan.channelId));
    const record = await device.load(MARA, plan.channelId);
    expect(record).toMatchObject({ personId: MARA.personId, campus: 'MNL', channelId: plan.channelId, view: 'table', updatedAt: '2026-12-26T01:00:00.000Z' });
    expect(record!.draft.edits).toEqual(typed().edits);
    expect(await device.load({ ...MARA, campus: 'BNE' }, plan.channelId)).toBeNull();
    expect(await device.load(MARA, plan.channelId + 1)).toBeNull();

    await device.remove(MARA, plan.channelId);
    expect(await device.load(MARA, plan.channelId)).toBeNull();
  });

  it('keeps everything that saving again depends on', async () => {
    const device = await openDraftDevice(createFakeIndexedDb(), () => NOW);
    const key = `field|${ACT.mc1}|LIGHTING`;
    const draft: RunsheetDraft = { ...typed(), nextId: -4, errors: { [key]: 'Not saved' }, editNumbers: { [key]: 2 }, unanswered: [key] };
    await device.save(MARA, draft, 'table');
    const { past: _past, future: _future, reported: _reported, step: _step, ...kept } = draft;
    expect((await device.load(MARA, plan.channelId))!.draft).toEqual(kept);
  });

  it('keeps the first person\'s draft while another signs in, unreadable to them', async () => {
    const factory = createFakeIndexedDb();
    const area = (await openIndexedDbArea(factory))!;
    const offline = new OfflineStore(area);
    const device = await openDraftDevice(factory, () => NOW);

    await offline.ensureIdentity(MARA.personId);
    await offline.savePlan(MARA, { channelId: plan.channelId, plan, title: 'Sunday Service', sub: '', songs: {}, confirmedAt: plan.loadedAt });
    await device.save(MARA, typed(), 'cards');

    expect(await offline.ensureIdentity(BEA.personId)).toBe(true);
    expect(await area.keys('plans')).toEqual([]);
    expect(await device.load(BEA, plan.channelId)).toBeNull();
    expect(factory.raw(DRAFT_DB_NAME)).toContain('Haze off');

    await offline.ensureIdentity(MARA.personId);
    expect((await device.load(MARA, plan.channelId))?.draft.edits).toEqual(typed().edits);
  });

  it('removes a draft at the next open after 14 days, not before', async () => {
    const factory = createFakeIndexedDb();
    const then = await openDraftDevice(factory, () => NOW - 13 * DAY);
    await then.save(MARA, typed(), 'table');
    await (await openDraftDevice(factory, () => NOW - 15 * DAY)).save(BEA, typed('Typed by Bea'), 'table');

    await openDraftDevice(factory, () => NOW);
    expect(factory.raw(DRAFT_DB_NAME)).toContain('Haze off');
    // Someone else's old one goes too, without anyone reading it.
    expect(factory.raw(DRAFT_DB_NAME)).not.toContain('Typed by Bea');

    await openDraftDevice(factory, () => NOW + 2 * DAY);
    expect(factory.raw(DRAFT_DB_NAME)).not.toContain('Haze off');
  });

  it('does not hand out a draft that grew too old while the page was open', async () => {
    let now = NOW;
    const device = await openDraftDevice(createFakeIndexedDb(), () => now);
    await device.save(MARA, typed(), 'table');
    now += 15 * DAY;
    expect(await device.load(MARA, plan.channelId)).toBeNull();
  });

  it('never writes restricted text, wherever a draft holds it', async () => {
    const factory = createFakeIndexedDb();
    const device = await openDraftDevice(factory, () => NOW);
    const secret = 'secret outline';
    const restricted = { PreacherNotes: secret, ACTIVITYTITLE: 'Sermon' };
    const cell = { itemId: ACT.sermon, field: 'PreacherNotes', base: secret, value: secret };
    const draft: RunsheetDraft = {
      ...typed(),
      seen: { [ACT.sermon]: restricted },
      edits: {
        ...typed().edits,
        cells: { [`${ACT.sermon}|PreacherNotes`]: cell },
        added: { '-1': restricted },
        deleted: { [ACT.mc2]: restricted },
        groups: [{ id: -2, fields: [cell], remove: { itemId: ACT.mc1, baseFields: restricted } }],
      },
    };
    expect(await device.save(MARA, draft, 'table')).toEqual({ ok: true });

    const raw = factory.raw(DRAFT_DB_NAME);
    expect(raw).toContain('Sermon');
    expect(raw).not.toContain(secret);
    expect(raw).not.toContain('PreacherNotes');
    expect(raw).not.toContain('rooted-3.pdf');
  });

  it('says when a write does not commit', async () => {
    const factory = createFakeIndexedDb();
    const device = await openDraftDevice(factory, () => NOW);
    factory.failWrites = true;
    expect(await device.save(MARA, typed(), 'table')).toEqual({ ok: false, reason: 'failed' });
    expect(await device.remove(MARA, plan.channelId)).toEqual({ ok: false, reason: 'failed' });
  });

  it('says when the browser gives no storage', async () => {
    for (const factory of [createFakeIndexedDb({ refuse: true }), undefined]) {
      const device = await openDraftDevice(factory, () => NOW);
      expect(await device.save(MARA, typed(), 'table')).toEqual({ ok: false, reason: 'blocked' });
      expect(await device.load(MARA, plan.channelId)).toBeNull();
    }
  });

  it('leaves the offline database of the current version as it is, also with an old tab holding it open', async () => {
    const factory = createFakeIndexedDb();
    const before = (await openIndexedDbArea(factory))!;
    await before.put('drafts', 'kept', { typed: 'offline change' });
    // An old tab that never lets go of its connection.
    factory.open(OFFLINE_DB_NAME, 1);

    const device = await openDraftDevice(factory, () => NOW);
    expect(await device.save(MARA, typed(), 'table')).toEqual({ ok: true });
    const after = (await openIndexedDbArea(factory))!;
    expect(await after.get('drafts', 'kept')).toEqual({ typed: 'offline change' });
    expect(factory.version(OFFLINE_DB_NAME)).toBe(1);
  });
});
