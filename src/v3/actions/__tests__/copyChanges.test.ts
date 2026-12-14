import type { SaveFieldInput, SaveFieldResult, ServicePlan } from '@/lib/v3/plan/types';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { ACT } from '@/v3/workspace/fixtures/data';
import { buildCopyCandidates, copyChanges, copyHadProblems, copySummary, planCopyToTarget } from '../copyChanges';
import { CHANGE_LOG, SERVICES, SOURCE_ID, laterPlan, sourcePlan } from '../fixtures/data';
import type { ServiceActionsApi } from '../types';

const source = sourcePlan();
const candidates = buildCopyCandidates(source, CHANGE_LOG);
const identity = (_plan: unknown, input: SaveFieldInput) => input;

describe('buildCopyCandidates (M41)', () => {
  it('offers the net changes in the order they were made, people unticked', () => {
    expect(candidates.map((c) => [c.summary, c.defaultSelected])).toEqual([
      ['Sermon: duration 45 min', true],
      ['MC2: detail', true],
      ['MC1: people (Liza Ramos)', false],
    ]);
  });

  it('takes the value to copy from the plan, not the change log', () => {
    const truncated = CHANGE_LOG.map((e) => (e.fieldKey === 'DESCRIPTION' ? { ...e, afterValue: 'cut off' } : e));
    const detail = buildCopyCandidates(source, truncated).find((c) => c.fieldKey === 'DESCRIPTION')!;
    expect(detail.after).toBe(source.activities.find((a) => a.id === ACT.mc2)!.detail);
  });

  it('counts a field edited twice once, from the first before', () => {
    const extra: V3ChangeLogEntry = { ...CHANGE_LOG[0], id: 9, revision: 9, beforeValue: '45', afterValue: '45' };
    const duration = buildCopyCandidates(source, [...CHANGE_LOG, extra]).filter((c) => c.fieldKey === 'DURATION');
    expect(duration).toHaveLength(1);
    expect(duration[0].before).toBe('42');
  });

  it('leaves out reverted changes, deleted activities, restricted fields and entries without an item', () => {
    const reverted = { ...CHANGE_LOG[0], beforeValue: '45', afterValue: '45' };
    const gone = { ...CHANGE_LOG[0], id: 20, itemId: 4242 };
    const notes = { ...CHANGE_LOG[0], id: 21, fieldKey: 'PREACHERNOTES', beforeValue: 'a', afterValue: 'b' };
    const noItem = { ...CHANGE_LOG[0], id: 22, itemId: null };
    expect(buildCopyCandidates(source, [reverted, gone, notes, noItem])).toEqual([]);
  });
});

describe('song changes', () => {
  it('offers a changed song and skips targets already on it', () => {
    const sermon = source.activities.find((a) => a.id === ACT.sermon)!;
    const withSong = (plan: ServicePlan, id: number): ServicePlan => ({
      ...plan,
      activities: plan.activities.map((a) => (a.id === sermon.id ? { ...a, songItemId: id, fields: { ...a.fields, SONGITEMID: String(id) } } : a)),
    });
    const here = withSong(source, 41);
    const log = { ...CHANGE_LOG[0], id: 30, revision: 30, itemId: sermon.id, fieldKey: 'SONGITEMID', beforeValue: '40', afterValue: '41' };
    const [song] = buildCopyCandidates(here, [log]);
    expect(song).toMatchObject({ fieldKey: 'SONGITEMID', fieldKind: 'song', before: '40', after: '41', summary: 'Sermon: song' });
    const target = laterPlan(2292, SERVICES[1].name);
    expect(planCopyToTarget([song], withSong(target, 40)).writes[0]).toMatchObject({ baseValue: '40', replacesOwn: false });
    expect(planCopyToTarget([song], withSong(target, 41)).skipped[0].reason).toBe('already');
  });
});

describe('renamed activities', () => {
  const twoSongs = (plan: ServicePlan, secondTitle: string): ServicePlan => {
    const sermon = plan.activities.find((a) => a.id === ACT.sermon)!;
    const mk = (id: number, title: string, duration: number) => ({ ...sermon, id, title, titleText: title, durationMinutes: duration, fields: { ...sermon.fields, ACTIVITYTITLE: title, DURATION: String(duration) } });
    return { ...plan, activities: [mk(101, 'Song', 5), mk(102, secondTitle, 6)] };
  };
  const entry = (id: number, itemId: number, fieldKey: string, beforeValue: string, afterValue: string) => ({ ...CHANGE_LOG[0], id, revision: id, itemId, fieldKey, beforeValue, afterValue });

  it('matches a renamed second activity by its old title and position, not the first with that title', () => {
    const here = twoSongs(sourcePlan(), 'Worship');
    const rename = buildCopyCandidates(here, [entry(1, 102, 'ACTIVITYTITLE', 'Song', 'Worship')]);
    expect(rename).toHaveLength(1);
    expect(rename[0]).toMatchObject({ matchTitle: 'song', occurrence: 1, summary: 'Song: title "Worship"' });
    const target = twoSongs(laterPlan(2292, SERVICES[1].name), 'Song');
    const plan = planCopyToTarget(rename, target);
    expect(plan.writes.map((w) => w.targetItemId)).toEqual([102]);
  });

  it('matches other fields of a renamed activity by the old title too', () => {
    const here = twoSongs(sourcePlan(), 'Worship');
    const found = buildCopyCandidates(here, [entry(1, 102, 'ACTIVITYTITLE', 'Song', 'Worship'), entry(2, 102, 'DURATION', '4', '6')]);
    expect(found.map((c) => [c.fieldKey, c.matchTitle, c.occurrence])).toEqual([
      ['ACTIVITYTITLE', 'song', 1],
      ['DURATION', 'song', 1],
    ]);
    const target = twoSongs(laterPlan(2292, SERVICES[1].name), 'Song');
    const longer = { ...target, activities: target.activities.map((a) => (a.id === 102 ? { ...a, durationMinutes: 9, fields: { ...a.fields, DURATION: '9' } } : a)) };
    expect(planCopyToTarget(found, longer).writes.map((w) => [w.targetItemId, w.candidate.fieldKey])).toEqual([
      [102, 'ACTIVITYTITLE'],
      [102, 'DURATION'],
    ]);
  });
});

describe('planCopyToTarget', () => {
  const target = laterPlan(2292, SERVICES[1].name);

  it('writes the changes the target does not have, with its current value as the base', () => {
    const plan = planCopyToTarget(candidates, target);
    expect(plan.skipped).toEqual([]);
    const sermon = plan.writes.find((w) => w.candidate.fieldKey === 'DURATION')!;
    expect(sermon).toMatchObject({ targetItemId: ACT.sermon, baseValue: '42', replacesOwn: false });
  });

  it('skips what already matches and what has no activity', () => {
    const matching = sourcePlan();
    const gone: ServicePlan = { ...target, activities: target.activities.filter((a) => a.id !== ACT.mc2) };
    expect(planCopyToTarget(candidates, matching).skipped.map((s) => s.reason)).toEqual(['already', 'already', 'already']);
    expect(planCopyToTarget(candidates, gone).skipped).toEqual([{ candidate: candidates[1], reason: 'no-activity' }]);
  });

  it('flags a target that has its own version of the field', () => {
    const own = { ...target, activities: target.activities.map((a) => (a.id === ACT.sermon ? { ...a, durationMinutes: 50, fields: { ...a.fields, DURATION: '50' } } : a)) };
    expect(planCopyToTarget(candidates, own).writes.find((w) => w.candidate.fieldKey === 'DURATION')).toMatchObject({ baseValue: '50', replacesOwn: true });
  });

  it('skips a field the target has no column for', () => {
    const noColumn = { ...target, columns: target.columns.filter((c) => c.key !== 'DESCRIPTION') };
    expect(planCopyToTarget(candidates, noColumn).skipped.map((s) => s.reason)).toContain('no-field');
  });
});

function fakeApi(saves: Array<SaveFieldResult | Error> = []) {
  const calls: SaveFieldInput[] = [];
  const api: Pick<ServiceActionsApi, 'loadPlan' | 'saveField'> = {
    loadPlan: jest.fn(async (id: number) => {
      if (id === 2293) return { success: false as const, error: 'No access' };
      return { success: true as const, plan: laterPlan(id, SERVICES.find((s) => s.channelId === id)!.name) };
    }),
    saveField: jest.fn(async (input: SaveFieldInput) => {
      calls.push(input);
      const next = saves.shift() ?? { status: 'saved' as const, itemId: input.itemId, field: input.field, value: input.value, history: { recorded: true } };
      if (next instanceof Error) throw next;
      return next;
    }),
  };
  return { api, calls };
}

describe('copyChanges', () => {
  it('saves each change into each target with the target value as base, one at a time', async () => {
    const { api, calls } = fakeApi();
    const outcomes = await copyChanges(api, { candidates, targets: [SERVICES[1]], prepare: identity });
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({ copied: 3, failed: [], skipped: [] });
    expect(calls.map((c) => [c.channelId, c.itemId, c.field, c.baseValue])).toEqual([
      [2292, ACT.sermon, 'DURATION', '42'],
      [2292, ACT.mc2, 'DESCRIPTION', expect.stringContaining('Tithes')],
      [2292, 7, 'PLATFORM', 'Migs Fernandez'],
    ]);
    expect(calls[0].value).toBe('45');
    expect(calls.every((c) => c.channelId !== SOURCE_ID)).toBe(true);
    expect(copySummary(outcomes)).toBe('3 changes copied to 1 service.');
    expect(copyHadProblems(outcomes)).toBe(false);
  });

  it('reports a target it cannot read and carries on with the next', async () => {
    const { api, calls } = fakeApi();
    const outcomes = await copyChanges(api, { candidates: [candidates[0]], targets: [SERVICES[2], SERVICES[1]], prepare: identity });
    expect(outcomes[0]).toMatchObject({ error: 'No access', copied: 0 });
    expect(outcomes[1].copied).toBe(1);
    expect(calls).toHaveLength(1);
    expect(copyHadProblems(outcomes)).toBe(true);
  });

  it('reports a conflict without overwriting and keeps going', async () => {
    const { api } = fakeApi([{ status: 'conflict', itemId: ACT.sermon, field: 'DURATION', theirs: '50', by: null }]);
    const [outcome] = await copyChanges(api, { candidates, targets: [SERVICES[1]], prepare: identity });
    expect(outcome.copied).toBe(2);
    expect(outcome.failed).toEqual([{ summary: 'Sermon: duration 45 min', error: expect.stringContaining('Nothing was overwritten') }]);
  });

  it('stops a target after an authorization failure and reports what was never tried', async () => {
    const denied = fakeApi([{ status: 'failed', reason: 'unauthorized', error: 'Not allowed' }]);
    const [stopped] = await copyChanges(denied.api, { candidates, targets: [SERVICES[1]], prepare: identity });
    expect(denied.calls).toHaveLength(1);
    expect(stopped.copied).toBe(0);
    expect(stopped.failed).toEqual([
      { summary: 'Sermon: duration 45 min', error: 'Not allowed' },
      { summary: 'MC2: detail', error: 'Not attempted.' },
      { summary: 'MC1: people (Liza Ramos)', error: 'Not attempted.' },
    ]);
  });

  it('carries on after one activity was deleted (not-found) and reports it', async () => {
    const gone = fakeApi([{ status: 'failed', reason: 'not-found', error: 'This activity was deleted.' }]);
    const [outcome] = await copyChanges(gone.api, { candidates, targets: [SERVICES[1]], prepare: identity });
    expect(gone.calls).toHaveLength(3);
    expect(outcome.copied).toBe(2);
    expect(outcome.failed).toEqual([{ summary: 'Sermon: duration 45 min', error: 'This activity was deleted.' }]);
  });

  it('writes one at a time and in order', async () => {
    let inFlight = 0;
    let most = 0;
    const base = fakeApi();
    const api = {
      ...base.api,
      saveField: jest.fn(async (input: SaveFieldInput) => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        await new Promise((r) => setTimeout(r, 1));
        inFlight -= 1;
        return { status: 'saved' as const, itemId: input.itemId, field: input.field, value: input.value, history: { recorded: true } };
      }),
    };
    await copyChanges(api, { candidates, targets: [SERVICES[1], SERVICES[2]].map((s) => ({ ...s, channelId: s.channelId === 2293 ? 2292 : s.channelId })), prepare: identity });
    expect(most).toBe(1);
  });

  it('survives a thrown save', async () => {

    const thrown = fakeApi([new Error('boom')]);
    const [after] = await copyChanges(thrown.api, { candidates, targets: [SERVICES[1]], prepare: identity });
    expect(after.copied).toBe(2);
    expect(after.failed[0].error).toBe('It could not be saved.');
  });

  it('refuses a target the caller cannot edit', async () => {
    const api = { ...fakeApi().api, loadPlan: async () => ({ success: true as const, plan: { ...laterPlan(2292, SERVICES[1].name), canEdit: false } }) };
    const [outcome] = await copyChanges(api, { candidates, targets: [SERVICES[1]], prepare: identity });
    expect(outcome.error).toBe('You cannot edit this service.');
    expect(api.saveField).not.toHaveBeenCalled();
  });

  it('reports a target whose own version was replaced, and treats that as worth reviewing', async () => {
    const { api } = fakeApi();
    const own = laterPlan(2292, SERVICES[1].name);
    const diverged = { ...own, activities: own.activities.map((a) => (a.id === ACT.sermon ? { ...a, durationMinutes: 50, fields: { ...a.fields, DURATION: '50' } } : a)) };
    const [outcome] = await copyChanges({ ...api, loadPlan: async () => ({ success: true as const, plan: diverged }) }, { candidates, targets: [SERVICES[1]], prepare: identity });
    expect(outcome.replaced).toEqual(['Sermon: duration 45 min']);
    expect(copyHadProblems([outcome])).toBe(true);
    const [clean] = await copyChanges(api, { candidates, targets: [SERVICES[1]], prepare: identity });
    expect(clean.replaced).toEqual([]);
  });

  it('counts values the target already has', async () => {
    const { api, calls } = fakeApi();
    const sameAsSource = { ...api, loadPlan: async () => ({ success: true as const, plan: { ...sourcePlan(), channelId: 2292 } }) };
    const [outcome] = await copyChanges(sameAsSource, { candidates, targets: [SERVICES[1]], prepare: identity });
    expect(outcome).toMatchObject({ copied: 0, alreadyThere: 3 });
    expect(calls).toEqual([]);
  });
});
