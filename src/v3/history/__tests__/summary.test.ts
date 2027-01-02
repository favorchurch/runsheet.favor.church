/** The one line for a change, from what the store holds: the value's markup, often cut in the middle of a tag. */
import { buildChangeSummary, entriesForReader, PREACHER_NOTES_CHANGE_SUMMARY } from '@/lib/v3/store/redaction';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { toWorkspaceChanges } from '@/v3/awareness/model';
import { changeSummary } from '@/v3/home/loadHome';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { groupVersions } from '../model';
import { readableSummary, STORED_VALUE_MAX } from '../summary';

const plan = fixturePlan({ canEdit: true });
const NOW = new Date('2026-12-13T02:00:00.000Z');
const STYLE = '<p><span style="color: rgb(0, 0, 0); background-color: transparent;"><strong><u>';
const styled = (text: string) => `${STYLE}${text}</u></strong></span></p>`;

/** An entry with the summary the store writes for it. */
function entry(fieldKey: string, beforeValue: string | null, afterValue: string | null, over: Partial<V3ChangeLogEntry> = {}): V3ChangeLogEntry {
  return {
    id: 1,
    channelId: plan.channelId,
    revision: 1,
    entryIndex: 0,
    actorPersonId: 5,
    actorDisplayName: 'Paolo Reyes',
    changedAt: '2026-12-12T21:00:00.000Z',
    itemId: ACT.sermon,
    fieldKey,
    beforeValue,
    afterValue,
    summary: buildChangeSummary({ itemId: ACT.sermon, fieldKey, beforeValue, afterValue, itemLabel: 'Sermon' }),
    ...over,
  };
}

const line = (...args: Parameters<typeof entry>) => readableSummary(entry(...args), plan);

it('reads the same on a card, in Recent changes, in Version history and on Home', () => {
  const change = entry('MAININSTRUMENT', null, styled('Keys'));
  // What the store holds: the database key, and markup cut inside a tag.
  expect(change.summary).toMatch(/^Set MAININSTRUMENT on "Sermon" to "<p><span style="color.*<u…"$/);
  const words = 'Set Main instrument on "Sermon" to "Keys"';
  expect(toWorkspaceChanges([change], plan, NOW.getTime())?.items[0]).toMatchObject({ itemId: ACT.sermon, text: words });
  expect(groupVersions([change], plan)[0].summary).toBe(words);
  // Home holds no plan, so no column names: still no markup and no database key.
  expect(changeSummary([change], NOW)).toBe('Set Main Instrument on "Sermon" to "Keys". Paolo Reyes, 5 hr ago.');
});

it('reads entities as the characters they stand for', () => {
  expect(line('AUDIO', null, '<p>Keys&nbsp;&amp;&nbsp;pads</p>')).toBe('Set Audio on "Sermon" to "Keys & pads"');
});

it('shortens the words, not the markup', () => {
  const text = line('AUDIO', null, styled('a long note '.repeat(20)));
  expect(text).toMatch(/^Set Audio on "Sermon" to "a long note .*…"$/);
  expect(text).not.toContain('<');
});

it.each([
  ['<p></p>', null],
  ['<p>&nbsp;</p>', null],
  [styled(''), '<p>Keys</p>'],
  ['', '<p>Keys</p>'],
  [null, '<p>Keys</p>'],
])('says Cleared for a value with no words left (%j, was %j)', (after, before) => {
  expect(line('AUDIO', before, after)).toBe('Cleared Audio on "Sermon"');
});

it('does not say Cleared for a value that is only a link', () => {
  const link = '<a href="https://example.org/a" data-cell-url="https://example.org/a" class="runsheet-cell-link">https://example.org/a</a>';
  expect(line('AUDIO', null, link)).toBe('Updated Audio on "Sermon"');
});

it('says only that the field was updated when the entry does not hold the value', () => {
  const summary = `Set AUDIO on "Sermon" to "${STYLE.slice(0, 79)}…"`;
  expect(line('AUDIO', null, null, { summary })).toBe('Updated Audio on "Sermon"');
  expect(line('AUDIO', null, null, { summary: 'Cleared AUDIO on "Sermon"' })).toBe('Cleared Audio on "Sermon"');
});

it('never shows a tag or entity the store cut in the middle', () => {
  const long = (end: string) => `<p>Keys</p>${' '.repeat(STORED_VALUE_MAX)}`.slice(0, STORED_VALUE_MAX - end.length) + end;
  for (const end of ['<span style="col', '</', '<', '&nb']) expect(line('AUDIO', null, long(end))).toBe('Set Audio on "Sermon" to "Keys"');
  // A deleted activity: its name comes from the stored line.
  const gone = { itemId: 99_999, summary: 'Updated AUDIO on "<p>Opening</p><span sty…"' };
  expect(line('AUDIO', 'a', 'b', gone)).toBe('Updated Audio on "Opening"');
  expect(line('AUDIO', 'a', 'b', { ...gone, summary: 'Updated AUDIO on "<p><span sty…"' })).toBe('Updated Audio');
});

it('keeps a real "<" in the words', () => {
  expect(line('AUDIO', null, '<p>Level &lt; 5 &amp; rising</p>')).toBe('Set Audio on "Sermon" to "Level < 5 & rising"');
});

it('uses the name a team column has now, and readable words for a deleted one', () => {
  expect(line('LED WALL', null, '<p>Lyrics</p>')).toBe('Set LED / Live screens on "Sermon" to "Lyrics"');
  expect(line('STAGE_PLOT', null, '<p>Centre</p>')).toBe('Set Stage plot on "Sermon" to "Centre"');
});

it('names a standard team column as people see it when no plan is at hand', () => {
  const line = (fieldKey: string) => readableSummary({ fieldKey, itemId: 1, beforeValue: null, afterValue: '<p>Keys</p>', summary: `Set ${fieldKey} on "MC1" to "<p>Keys</p>"` } as V3ChangeLogEntry);
  expect(line('MAININSTRUMENT')).toBe('Set Main Instrument on "MC1" to "Keys"');
  expect(line('DETIAL')).toBe('Set Detail on "MC1" to "Keys"');
  expect(line('ANCHORPREACHER')).toBe('Set People on "MC1" to "Keys"');
});

it('says People for the one person column, as the Table does, and its own name where there are several', () => {
  const base = fixturePlan({ canEdit: true });
  const columns = base.columns.map((col) => (col.key === 'PLATFORM' ? { ...col, name: 'PLATFORM' } : col));
  const line = (plan: typeof base) =>
    readableSummary({ fieldKey: 'PLATFORM', itemId: null, beforeValue: null, afterValue: 'Ana Lopez', summary: 'Set PLATFORM on "MC1" to "Ana Lopez"' } as V3ChangeLogEntry, plan);
  expect(line({ ...base, columns })).toBe('Set People on "MC1" to "Ana Lopez"');
  expect(line({ ...base, columns: [...columns, { key: 'HOST', name: 'Host', kind: 'person' as const }] })).toBe('Set PLATFORM on "MC1" to "Ana Lopez"');
});

it('names a song as its card does, without the key typed in its title', () => {
  const song = { ...plan, activities: plan.activities.map((a) => (a.id === ACT.sermon ? { ...a, titleText: 'Morning Lantern (Bb-B)' } : a)) };
  const change = entry('MAININSTRUMENT', null, styled('Keys'));
  expect(readableSummary(change, song)).toBe('Set Main instrument on "Morning Lantern" to "Keys"');
  expect(readableSummary({ ...change, itemId: 99_999, summary: change.summary.replace('Sermon', 'Morning Lantern (Bb-B)') }, plan)).toBe('Set Main instrument on "Morning Lantern" to "Keys"');
});

it('keeps preacher notes hidden', () => {
  const change = entry('PreacherNotes', null, null);
  expect(change.summary).toBe(PREACHER_NOTES_CHANGE_SUMMARY);
  expect(readableSummary({ ...change, afterValue: 'secret' }, plan)).toBe(PREACHER_NOTES_CHANGE_SUMMARY);
});

it('shows no stored person key, though an editor\'s entry holds it', () => {
  const key = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const [forEditor] = entriesForReader([entry('PLATFORM', null, key)], true);
  expect(forEditor.afterValue).toBe(key);
  expect(readableSummary(forEditor, plan)).toBe('Set People on "Sermon" to "Unknown person"');
});
