/** @jest-environment jsdom */
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { durationToStored } from '@/lib/v3/plan/duration';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { openDraftDevice } from '../device/store';
import type { LegacyChanges } from '../legacy';
import { describeLostChanges, readLostChanges } from '../lost';
import { applyDraft, createDraft, type DraftOp, type RunsheetDraft } from '../model';

/* What someone who may no longer edit a runsheet had not saved (issue 555). */
const MARA = { personId: 4021, campus: 'MNL' };
const plan = fixturePlan({ canEdit: false });
const titled = (id: number) => plan.activities.find((row) => row.id === id)!.titleText;
const draftOf = (...ops: DraftOp[]): RunsheetDraft => ops.reduce((draft, op) => applyDraft(plan, draft, op), createDraft(plan));
const text = (draft: RunsheetDraft, songs = new Map<number, string>()) => describeLostChanges(plan, draft, 'Sunday Service', songs).split('\n');
const retitle: DraftOp = { kind: 'set', id: ACT.sermon, field: TITLE_FIELD_KEY, value: 'Sermon part 3' };

describe('the text to take along', () => {
  it('names each change once, by the title others see', () => {
    const [first, second] = plan.activities;
    const lines = text(
      draftOf(
        retitle,
        { kind: 'set', id: ACT.sermon, field: DURATION_FIELD_KEY, value: durationToStored(50) },
        { kind: 'add', after: ACT.sermon, values: { [TITLE_FIELD_KEY]: 'Closing prayer', [DURATION_FIELD_KEY]: durationToStored(5) } },
        { kind: 'delete', id: ACT.mc1 },
        { kind: 'move', id: first.id, after: second.id },
      ),
    );
    expect(lines).toEqual([
      'Changes to Sunday Service that were not saved:',
      `- ${titled(ACT.sermon)} · Title: Sermon part 3`,
      `- ${titled(ACT.sermon)} · Duration: 50 min`,
      `- New activity "Closing prayer", after ${titled(ACT.sermon)}`,
      '  Duration: 5 min',
      `- ${titled(first.id)}: moved, now after ${titled(second.id)}`,
      `- ${titled(ACT.mc1)}: deleted`,
    ]);
  });

  it('names a song it knows, and never shows a number for one it does not', () => {
    const picked = draftOf({ kind: 'set', id: ACT.sermon, field: SONG_FIELD_KEY, value: '812' });
    expect(text(picked, new Map([[812, 'Goodbye Yesterday']]))[1]).toContain('Song: Goodbye Yesterday');
    expect(text(picked).join()).not.toContain('812');
  });

  it('tells a new and a removed section in words', () => {
    const lines = text(draftOf({ kind: 'section', fields: [], insert: { beforeId: ACT.sermon, title: 'Word', section: { kind: 'none' } } }));
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/^- New section "Word", after /);
  });
});

describe('what is kept here', () => {
  const kept = async (draft?: RunsheetDraft) => {
    const device = await openDraftDevice(createFakeIndexedDb());
    if (draft) await device.save(MARA, draft, 'cards', undefined, 'another tab');
    return device;
  };

  it('is this person’s own, also when another tab held it, and is gone for good once deleted', async () => {
    const device = await kept(draftOf(retitle));
    expect(await readLostChanges(plan, { ...MARA, personId: 5150 }, device)).toBeNull();
    const lost = (await readLostChanges(plan, MARA, device))!;
    expect(text(lost.draft)).toHaveLength(2);
    expect(await lost.remove()).toBe(true);
    expect(await readLostChanges(plan, MARA, device)).toBeNull();
  });

  it('is nothing without changes, or once Rock holds them', async () => {
    expect(await readLostChanges(plan, MARA, await kept())).toBeNull();
    const stored = { ...plan, loadedAt: '2099-01-01T00:00:00.000Z', activities: plan.activities.map((row) => (row.id === ACT.sermon ? { ...row, title: 'Sermon part 3', titleText: 'Sermon part 3', fields: { ...row.fields, [TITLE_FIELD_KEY]: 'Sermon part 3' } } : row)) };
    expect(await readLostChanges(stored, MARA, await kept(draftOf(retitle)))).toBeNull();
  });

  it('has what the version before Save and Cancel left, and deletes that too', async () => {
    const clear = jest.fn(async () => undefined);
    const old: LegacyChanges = { updatedAt: null, merge: (to, draft) => ({ draft: applyDraft(to, draft, retitle), texts: [] }), clear };
    const lost = (await readLostChanges(plan, MARA, await kept(), async () => old))!;
    expect(text(lost.draft)[1]).toContain('Sermon part 3');
    await lost.remove();
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('says so when it could not be deleted', async () => {
    const device = await kept(draftOf(retitle));
    const lost = (await readLostChanges(plan, MARA, device))!;
    jest.spyOn(device, 'remove').mockResolvedValue({ ok: false, reason: 'failed' });
    expect(await lost.remove()).toBe(false);
  });
});
