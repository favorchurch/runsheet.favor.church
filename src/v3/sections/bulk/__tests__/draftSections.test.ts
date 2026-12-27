/* Runsheet 255: what the draft holds of a section change made in the Table. Made-up rows. */
import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY } from '@/lib/v3/plan/types';
import { applyDraft, createDraft, draftConflicts, draftPlan, draftRowMarks, type DraftOp, type RunsheetDraft } from '@/v3/draft/model';
import { reviewCards } from '@/v3/draft/review';
import { SECTION_ROW, sectionPlan } from '../../fixtures/rows';
import { tableHeadings } from '../headings';

const START = 8 * 60;
const plan = JSON.parse(JSON.stringify(sectionPlan('sections', { canEdit: true, startMinutes: START }))) as ReturnType<typeof sectionPlan>;
const made = (...ops: DraftOp[]): RunsheetDraft => ops.reduce((draft, op) => applyDraft(plan, draft, op), createDraft(plan, 'key'));
const rowIn = (draft: RunsheetDraft, id: number) => draftPlan(plan, draft).activities.find((one) => one.id === id)!;

/** The plan after someone else saved another set time on Fast Songs. */
const theirs = {
  ...plan,
  loadedAt: new Date(Date.parse(plan.loadedAt) + 60_000).toISOString(),
  activities: plan.activities.map((one) => (one.id === SECTION_ROW.fastSongs ? { ...one, section: { kind: 'end' as const, minutes: 90 } } : one)),
};
const timing = (base?: string): DraftOp => ({
  kind: 'section',
  fields: [{ id: SECTION_ROW.fastSongs, field: SECTION_FIELD_KEY, value: 'end:80', ...(base === undefined ? {} : { base }) }],
});

describe('a heading takes no minutes', () => {
  const minutes = (id: number, value: string): DraftOp => ({ kind: 'set', id, field: DURATION_FIELD_KEY, value });

  it.each(['7', '', ' ', 'abc'])('drops "%s" typed or pasted on a stored heading', (value) => {
    expect(made(minutes(SECTION_ROW.fastSongs, value)).edits.cells).toEqual({});
  });

  it('drops minutes on a row the draft made a heading, and takes them once it is an activity again', () => {
    const convert: DraftOp = {
      kind: 'section',
      fields: [
        { id: SECTION_ROW.angelsMedley, field: SECTION_FIELD_KEY, value: 'none' },
        { id: SECTION_ROW.angelsMedley, field: DURATION_FIELD_KEY, value: '0' },
      ],
    };
    const converted = made(convert);
    expect(rowIn(applyDraft(plan, converted, minutes(SECTION_ROW.angelsMedley, '7')), SECTION_ROW.angelsMedley)).toMatchObject({ durationMinutes: 0, section: { kind: 'none' } });
    const back = applyDraft(plan, converted, { kind: 'section', fields: [{ id: SECTION_ROW.angelsMedley, field: SECTION_FIELD_KEY, value: '' }] });
    expect(rowIn(applyDraft(plan, back, minutes(SECTION_ROW.angelsMedley, '7')), SECTION_ROW.angelsMedley).durationMinutes).toBe(7);
  });
});

describe('a set time chosen over one that someone else has since saved', () => {
  it('is asked about when the change says what it was chosen over', () => {
    const [conflict] = draftConflicts(theirs, made(timing('end:75')));
    expect(conflict).toMatchObject({ kind: 'value', itemId: SECTION_ROW.fastSongs, field: SECTION_FIELD_KEY, yours: 'end:80', theirs: 'end:90' });
  });

  it('is made over what the plan holds when the change says nothing', () => {
    expect(draftConflicts(plan, made(timing()))).toEqual([]);
  });

  it('reads in words in Review, never as it is stored', () => {
    const draft = made(timing('end:75'));
    const [card] = reviewCards(theirs, draft, draftConflicts(theirs, draft));
    expect(card).toMatchObject({ kind: 'field', fieldLabel: 'Section time', mine: 'Ends 9:20 AM', theirs: 'Ends 9:30 AM' });
  });
});

describe('a section change that was not stored', () => {
  it('marks the converted row, its songs and the heading it was to make', () => {
    const draft = made({
      kind: 'section',
      fields: [
        { id: SECTION_ROW.angelsMedley, field: SECTION_FIELD_KEY, value: 'none' },
        { id: SECTION_ROW.theJoy, field: DURATION_FIELD_KEY, value: '4' },
      ],
      insert: { beforeId: SECTION_ROW.welcome, title: 'After', section: { kind: 'none' } },
    });
    const marks = draftRowMarks(plan, { ...draft, errors: { 'group|g1': 'Not saved' } });
    expect([...marks].filter(([, mark]) => mark.notSaved).map(([id]) => id).sort()).toEqual([-1, SECTION_ROW.angelsMedley, SECTION_ROW.theJoy].sort());
  });
});

describe('the set time on each heading', () => {
  const gone = (id: number) => (row: { id: number }) => row.id === id;

  it('leaves a deleted row out of its section\'s time', () => {
    const over = sectionPlan('over', { canEdit: true, startMinutes: START }).activities;
    expect(tableHeadings(over, () => false, START).get(SECTION_ROW.fastSongs)).toEqual({ setTime: 'Ends 9:15 AM', off: '3 min over' });
    expect(tableHeadings(over, gone(SECTION_ROW.angelsMedley), START).get(SECTION_ROW.fastSongs)).toEqual({ setTime: 'Ends 9:15 AM', off: '5 min free' });
  });

  it('keeps the set time of a deleted heading, with nothing over or free', () => {
    const over = sectionPlan('over', { canEdit: true, startMinutes: START }).activities;
    expect(tableHeadings(over, gone(SECTION_ROW.fastSongs), START).get(SECTION_ROW.fastSongs)).toEqual({ setTime: 'Ends 9:15 AM', off: '' });
  });
});
