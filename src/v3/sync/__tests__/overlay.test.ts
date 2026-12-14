import type { PlanActivity } from '@/lib/v3/plan/types';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import type { FieldEntry, FieldSyncSnapshot } from '../fieldSync';
import { applyLocalEdits, storedValue } from '../overlay';

const plan = fixturePlan({ canEdit: true });
const SERMON = 11;

function snapshot(entries: Array<Partial<FieldEntry> & Pick<FieldEntry, 'itemId' | 'field' | 'value' | 'state' | 'loaded'>>): FieldSyncSnapshot {
  return {
    online: true,
    lastSavedAt: null,
    entries: new Map(entries.map((e) => [`${e.itemId}|${e.field}`, { key: `${e.itemId}|${e.field}`, base: e.loaded, ...e }])),
  };
}

const byId = (rows: PlanActivity[], id: number) => rows.find((r) => r.id === id)!;

describe('applyLocalEdits', () => {
  it('lays a typed duration over the plan and moves every later activity at once', () => {
    const rows = applyLocalEdits(plan.activities, snapshot([{ itemId: SERMON, field: 'DURATION', value: '47', state: 'pending', loaded: '45' }]), plan);
    expect(byId(rows, SERMON).durationMinutes).toBe(47);
    expect(byId(rows, 12).plannedStartMinutes - byId(plan.activities, 12).plannedStartMinutes).toBe(2);
    expect(rows[rows.length - 1].plannedEndMinutes - plan.activities[plan.activities.length - 1].plannedEndMinutes).toBe(2);
    expect(byId(rows, 10).plannedStartMinutes).toBe(byId(plan.activities, 10).plannedStartMinutes);
  });

  it('shows title, detail, people and team notes as typed', () => {
    const rows = applyLocalEdits(
      plan.activities,
      snapshot([
        { itemId: SERMON, field: 'ACTIVITYTITLE', value: 'Sermon &amp; response', state: 'saving', loaded: 'Sermon' },
        { itemId: SERMON, field: 'DESCRIPTION', value: '<p>New</p>', state: 'failed', loaded: '' },
        { itemId: SERMON, field: 'PLATFORM', value: 'Ana Lopez, Sam Tan (guest)', state: 'pending', loaded: '' },
        { itemId: SERMON, field: 'LIGHTING', value: 'Blue wash', state: 'conflict', loaded: '' },
      ]),
      plan,
    );
    const sermon = byId(rows, SERMON);
    expect(sermon.titleText).toBe('Sermon & response');
    expect(sermon.detail).toBe('<p>New</p>');
    expect(sermon.people[0].names).toEqual(['Ana Lopez', 'Sam Tan']);
    expect(sermon.teamNotes.find((n) => n.key === 'LIGHTING')?.value).toBe('Blue wash');
    expect(sermon.fields).toBe(byId(plan.activities, SERMON).fields);
  });

  it('keeps the last valid duration while the typed one is invalid; an invalid title shows as typed', () => {
    const rows = applyLocalEdits(
      plan.activities,
      snapshot([
        { itemId: SERMON, field: 'DURATION', value: 'ab', lastValid: '47', state: 'invalid', loaded: '45' },
        { itemId: 10, field: 'ACTIVITYTITLE', value: '', lastValid: 'Worship', state: 'invalid', loaded: 'Worship' },
      ]),
      plan,
    );
    expect(byId(rows, SERMON).durationMinutes).toBe(47);
    expect(byId(rows, 12).plannedStartMinutes - byId(plan.activities, 12).plannedStartMinutes).toBe(2);
    expect(byId(rows, 10).titleText).toBe('');
  });

  it('keeps a confirmed value until the plan reloads with something newer, then the plan wins', () => {
    const loaded = { ...byId(plan.activities, SERMON), fields: { DURATION: '45' } };
    const entry = { itemId: SERMON, field: 'DURATION', value: '50', state: 'saved' as const, loaded: '45' };
    expect(applyLocalEdits([loaded], snapshot([entry]), plan)[0].durationMinutes).toBe(50);
    const reloaded = { ...loaded, durationMinutes: 52, fields: { DURATION: '52' } };
    expect(applyLocalEdits([reloaded], snapshot([entry]), plan)[0].durationMinutes).toBe(52);
    // An unsaved value applies whatever the plan says.
    expect(applyLocalEdits([reloaded], snapshot([{ ...entry, state: 'failed' }]), plan)[0].durationMinutes).toBe(50);
  });
});

describe('storedValue', () => {
  it('reads the loaded fields, else the activity itself', () => {
    const sermon = byId(plan.activities, SERMON);
    expect(storedValue({ ...sermon, fields: { DESCRIPTION: 'stored' } }, 'DESCRIPTION', 'DESCRIPTION')).toBe('stored');
    expect(storedValue(sermon, 'DESCRIPTION', 'DESCRIPTION')).toBe(sermon.detail);
    expect(storedValue(sermon, 'DURATION', 'DESCRIPTION')).toBe('45');
    expect(storedValue(sermon, 'PLATFORM', 'DESCRIPTION')).toBe('Ptr. Noel Aquino');
    expect(storedValue(sermon, 'LIGHTING', 'DESCRIPTION')).toBe('Preach look');
  });
});
