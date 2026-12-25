import { describe, expect, it } from '@jest/globals';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { fieldLabel, planRestore, readableSummary } from '../model';

const plan = fixturePlan({ canEdit: true });
const sermon = plan.activities.find((activity) => activity.id === ACT.sermon)!;

function entry(over: Partial<V3ChangeLogEntry>): V3ChangeLogEntry {
  return {
    id: 1,
    channelId: plan.channelId,
    revision: 2,
    entryIndex: 0,
    actorPersonId: 5,
    actorDisplayName: 'Paolo Reyes',
    changedAt: '2026-12-12T23:00:00.000Z',
    itemId: ACT.sermon,
    fieldKey: 'SECTION',
    beforeValue: '',
    afterValue: 'length:20',
    summary: '',
    ...over,
  };
}

describe('a section in version history', () => {
  it('rewords an entry that was logged with the key and the stored value', () => {
    const line = readableSummary(entry({ summary: 'Set SECTION on "Sermon" to "length:20"' }), plan);
    expect(line).toBe(`Converted "${sermon.titleText}" to a section, 20 min`);
  });

  it('keeps the line the server wrote, though it starts like a generated one', () => {
    const summary = 'Set section time on "Slow Songs" to 20 min';
    expect(readableSummary(entry({ summary }), plan)).toBe(summary);
    expect(fieldLabel('SECTION', plan)).toBe('Section time');
  });

  const change = [entry({ beforeValue: 'end:30', afterValue: 'length:20' })];

  it('restores an old set time as it was, whatever has moved above it since', () => {
    const heading = { ...plan, activities: [{ ...sermon, fields: { ...sermon.fields, SECTION: 'length:20' } }] };
    expect(planRestore(change, 1, heading).writes).toEqual([
      expect.objectContaining({ field: 'SECTION', value: 'end:30', baseValue: 'length:20', restoring: true }),
    ]);
  });

  it('takes a row the plan shows as an activity to hold no set time, whatever the log last said', () => {
    expect(planRestore(change, 1, plan).writes).toEqual([expect.objectContaining({ baseValue: '', value: 'end:30' })]);
  });
});
