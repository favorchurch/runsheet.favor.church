/**
 * What the self-review of the draft found (runsheet 542), one test each. The draft's modules are
 * loaded inside the tests and typed loosely: with the change's source taken away, each test then
 * fails as a test rather than as a file that cannot be loaded.
 */
import type { ServicePlan } from '@/lib/v3/plan/types';
import { SaveDraftInputSchema } from '@/server-actions/v3/plan/schemas';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { sectionPlan, SECTION_ROW } from '@/v3/sections/fixtures/rows';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';

// The schema takes only this number from the module, which otherwise brings in sign-in and Rock.
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({ PG_INT4_MAX: 2_147_483_647 }));

type Op = Record<string, any>;
type Answer = Record<string, any>;

const model = () => jest.requireActual<any>('../model');
const deviceModule = () => jest.requireActual<any>('../device/store');
const controllers = () => jest.requireActual<any>('../useRunsheetDraft');
/** The model's functions, looked up when called. */
const m: any = new Proxy({}, { get: (_target, name) => model()[name as string] });

const MARA = { personId: 4021, campus: 'MNL' };
const NOW = Date.parse('2026-12-26T01:00:00.000Z');
const plan = fixturePlan({ canEdit: true, entitled: true });

const make = (ops: Op[], on: ServicePlan = plan, draft: any = m.createDraft(on, 'key1')) =>
  ops.reduce((next, op) => m.applyDraft(on, next, op), draft);
const set = (id: number, field: string, value: string): Op => ({ kind: 'set', id, field, value });
const add = (after: number | null): Op => ({ kind: 'add', after, values: { ACTIVITYTITLE: 'Baby dedication', DURATION: '4' } });
const move = (id: number, after: number | null): Op => ({ kind: 'move', id, after });
const remove = (id: number): Op => ({ kind: 'delete', id });
const row = (draft: any, id: number, on: ServicePlan = plan) => m.draftPlan(on, draft).activities.find((a: any) => a.id === id);
const changed = (id: number, patch: Partial<ServicePlan['activities'][number]>, on: ServicePlan = plan): ServicePlan => ({
  ...on,
  loadedAt: '2026-12-13T02:00:00.000Z',
  activities: on.activities.map((a) => (a.id === id ? { ...a, ...patch } : a)),
});
const typed = () => make([set(ACT.mc1, 'LIGHTING', 'Haze off')]);

describe('what the device keeps', () => {
  it('keeps everything that saving again depends on', async () => {
    const device = await deviceModule().openDraftDevice(createFakeIndexedDb(), () => NOW);
    const key = `field|${ACT.mc1}|LIGHTING`;
    const draft: any = { ...typed(), nextId: -4, errors: { [key]: 'Not saved' }, editNumbers: { [key]: 2 }, unanswered: [key] };
    await device.save(MARA, draft, 'table');
    const { past: _past, future: _future, reported: _reported, step: _step, ...kept } = draft;
    expect((await device.load(MARA, plan.channelId))!.draft).toEqual(kept);
  });
});

describe('found by the self-review', () => {
  const sections = sectionPlan('free', { canEdit: true });
  const STEADFAST = SECTION_ROW.steadfast;
  const reply = (patch: Answer): Answer => ({
    status: 'review',
    items: [],
    conflicts: [],
    newIds: {},
    changes: [],
    history: { recorded: true },
    ...patch,
  });
  const cells = (...fields: Array<[number, string]>): Op => ({
    kind: 'section',
    fields: fields.map(([id, value]) => ({ id, field: 'DURATION', value })),
  });
  const newHeading: Op = { kind: 'section', fields: [], insert: { beforeId: ACT.sermon, title: 'Response', section: { kind: 'none' } } };

  it('keeps what is typed into a cell a section change writes, also on a new row', () => {
    const draft = make([add(STEADFAST), cells([-1, '10']), set(-1, 'DURATION', '7')], sections);
    expect(m.toSaveInput(sections, draft)!.groups[0].fields[0].value).toBe('7');
    expect(row(draft, -1, sections).durationMinutes).toBe(7);
  });

  it('sends no empty group when every row it writes is deleted, and Restore brings it back', () => {
    const draft = make([cells([STEADFAST, '8']), remove(STEADFAST)], sections);
    expect(m.draftCount(draft)).toBe(1);
    const input = m.toSaveInput(sections, draft)!;
    expect(input.groups).toEqual([]);
    expect(SaveDraftInputSchema.safeParse(input).success).toBe(true);
    expect(m.draftCount(make([{ kind: 'restore', id: STEADFAST }], sections, draft))).toBe(1);
  });

  it('takes only the deleted row out of a section change', () => {
    const draft = make([add(SECTION_ROW.evenHere), cells([-1, '10'], [STEADFAST, '8']), remove(-1)], sections);
    expect(m.draftCount(draft)).toBe(1);
    expect(m.toSaveInput(sections, draft)!.groups[0].fields.map((f: any) => f.itemId)).toEqual([STEADFAST]);
  });

  it('proves nothing from a plan older than the one the draft stood on', () => {
    const newer = changed(ACT.mc1, { durationMinutes: 6 });
    const draft = make([set(ACT.mc1, 'DURATION', '3')], newer);
    expect(m.draftCount(m.rebaseDraft(plan, draft))).toBe(1);
    expect(m.draftCount(m.applyDraft(plan, draft, set(ACT.mc2, 'AUDIO', 'x')))).toBe(2);
  });

  it('after no answer, sends an undone value back over what may be stored', () => {
    const undone = m.undoDraft(plan, m.markSent(make([set(ACT.mc1, 'DURATION', '4')])));
    expect(m.draftCount(undone)).toBe(1);
    expect(m.toSaveInput(plan, undone)!.fields).toEqual([{ itemId: ACT.mc1, field: 'DURATION', baseValue: '4', value: '3' }]);
  });

  it('leaves nothing behind of a row whose delete was stored', () => {
    const draft = make([set(ACT.mc2, 'AUDIO', 'x'), move(ACT.mc2, ACT.mc1), remove(ACT.mc2), set(ACT.mc1, 'DURATION', '4')]);
    const taken = m.takeAnswer(
      plan,
      draft,
      reply({
        status: 'partial',
        items: [
          { target: { kind: 'delete', itemId: ACT.mc2 }, state: 'stored' },
          { target: { kind: 'field', itemId: ACT.mc1, field: 'DURATION' }, state: 'not-stored' },
        ],
      }),
    );
    expect(m.draftCount(taken.draft)).toBe(1);
    expect(m.draftConflicts(taken.plan, taken.draft)).toEqual([]);
  });

  it('keeps all a new row was to hold when a review names it and does not say it is stored', () => {
    const draft = make([{ kind: 'add', after: ACT.mc1, values: { ACTIVITYTITLE: 'Baby dedication', DURATION: '4', AUDIO: 'Mic 3' } }]);
    const taken = m.takeAnswer(plan, draft, reply({ newIds: { n1: 900 }, items: [{ target: { kind: 'row', clientId: 'n1' }, state: 'not-stored' }] }));
    const input = m.toSaveInput(taken.plan, taken.draft)!;
    expect(input.newRows).toEqual([]);
    expect(input.fields).toEqual(
      expect.arrayContaining([
        { itemId: 900, field: 'DURATION', baseValue: null, value: '4' },
        { itemId: 900, field: 'AUDIO', baseValue: null, value: 'Mic 3' },
      ]),
    );
    expect(m.draftPlan(taken.plan, taken.draft).activities.find((a: any) => a.id === 900)).toMatchObject({ titleText: 'Baby dedication', durationMinutes: 4 });
  });

  it("sends a made row's link to the other services as no change of its own", () => {
    const values = { ACTIVITYTITLE: 'Baby dedication', DURATION: '4', SIBLINGKEY: 'sib-1' };
    const draft = m.markSent(make([{ kind: 'add', after: ACT.mc1, values }]));
    expect(m.toSaveInput(plan, draft)!.newRows[0].attributeValues).toEqual({ SIBLINGKEY: 'sib-1' });
    // The answer was lost, the duration was changed since, and the next Save asks about it.
    const target = { kind: 'row' as const, clientId: 'n1' };
    const asked: any = { kind: 'value', target, itemId: 900, field: 'DURATION', yours: '5', theirs: '4', by: null };
    const taken = m.takeAnswer(plan, m.applyDraft(plan, draft, set(-1, 'DURATION', '5')), reply({ newIds: { n1: 900 }, items: [{ target, state: 'review' }], conflicts: [asked] }));
    const mine = m.resolveConflict(taken.plan, taken.draft, m.draftConflicts(taken.plan, taken.draft)[0], 'mine');
    const input = m.toSaveInput(taken.plan, mine)!;
    // The server refuses a whole Save that names it as a field.
    expect(input.fields.map((field: any) => field.field)).not.toContain('SIBLINGKEY');
    expect(input.fields).toContainEqual({ itemId: 900, field: 'DURATION', baseValue: '4', value: '5' });
    // Once Rock shows the row, only the duration is left.
    const read: ServicePlan = {
      ...taken.plan,
      loadedAt: '2026-12-13T02:00:00.000Z',
      activities: taken.plan.activities.map((a: any) => (a.id === 900 ? { ...a, durationMinutes: 4, siblingKey: 'sib-1', fields: { ...a.fields, DURATION: '4' } } : a)),
    };
    expect(m.toSaveInput(read, m.rebaseDraft(read, mine))!.fields.map((field: any) => field.field)).toEqual(['DURATION']);
  });

  it('knows the link of a row it made before the plan is read again', () => {
    const draft = make([{ kind: 'add', after: ACT.mc1, values: { ACTIVITYTITLE: 'Baby dedication', DURATION: '4', SIBLINGKEY: 'sib-1' } }]);
    const taken = m.takeAnswer(plan, draft, reply({ status: 'saved', newIds: { n1: 900 }, items: [{ target: { kind: 'row', clientId: 'n1' }, state: 'stored' }] }));
    expect(taken.plan.activities.find((a: any) => a.id === 900)?.siblingKey).toBe('sib-1');
    // Changed at once, deleted by someone else, and kept: it is made again with it.
    const gone: ServicePlan = { ...plan, loadedAt: '2026-12-13T02:00:00.000Z' };
    const changed = m.rebaseDraft(gone, m.applyDraft(taken.plan, taken.draft, set(900, 'DURATION', '5')));
    const kept = m.resolveConflict(gone, changed, m.draftConflicts(gone, changed)[0], 'mine');
    expect(m.toSaveInput(gone, kept)!.newRows[0].attributeValues).toEqual({ SIBLINGKEY: 'sib-1' });
  });

  it('asks about a cell of a made row that someone else has changed', () => {
    const conflict: any = {
      kind: 'value',
      target: { kind: 'row', clientId: 'n1' },
      itemId: 900,
      field: 'ACTIVITYTITLE',
      yours: 'Baby dedication',
      theirs: 'Offering',
      by: null,
    };
    const taken = m.takeAnswer(
      plan,
      make([add(ACT.mc1)]),
      reply({ newIds: { n1: 900 }, items: [{ target: conflict.target, state: 'review' }], conflicts: [conflict] }),
    );
    expect(taken.plan.activities.find((a: any) => a.id === 900)?.titleText).toBe('Offering');
    const [asked] = m.draftConflicts(taken.plan, taken.draft);
    expect(asked).toMatchObject({ kind: 'value', itemId: 900, target: { kind: 'field', itemId: 900, field: 'ACTIVITYTITLE' } });
    const mine = m.resolveConflict(taken.plan, taken.draft, asked, 'mine');
    expect(m.toSaveInput(taken.plan, mine)!.fields).toEqual(
      expect.arrayContaining([{ itemId: 900, field: 'ACTIVITYTITLE', baseValue: 'Offering', value: 'Baby dedication' }]),
    );
  });

  it('does not show twice a made row the plan already has', () => {
    const read: ServicePlan = { ...plan, loadedAt: '2026-12-13T02:00:00.000Z', activities: [...plan.activities, { ...plan.activities[0], id: 900 }] };
    const draft = m.rebaseDraft(read, m.markSent(make([add(ACT.mc1)])));
    for (const state of ['stored', 'not-stored'] as const) {
      const taken = m.takeAnswer(read, draft, reply({ status: 'partial', newIds: { n1: 900 }, items: [{ target: { kind: 'row', clientId: 'n1' }, state }] }));
      expect(taken.plan.activities.filter((a: any) => a.id === 900)).toHaveLength(1);
    }
  });

  it('counts an unanswered change as stored once a later answer finds nothing of it', () => {
    const sent = m.markSent(make([set(ACT.mc1, 'DURATION', '4')]));
    const draft = make([set(ACT.mc2, 'AUDIO', 'x')], plan, m.dropDraft(plan, sent, ACT.mc1));
    const target: any = { kind: 'field', itemId: ACT.mc2, field: 'AUDIO' };
    const taken = m.takeAnswer(plan, draft, reply({ status: 'partial', items: [{ target, state: 'not-stored' }] }));
    expect(taken.draft.editNumbers).toEqual({ [`field|${ACT.mc1}|DURATION`]: 1 });
  });

  it('counts an unanswered value as stored when the plan shows it, though it was typed on since', () => {
    const further = make([set(ACT.mc1, 'DURATION', '5')], plan, m.markSent(make([set(ACT.mc1, 'DURATION', '4')])));
    const arrived = changed(ACT.mc1, { durationMinutes: 4 });
    expect(m.toSaveInput(arrived, m.rebaseDraft(arrived, further))!.fields).toEqual([
      { itemId: ACT.mc1, field: 'DURATION', baseValue: '4', value: '5', edit: 1 },
    ]);
  });

  it('removes a heading as one change, and drops the row once the server has', () => {
    const draft = make([{ kind: 'section', fields: [], remove: { id: SECTION_ROW.welcome } }], sections);
    expect(m.draftCount(draft)).toBe(1);
    expect(m.draftRowMarks(sections, draft).get(SECTION_ROW.welcome)).toEqual({ deleted: true });
    const input = m.toSaveInput(sections, draft)!;
    expect(input.groups).toEqual([
      {
        groupId: 'g1',
        fields: [],
        remove: { itemId: SECTION_ROW.welcome, baseFields: expect.objectContaining({ ACTIVITYTITLE: 'Welcome', SECTION: 'none' }) },
      },
    ]);
    expect(input.deletes).toEqual([]);
    expect(SaveDraftInputSchema.safeParse(input).success).toBe(true);
    expect(m.draftCount(m.undoDraft(sections, draft))).toBe(0);

    const renamed = changed(SECTION_ROW.welcome, { title: 'Greeting', titleText: 'Greeting' }, sections);
    expect(m.draftConflicts(renamed, m.rebaseDraft(renamed, draft))).toEqual([expect.objectContaining({ kind: 'changed', itemId: SECTION_ROW.welcome })]);

    const taken = m.takeAnswer(sections, draft, reply({ status: 'saved', items: [{ target: { kind: 'group', groupId: 'g1' }, state: 'stored' }] }));
    expect(taken.plan.activities.some((a: any) => a.id === SECTION_ROW.welcome)).toBe(false);
    expect(m.draftCount(taken.draft)).toBe(0);
  });

  it('asks about a cell a section change writes, and keeps or leaves the whole change', () => {
    const theirs = changed(STEADFAST, { durationMinutes: 12 }, sections);
    const draft = m.rebaseDraft(theirs, make([cells([STEADFAST, '8'])], sections));
    const [asked] = m.draftConflicts(theirs, draft);
    expect(asked).toMatchObject({ kind: 'value', target: { kind: 'group', groupId: 'g1' }, yours: '8', theirs: '12' });
    expect(m.toSaveInput(theirs, m.resolveConflict(theirs, draft, asked, 'mine'))!.groups[0].fields[0].baseValue).toBe('12');
    expect(m.draftCount(m.resolveConflict(theirs, draft, asked, 'theirs'))).toBe(0);
  });

  it('goes on with a heading an earlier send made once a review asks about it, keeping the rest', () => {
    const heading: Op = { ...newHeading, insert: { beforeId: ACT.sermon, title: 'Worship', section: { kind: 'none' } } };
    const draft = make([heading, set(ACT.mc2, 'AUDIO', 'x')], sections);
    // Read again after the lost answer: the plan shows the heading that was made.
    const madeRow = { ...sections.activities[0], id: 900, title: 'Response', titleText: 'Response' };
    const read: ServicePlan = { ...sections, loadedAt: '2026-12-13T02:00:00.000Z', activities: [...sections.activities, madeRow] };
    const conflict = {
      kind: 'value',
      target: { kind: 'row', clientId: 'g1' },
      itemId: 900,
      field: 'ACTIVITYTITLE',
      yours: 'Worship',
      theirs: 'Response',
      by: null,
    };
    const taken = m.takeAnswer(read, m.rebaseDraft(read, draft), reply({ newIds: { g1: 900 }, conflicts: [conflict] }));
    const [asked] = m.draftConflicts(taken.plan, taken.draft);
    expect(asked).toMatchObject({ itemId: 900, yours: 'Worship', theirs: 'Response' });

    const input = m.toSaveInput(taken.plan, m.resolveConflict(taken.plan, taken.draft, asked, 'mine'))!;
    expect(input.groups).toEqual([]);
    expect(input.newRows).toEqual([]);
    expect(input.fields).toEqual(
      expect.arrayContaining([
        { itemId: 900, field: 'ACTIVITYTITLE', baseValue: 'Response', value: 'Worship' },
        expect.objectContaining({ itemId: ACT.mc2, field: 'AUDIO', value: 'x' }),
      ]),
    );
    expect(SaveDraftInputSchema.safeParse(input).success).toBe(true);
  });

  it('sends a cell emptied on a new row as emptied, and nothing for one never filled', () => {
    const fresh: Op = { kind: 'add', after: ACT.mc1, values: { ACTIVITYTITLE: 'Baby dedication', DURATION: '4', LIGHTING: '' } };
    const draft = make([fresh, set(-1, 'AUDIO', 'Mic 3'), set(-1, 'AUDIO', '')]);
    expect(m.toSaveInput(plan, draft)!.newRows[0].attributeValues).toEqual({ AUDIO: '' });
  });

  it('marks a new heading that is made but not yet in its place', () => {
    const error = 'Saved, but not yet in its place.';
    const taken = m.takeAnswer(
      sections,
      make([newHeading], sections),
      reply({ status: 'partial', newIds: { g1: 900 }, items: [{ target: { kind: 'group', groupId: 'g1' }, state: 'not-stored', error }] }),
    );
    expect(m.draftRowMarks(taken.plan, taken.draft).get(900)?.notSaved).toBe(error);
  });
});

const EDIT: Op = { kind: 'set', id: ACT.mc1, field: 'DURATION', value: '4' };
const AUDIO: Op = { kind: 'set', id: ACT.mc2, field: 'AUDIO', value: 'Handheld 3' };

/** A controller that has read its device copy, and more of them on the same device. */
async function ready() {
  const copy = await deviceModule().openDraftDevice(createFakeIndexedDb());
  const send = jest.fn(
    async (input: any): Promise<any> => ({
      status: 'saved',
      items: input.fields.map((f: any) => ({ target: { kind: 'field', itemId: f.itemId, field: f.field }, state: 'stored' })),
      conflicts: [],
      newIds: {},
      changes: [],
      history: { recorded: true },
    }),
  );
  const create = () => controllers().createDraftController({ plan, identity: MARA, view: 'table', send, device: async () => copy });
  const kept = () => copy.load(MARA, plan.channelId);
  const controller = create();
  await controller.load();
  return { controller, send, make: create, kept };
}

describe('how a Save ended', () => {
  const rest = { conflicts: [], newIds: {}, changes: [], history: { recorded: true } };

  it('reports a partial Save, and a change stored once is a new one after a reload', async () => {
    const world = await ready();
    world.send.mockResolvedValueOnce({
      ...rest,
      status: 'partial',
      items: [
        { target: { kind: 'field', itemId: ACT.mc1, field: 'DURATION' }, state: 'stored' },
        { target: { kind: 'field', itemId: ACT.mc2, field: 'AUDIO' }, state: 'not-stored' },
      ],
    });
    world.controller.apply(EDIT);
    world.controller.apply(AUDIO);
    await world.controller.save();
    await world.controller.written();
    expect(world.controller.getSnapshot().outcome).toEqual({ status: 'partial', stored: 1, notStored: 1 });
    const kept = (await world.kept())!.draft;
    expect(Object.keys(kept.edits.cells)).toEqual([`${ACT.mc2}|AUDIO`]);
    expect(kept.errors).toEqual({ [`field|${ACT.mc2}|AUDIO`]: 'Not saved' });

    const next = world.make();
    await next.load();
    next.continueFound();
    next.apply(EDIT);
    await next.save();
    const second = world.send.mock.calls[1][0];
    expect(second.saveKey).toBe(world.send.mock.calls[0][0].saveKey);
    expect(second.fields).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'DURATION', edit: 1 })]));
  });

  it('reports a review, and marks what the server refused', async () => {
    const world = await ready();
    const target = { kind: 'field' as const, itemId: ACT.mc1, field: 'DURATION' };
    world.send.mockResolvedValueOnce({
      ...rest,
      status: 'review',
      items: [{ target, state: 'review' }],
      conflicts: [{ kind: 'value', target, itemId: ACT.mc1, field: 'DURATION', yours: '4', theirs: '6', by: null }],
    });
    world.controller.apply(EDIT);
    await world.controller.save();
    const { outcome, plan: stood, draft } = world.controller.getSnapshot();
    expect(outcome).toEqual({ status: 'review' });
    const [asked] = m.draftConflicts(stood, draft);
    expect(world.controller.resolve(asked, 'theirs')).toBe(true);

    world.send.mockResolvedValueOnce({
      status: 'failed',
      reason: 'rejected',
      error: 'Too long.',
      target: { kind: 'field', itemId: ACT.mc2, field: 'AUDIO' },
    });
    world.controller.apply(AUDIO);
    await world.controller.save();
    const after = world.controller.getSnapshot();
    expect(m.draftCellMarks(after.plan, after.draft).get(`${ACT.mc2}|AUDIO`)).toBe('notSaved');
  });

  it('writes a view switch and a newer plan to the device, keeping when the draft was changed', async () => {
    const world = await ready();
    world.controller.apply(EDIT);
    await world.controller.written();
    const changedAt = (await world.kept())!.updatedAt;
    await new Promise((resolve) => setTimeout(resolve, 5));

    world.controller.setView('cards');
    await world.controller.written();
    expect(await world.kept()).toMatchObject({ view: 'cards', updatedAt: changedAt });

    world.controller.setPlan({
      ...plan,
      loadedAt: '2026-12-13T02:00:00.000Z',
      activities: plan.activities.map((a: any) => (a.id === ACT.mc1 ? { ...a, durationMinutes: 4 } : a)),
    });
    await world.controller.written();
    expect(await world.kept()).toBeNull();
  });
});
