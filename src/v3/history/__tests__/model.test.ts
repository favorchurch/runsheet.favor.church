import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { HISTORY_ENTRIES, HISTORY_NOW, HISTORY_TIME_ZONE } from '../fixtures/data';
import { formatVersionTime, groupVersions, planRestore } from '../model';

const plan = fixturePlan({ canEdit: true });

let id = 100;
function entry(revision: number, over: Partial<V3ChangeLogEntry>): V3ChangeLogEntry {
  id += 1;
  return {
    id,
    channelId: plan.channelId,
    revision,
    entryIndex: 0,
    actorPersonId: 5,
    actorDisplayName: 'Paolo Reyes',
    changedAt: '2026-12-12T23:00:00.000Z',
    itemId: ACT.sermon,
    fieldKey: 'DURATION',
    beforeValue: null,
    afterValue: null,
    summary: 'Changed',
    ...over,
  };
}

describe('groupVersions', () => {
  it('lists one version per save, newest first, with time, person and summary', () => {
    expect(groupVersions(HISTORY_ENTRIES).map((v) => [v.revision, v.by, v.summary])).toEqual([
      [5, 'Paolo Reyes', 'Sermon: duration 42 to 45 min. Later activities moved 3 min later.'],
      [4, 'Mara Santos', 'MC2: detail updated. Added "Next steps: Grow Class starts 10 January".'],
      [3, 'Hannah Lim', 'Slow Songs: replaced "Still Waters" with "Even Here". Key C.'],
      [2, 'Mara Santos', 'Moved Just A Minute before Sermon.'],
      [1, 'Mara Santos', 'Created from template "Sunday Service".'],
    ]);
  });

  it('joins the changes of one save in order, as sentences, without repeats', () => {
    const versions = groupVersions([
      entry(7, { entryIndex: 1, fieldKey: 'LIGHTING', summary: 'Updated Lighting on "MC2"' }),
      entry(7, { entryIndex: 0, summary: 'Duration 42 min to 45 min', changedAt: '2026-12-12T22:00:00.000Z' }),
      entry(7, { entryIndex: 2, fieldKey: 'LIGHTING', summary: 'Updated Lighting on "MC2"' }),
    ]);
    expect(versions).toEqual([
      { revision: 7, at: '2026-12-12T22:00:00.000Z', by: 'Paolo Reyes', summary: 'Duration 42 min to 45 min. Updated Lighting on "MC2"' },
    ]);
  });

  it('is empty for an empty log', () => {
    expect(groupVersions([])).toEqual([]);
  });
});

describe('formatVersionTime', () => {
  it('says Today for this day and the weekday and date otherwise, in the given zone', () => {
    expect(formatVersionTime('2026-12-12T23:48:00.000Z', HISTORY_NOW, HISTORY_TIME_ZONE)).toBe('Today 7:48 AM');
    expect(formatVersionTime('2026-12-12T13:14:00.000Z', HISTORY_NOW, HISTORY_TIME_ZONE)).toBe('Sat 12 Dec 9:14 PM');
    expect(formatVersionTime('2026-12-10T10:40:00.000Z', HISTORY_NOW, HISTORY_TIME_ZONE)).toBe('Thu 10 Dec 6:40 PM');
    expect(formatVersionTime('2025-12-10T10:40:00.000Z', HISTORY_NOW, HISTORY_TIME_ZONE)).toBe('Wed 10 Dec 2025 6:40 PM');
    expect(formatVersionTime('nope', HISTORY_NOW, HISTORY_TIME_ZONE)).toBe('');
  });
});

describe('planRestore', () => {
  it('writes back the value each later-changed field had at that version, against the current value', () => {
    const log = [
      entry(4, { fieldKey: 'DURATION', beforeValue: '45', afterValue: '50' }),
      entry(3, { fieldKey: 'DURATION', beforeValue: '42', afterValue: '45' }),
      entry(3, { entryIndex: 1, itemId: ACT.mc2, fieldKey: 'LIGHTING', beforeValue: 'House to 50%', afterValue: 'House to 40%' }),
      entry(2, { fieldKey: 'DURATION', beforeValue: '40', afterValue: '42' }),
    ];
    expect(planRestore(log, 2, plan)).toEqual({
      writes: [
        { channelId: plan.channelId, itemId: ACT.sermon, field: 'DURATION', baseValue: '50', value: '42' },
        { channelId: plan.channelId, itemId: ACT.mc2, field: 'LIGHTING', baseValue: 'House to 40%', value: 'House to 50%' },
      ],
      skipped: 0,
    });
  });

  it('uses the loaded value as the base when the plan has it', () => {
    const withFields = {
      ...plan,
      activities: plan.activities.map((a) => (a.id === ACT.sermon ? { ...a, fields: { DURATION: '55' } } : a)),
    };
    const { writes } = planRestore([entry(3, { beforeValue: '42', afterValue: '45' })], 2, withFields);
    expect(writes).toEqual([{ channelId: plan.channelId, itemId: ACT.sermon, field: 'DURATION', baseValue: '55', value: '42' }]);
  });

  it('uses a change saved after the plan loaded as the base, since this tab does not reload after its own edits', () => {
    const withFields = {
      ...plan,
      activities: plan.activities.map((a) => (a.id === ACT.sermon ? { ...a, fields: { DURATION: '42' } } : a)),
    };
    const after = new Date(Date.parse(plan.loadedAt) + 60_000).toISOString();
    const { writes } = planRestore([entry(3, { beforeValue: '42', afterValue: '45', changedAt: after })], 2, withFields);
    expect(writes).toEqual([{ channelId: plan.channelId, itemId: ACT.sermon, field: 'DURATION', baseValue: '45', value: '42' }]);
  });

  it('leaves a field alone when the newer value it would be based on may have been cut short', () => {
    const withFields = {
      ...plan,
      activities: plan.activities.map((a) => (a.id === ACT.sermon ? { ...a, fields: { DESCRIPTION: 'old' } } : a)),
    };
    const after = new Date(Date.parse(plan.loadedAt) + 60_000).toISOString();
    const log = [entry(3, { fieldKey: 'DESCRIPTION', beforeValue: 'old', afterValue: 'x'.repeat(10_000), changedAt: after })];
    expect(planRestore(log, 2, withFields)).toEqual({ writes: [], skipped: 1 });
  });

  it('skips structural changes, preacher notes, unknown fields and activities that are gone', () => {
    const log = [
      entry(6, { itemId: ACT.mc2, fieldKey: 'order', summary: 'Moved' }),
      entry(5, { itemId: null, fieldKey: 'activity', summary: 'Created' }),
      entry(4, { itemId: ACT.sermon, fieldKey: 'PreacherNotes', beforeValue: null, afterValue: null }),
      entry(3, { itemId: 99_999, fieldKey: 'DURATION', beforeValue: '1', afterValue: '2' }),
      entry(2, { itemId: ACT.sermon, fieldKey: 'NOT_A_COLUMN', beforeValue: 'a', afterValue: 'b' }),
    ];
    expect(planRestore(log, 1, plan)).toEqual({ writes: [], skipped: 5 });
  });

  it('writes nothing for fields already back where they were, or for the newest version', () => {
    const log = [entry(3, { beforeValue: '45', afterValue: '42' }), entry(2, { beforeValue: '42', afterValue: '45' })];
    expect(planRestore(log, 1, plan).writes).toEqual([]);
    expect(planRestore(log, 3, plan)).toEqual({ writes: [], skipped: 0 });
  });

  it('leaves a field alone when the stored value may have been cut short', () => {
    const long = 'x'.repeat(10_000);
    const log = [entry(2, { itemId: ACT.mc2, fieldKey: 'LIGHTING', beforeValue: long, afterValue: 'Haze' })];
    expect(planRestore(log, 1, plan)).toEqual({ writes: [], skipped: 1 });
    const fits = [entry(2, { itemId: ACT.mc2, fieldKey: 'LIGHTING', beforeValue: 'x'.repeat(9_999), afterValue: 'Haze' })];
    expect(planRestore(fits, 1, plan).writes).toHaveLength(1);
  });

  it('restores an empty field as empty', () => {
    const { writes } = planRestore([entry(2, { itemId: ACT.mc2, fieldKey: 'LIGHTING', beforeValue: null, afterValue: 'Haze' })], 1, plan);
    expect(writes).toEqual([{ channelId: plan.channelId, itemId: ACT.mc2, field: 'LIGHTING', baseValue: 'Haze', value: '' }]);
  });
});

describe('readable history lines (#357)', () => {
  const generated = (revision: number, over: Partial<V3ChangeLogEntry>) =>
    entry(revision, { fieldKey: 'ACTIVITYTITLE', itemId: null, summary: 'Updated ACTIVITYTITLE', ...over });

  it('shows field names and plain text, never database keys or markup', () => {
    const versions = groupVersions(
      [
        generated(1, { summary: 'Updated ACTIVITYTITLE on "The Joy x Joy"', beforeValue: 'a', afterValue: 'b' }),
        generated(2, {
          fieldKey: 'MCTALKINGPOINTS',
          summary: 'Set MCTALKINGPOINTS to "<ol><li><p>We\'ll be doing it</p></li></ol><p></p>"',
          afterValue: '<ol><li><p>We\'ll be doing it</p></li></ol><p></p>',
        }),
        generated(3, { fieldKey: 'PLATFORM', summary: 'Cleared PLATFORM', beforeValue: 'x', afterValue: '' }),
      ],
      plan,
    );
    expect(versions.map((v) => v.summary)).toEqual([
      'Cleared Anchor / Preacher.',
      'Set Mctalkingpoints to "We\'ll be doing it"',
      'Updated Title on "The Joy x Joy"',
    ]);
    for (const v of versions) expect(v.summary).not.toMatch(/ACTIVITYTITLE|<\/?[a-z]/);
  });

  it('leaves a summary someone wrote as written', () => {
    expect(groupVersions([entry(1, { summary: 'Sermon: duration 42 to 45 min.' })], plan)[0].summary).toBe('Sermon: duration 42 to 45 min.');
  });

  it('shows one line for a burst of identical saves by one person, under the newest revision', () => {
    const burst = [1, 2, 3].map((r) =>
      generated(r, { fieldKey: 'LEDWALL', summary: 'Updated LEDWALL', changedAt: `2026-12-12T23:0${r}:00.000Z`, beforeValue: 'a', afterValue: 'b' }),
    );
    const versions = groupVersions([...burst, generated(4, { fieldKey: 'LEDWALL', summary: 'Updated LEDWALL', changedAt: '2026-12-12T23:30:00.000Z', beforeValue: 'b', afterValue: 'c' })], plan);
    expect(versions.map((v) => v.revision)).toEqual([4, 3]);
  });
});

describe('planRestore with a song of "0" (music, no song yet), which the plan shows as empty', () => {
  const row = (revision: number, beforeValue: string, afterValue: string) => entry(revision, { fieldKey: 'SONGITEMID', beforeValue, afterValue });
  const showing = (song: string) => ({
    ...plan,
    loadedAt: '2026-12-12T23:30:00.000Z',
    activities: plan.activities.map((a) => (a.id === ACT.sermon ? { ...a, fields: { ...a.fields, SONGITEMID: song } } : a)),
  });
  const write = { channelId: plan.channelId, itemId: ACT.sermon, field: 'SONGITEMID' };

  it('writes "0" back with the restoring flag', () => {
    expect(planRestore([row(2, '0', '555')], 1, showing('555')).writes).toEqual([{ ...write, baseValue: '555', value: '0', restoring: true }]);
  });

  it('finds nothing to do once the newest logged value is "0"', () => {
    expect(planRestore([row(2, '0', '555'), row(3, '555', '0')], 1, showing('')).writes).toEqual([]);
  });

  it('sends "0" as the base when the picked song is restored over it', () => {
    expect(planRestore([row(3, '555', '0')], 2, showing('')).writes).toEqual([{ ...write, baseValue: '0', value: '555' }]);
  });

  it('keeps the picked song the plan shows as the base, though the log ends at "0"', () => {
    expect(planRestore([row(3, '555', '0')], 2, showing('777')).writes).toEqual([{ ...write, baseValue: '777', value: '555' }]);
  });

  it('sends an empty base once Rock was found to hold no song value, though the log says "0"', () => {
    expect(planRestore([row(3, '555', '0')], 2, showing(''), undefined, new Set([ACT.sermon])).writes).toEqual([{ ...write, baseValue: '', value: '555' }]);
  });

  it('sends an empty base when no log entry says Rock holds "0"', () => {
    expect(planRestore([row(2, '555', '')], 1, showing('')).writes).toEqual([{ ...write, baseValue: '', value: '555' }]);
    expect(planRestore([row(2, '0', '555'), row(3, '555', '')], 1, showing('')).writes).toEqual([{ ...write, baseValue: '', value: '0', restoring: true }]);
  });
});

describe('a change of prep start in the log', () => {
  const prep = entry(3, { itemId: null, fieldKey: 'prep-start', beforeValue: null, afterValue: '7:30:00 AM', summary: 'Prep start moved from 9:00 AM to 7:30 AM' });

  it('reads as it was written', () => {
    expect(groupVersions([prep], plan).map((version) => version.summary)).toEqual(['Prep start moved from 9:00 AM to 7:30 AM.']);
  });

  it('is left as it is by a restore, and not counted as an activity that stays', () => {
    const restore = planRestore([entry(2, {}), prep], 2, plan);
    expect(restore).toEqual({ writes: [], skipped: 0, prepKept: true });
    expect(planRestore([prep], 3, plan)).toEqual({ writes: [], skipped: 0 });
  });
});
