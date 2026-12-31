/** A section value waiting to be saved, laid over the plan (runsheet 255). */
import type { PlanActivity } from '@/lib/v3/plan/types';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import type { FieldEntry, FieldSyncSnapshot } from '../fieldSync';
import { applyLocalEdits, storedValue } from '../overlay';
import { validateLocalField } from '../values';

const plan = fixturePlan({ canEdit: true });
const MC1 = 7;
const SLOW_SONGS = 8;

function snapshot(entries: Array<{ itemId: number; field: string; value: string; loaded: string }>): FieldSyncSnapshot {
  return {
    online: true,
    lastSavedAt: null,
    entries: new Map(entries.map((e) => [`${e.itemId}|${e.field}`, { key: `${e.itemId}|${e.field}`, base: e.loaded, state: 'pending', ...e } as FieldEntry])),
  };
}

/** The plan with MC1 loaded as a heading whose Rock row still holds 10 minutes. */
const headed = plan.activities.map((a) =>
  a.id === MC1 ? ({ ...a, durationMinutes: 0, section: { kind: 'none' }, fields: { SECTION: 'none', DURATION: '10' } } as unknown as PlanActivity) : a,
);

const row = (rows: PlanActivity[], id: number) => rows.find((r) => r.id === id) as PlanActivity & { section?: unknown };
const after = (rows: PlanActivity[]) => row(rows, SLOW_SONGS).plannedStartMinutes - row(plan.activities, MC1).plannedStartMinutes;

describe('a pending SECTION value', () => {
  it('turns an activity into a heading that takes no time, whatever duration is typed beside it', () => {
    const rows = applyLocalEdits(
      plan.activities,
      snapshot([
        { itemId: MC1, field: 'DURATION', value: '9', loaded: '3' },
        { itemId: MC1, field: 'SECTION', value: 'end:75', loaded: '' },
      ]),
      plan,
    );
    expect(row(rows, MC1).section).toEqual({ kind: 'end', minutes: 75 });
    expect(row(rows, MC1).durationMinutes).toBe(0);
  });

  it('turns a heading back into an activity with the duration Rock holds', () => {
    const rows = applyLocalEdits(headed, snapshot([{ itemId: MC1, field: 'SECTION', value: '', loaded: 'none' }]), plan);
    expect(row(rows, MC1)).not.toHaveProperty('section');
    expect(row(rows, MC1).durationMinutes).toBe(10);
    expect(after(rows)).toBe(10);
  });

  it('lets a duration typed beside the change back win', () => {
    const rows = applyLocalEdits(
      headed,
      snapshot([
        { itemId: MC1, field: 'DURATION', value: '4', loaded: '10' },
        { itemId: MC1, field: 'SECTION', value: '', loaded: 'none' },
      ]),
      plan,
    );
    expect(row(rows, MC1).durationMinutes).toBe(4);
  });

  it('reads the stored form of a heading, and nothing for an activity', () => {
    const heading = { ...row(plan.activities, MC1), section: { kind: 'end', minutes: 75 } } as unknown as PlanActivity;
    expect(storedValue(heading, 'SECTION', 'DESCRIPTION')).toBe('end:75');
    expect(storedValue(row(plan.activities, MC1), 'SECTION', 'DESCRIPTION')).toBe('');
  });

  it('is checked before it is sent', () => {
    for (const value of ['', 'none', 'end:75', 'length:20']) expect(validateLocalField('SECTION', value)).toBeNull();
    for (const value of ['9:15', 'end:', 'yes']) expect(validateLocalField('SECTION', value)).not.toBeNull();
  });
});
