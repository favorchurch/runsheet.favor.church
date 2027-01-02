import { walkRows } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY, type PlanActivity } from '@/lib/v3/plan/types';
import { sectionPlan, SECTION_ROW, type SectionScene } from '@/v3/sections/fixtures/rows';
import { editForm, endAfterStart, evaluate, formValues, openForm, reachOf, removalMoves, rowsAfter, shareHint, shareMinutes, type SheetForm, type SheetMode } from '@/v3/sections/sheet/model';
import { ACT } from '../../fixtures/data';
import { retime } from '../../model';

/* Runsheet 255: what the section sheet opens with, says and stores (DESIGN.md A4, A5). Made-up rows. */

const START = 8 * 60;
const plan = (scene: SectionScene) => sectionPlan(scene, { canEdit: true, startMinutes: START });
const open = (rows: readonly PlanActivity[], id: number, mode: SheetMode, form: Partial<SheetForm> = {}) => {
  const opened = { ...openForm(rows, id, mode, START), ...form };
  return { form: opened, result: evaluate(rows, id, mode, START, opened) };
};

describe('convert to section', () => {
  const today = plan('before').activities;

  it('opens on Ends at with the end the row had, shares its minutes and offers the next heading', () => {
    const { form, result } = open(today, ACT.fastSongs, 'convert');
    expect(form).toMatchObject({ kind: 'end', at: '09:15', split: true, nextTitle: 'After Fast Songs' });
    expect(form.minutes[SECTION_ROW.angelsMedley]).toBe('8');
    expect(form.minutes[SECTION_ROW.theJoy]).toBe('7');
    expect(result.say).toBe('Activities total 15 min. Later activities keep their times.');
    expect(result.warn).toBe(false);
  });

  it('stores the heading, the shared minutes and the next heading as one change', () => {
    const { result } = open(today, ACT.fastSongs, 'convert');
    expect(result.change?.fields.map(({ itemId, field, value }) => [itemId, field, value])).toEqual([
      [ACT.fastSongs, 'SECTION', 'end:75'],
      [ACT.fastSongs, DURATION_FIELD_KEY, '0'],
      [SECTION_ROW.angelsMedley, DURATION_FIELD_KEY, '8'],
      [SECTION_ROW.theJoy, DURATION_FIELD_KEY, '7'],
    ]);
    expect(result.change?.insert).toEqual({ beforeItemId: ACT.mc1, title: 'After Fast Songs', section: { kind: 'none' } });
  });

  it('escapes what is typed as the next heading\'s name, and needs one', () => {
    expect(open(today, ACT.fastSongs, 'convert', { nextTitle: 'Q&A <2>' }).result.change?.insert?.title).toBe('Q&amp;A &lt;2&gt;');
    const blank = open(today, ACT.fastSongs, 'convert', { nextTitle: '  ' }).result;
    expect(blank.badNext).toBe(true);
    expect(blank.canSave).toBe(false);
  });

  it('a row with no songs under it keeps its own end and moves nothing later (condition 1)', () => {
    const { form, result } = open(today, ACT.mc1, 'convert');
    expect(form).toMatchObject({ kind: 'end', at: '09:18', split: true });
    expect(result.off).toBe('3 min free. ');
    expect(result.moves).toBe('');
  });

  it('unticked, says what moves before anything is saved', () => {
    const { result } = open(today, ACT.mc1, 'convert', { split: false });
    expect(result.moves).toMatch(/^Slow Songs and what follows start 3 min earlier, 9:15 AM\.$/);
    expect(result.change?.insert).toBeUndefined();
  });

  it('leaves the next heading unticked for a row with no time and no songs', () => {
    const rows = retime(today.map((row) => (row.id === ACT.mc1 ? { ...row, durationMinutes: 0 } : row)), START);
    expect(open(rows, ACT.mc1, 'convert').form).toMatchObject({ kind: 'none', split: false });
  });

  it('shares whole minutes, the first row taking the rest', () => {
    expect(shareMinutes(15, 2)).toEqual([8, 7]);
    expect(shareMinutes(2, 3)).toEqual([2, 0, 0]);
    expect(shareMinutes(7.5, 2)).toEqual([4.5, 3]);
    expect(shareMinutes(15, 0)).toEqual([]);
  });
});

describe('the box of the next section', () => {
  const today = plan('before').activities;
  const press = (rows: readonly PlanActivity[], form: SheetForm, patch: Partial<SheetForm>) => editForm(rows, ACT.fastSongs, 'convert', START, form, patch);
  const opened = openForm(today, ACT.fastSongs, 'convert', START);
  const result = (rows: readonly PlanActivity[], form: SheetForm) => evaluate(rows, ACT.fastSongs, 'convert', START, form);

  it('takes an end and a length nobody typed to the end of every row listed, and back', () => {
    const unticked = press(today, opened, { split: false });
    expect(unticked).toMatchObject({ at: '10:46', length: '106' });
    expect(result(today, unticked).say).toBe('Activities total 106 min. Later activities keep their times.');
    expect(result(today, unticked).change?.fields).toContainEqual(expect.objectContaining({ field: 'SECTION', value: 'end:166' }));
    const back = press(today, unticked, { split: true });
    expect(formValues(back)).toEqual(formValues(opened));
  });

  it('leaves a typed end and a typed length where they are', () => {
    const typed = press(today, press(today, opened, { at: '09:30' }), { length: '20' });
    expect(press(today, typed, { split: false })).toMatchObject({ at: '09:30', length: '20' });
    const typedBack = press(today, press(today, typed, { at: opened.at }), { length: opened.length });
    expect(formValues(typedBack)).toEqual(formValues(opened));
  });

  it('keeps the seconds of the end it follows', () => {
    const rows = retime(plan('before').activities.map((row) => (row.id === ACT.mc1 ? { ...row, durationMinutes: 197 / 60 } : row)), START);
    const unticked = press(rows, openForm(rows, ACT.fastSongs, 'convert', START), { split: false });
    expect(result(rows, unticked).section).toEqual({ kind: 'end', minutes: expect.closeTo(walkRows(rows, 0).plannedEndMinutes, 6) });
    expect(result(rows, unticked).moves).toBe('');
  });

  it('opens at the followed end where the box opens unticked, and keeps an end the fixture typed', () => {
    expect(openForm(today, ACT.fastSongs, 'convert', START, { split: false }).at).toBe('10:46');
    expect(openForm(today, ACT.fastSongs, 'convert', START, { split: false, at: '09:20' }).at).toBe('09:20');
  });

  it('counts the activities with no time that share the row\'s minutes', () => {
    expect(shareHint(today, ACT.fastSongs)).toBe('Fast Songs had 15 min. It is shared by the 2 activities with no time.');
    const one = retime(today.map((row) => (row.id === SECTION_ROW.theJoy ? { ...row, durationMinutes: 7 } : row)), START);
    expect(shareHint(one, ACT.fastSongs)).toBe('Fast Songs had 15 min. It is shared by the activity with no time.');
    expect(shareHint(today, ACT.mc1)).toBe('MC1 had 3 min. No activity right under it is missing a time.');
  });
});

describe('what cannot be saved', () => {
  const rows = plan('sections').activities;
  const timing = (form: Partial<SheetForm>) => open(rows, SECTION_ROW.fastSongs, 'timing', form).result;

  it.each(['07:00', '09:00', ''])('an end of "%s", at or before the start of a 9:00 section', (at) => {
    const result = timing({ kind: 'end', at });
    expect(result.badEnd).toBe(true);
    expect(result.canSave).toBe(false);
    expect(result.change).toBeNull();
  });

  it.each(['', 'abc', '0'])('a length of "%s"', (length) => {
    const result = timing({ kind: 'length', length });
    expect(result.badLength).toBe(true);
    expect(result.canSave).toBe(false);
  });

  it('a row\'s minutes that are not minutes', () => {
    const result = timing({ minutes: { ...openForm(rows, SECTION_ROW.fastSongs, 'timing', START).minutes, [SECTION_ROW.theJoy]: '1:99' } });
    expect(result.badRows).toBe(true);
    expect(result.canSave).toBe(false);
  });

  it('nothing, while the form says what the row already holds', () => {
    expect(timing({}).canSave).toBe(false);
    expect(timing({ kind: 'end', at: '09:20' }).change?.fields).toEqual([expect.objectContaining({ field: 'SECTION', value: 'end:80' })]);
  });
});

describe('an end typed as a clock time', () => {
  it('is minutes after the runsheet starts', () => {
    expect(endAfterStart('09:15', START, 180)).toBe(75);
    expect(endAfterStart('07:00', START, 180)).toBe(-60);
    expect(endAfterStart('9 past', START, 180)).toBeNull();
  });

  it('just past midnight is the next day\'s for a late service, before any row runs that far', () => {
    const late = 23 * 60;
    expect(endAfterStart('00:15', late, 30)).toBe(75);
    expect(endAfterStart('07:00', START, 180)).toBe(-60);
    // A Global start on the day before reads the same clock.
    expect(endAfterStart('17:15', -7 * 60, 60)).toBe(15);
  });

  it('left as it opened is the end the rows had, to the second', () => {
    const served = plan('before').activities;
    const rows = retime(served.map((row) => (row.id === ACT.mc1 ? { ...row, durationMinutes: 197 / 60 } : row)), START);
    const { form, result } = open(rows, ACT.mc1, 'convert');
    expect(form.at).toBe('09:18');
    expect(result.section).toEqual({ kind: 'end', minutes: expect.closeTo(75 + 197 / 60, 6) });
    expect(result.moves).toBe('');
  });

  it('after midnight is the next day\'s while the service runs past midnight', () => {
    const late = 23 * 60;
    expect(endAfterStart('00:30', late, 120)).toBe(90);
    expect(endAfterStart('00:30', START, 120)).toBe(-450);
    const rows = retime(plan('sections').activities, late);
    expect(reachOf(rows)).toBeGreaterThan(60);
    const id = SECTION_ROW.message;
    const form = { ...openForm(rows, id, 'timing', late), kind: 'end' as const, at: '02:00' };
    expect(evaluate(rows, id, 'timing', late, form).badEnd).toBe(false);
  });
});

describe('the rows once a change is stored', () => {
  const served = plan('before');

  it('takes the stored values, adds the heading at its place and walks the times again', () => {
    const change = open(served.activities, ACT.fastSongs, 'convert').result.change!;
    const next = rowsAfter(served, served.activities, change, change.fields, 900);
    const at = (id: number) => next.findIndex((row) => row.id === id);
    expect(next[at(ACT.fastSongs)]).toMatchObject({ section: { kind: 'end', minutes: 75 }, durationMinutes: 0 });
    expect(next[at(SECTION_ROW.angelsMedley)].durationMinutes).toBe(8);
    expect(next[at(900)]).toMatchObject({ titleText: 'After Fast Songs', section: { kind: 'none' } });
    expect(at(900)).toBe(at(ACT.mc1) - 1);
    expect(walkRows(next, START).rows[at(ACT.mc1)].plannedStartMinutes).toBe(walkRows(served.activities, START).rows[at(ACT.mc1) - 1].plannedStartMinutes);
  });

  it('turns a removed heading and cleared SECTION back into the rows there were', () => {
    const change = open(served.activities, ACT.fastSongs, 'convert').result.change!;
    const next = rowsAfter(served, served.activities, change, change.fields, 900);
    const back = change.fields.map(({ itemId, field }) => ({ itemId, field, value: field === 'SECTION' ? '' : itemId === ACT.fastSongs ? '15' : '0' }));
    const undone = rowsAfter(served, next, { fields: [], remove: { itemId: 900, title: 'After Fast Songs', section: 'none' } }, back, null);
    expect(undone.map((row) => [row.id, row.durationMinutes, row.section, row.plannedStartMinutes])).toEqual(
      served.activities.map((row) => [row.id, row.durationMinutes, row.section, row.plannedStartMinutes]),
    );
  });
});

describe('what a delete of a heading moves', () => {
  it('is nothing for a heading nothing depends on, and is said where a set end stops holding or starts to', () => {
    const rows = plan('sections').activities;
    expect(removalMoves(rows, SECTION_ROW.preService, START)).toBe('');
    // Its rows join Slow Songs, whose set end then ends the runsheet.
    expect(removalMoves(rows, SECTION_ROW.message, START)).toBe('Planned end moves to 9:38 AM.');
    const free = plan('free').activities;
    expect(removalMoves(free, SECTION_ROW.fastSongs, START)).toMatch(/and what follows start 2 min earlier/);
    // Several rows at once (runsheet 756): what moves once all of them are out, said once.
    expect(removalMoves(rows, [SECTION_ROW.message], START)).toBe(removalMoves(rows, SECTION_ROW.message, START));
    const last = rows.slice(-3).map((row) => row.id);
    const end = removalMoves(rows, last, START);
    expect(end).toMatch(/^Planned end moves to /);
    expect(end).not.toBe(removalMoves(rows, last[2], START));
    expect(removalMoves(rows, [], START)).toBe('');
  });
});
