/* Runsheet 255: what the draft holds of a section change made in the Table. Made-up rows. */
import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { applyDraft, createDraft, draftConflicts, draftCount, draftErrors, draftPlan, draftRowMarks, type DraftOp, type RunsheetDraft } from '@/v3/draft/model';
import { reviewCards } from '@/v3/draft/review';
import { SECTION_ROW, sectionPlan } from '../../fixtures/rows';

const START = 8 * 60;
const plan = JSON.parse(JSON.stringify(sectionPlan('sections', { canEdit: true, startMinutes: START }))) as ReturnType<typeof sectionPlan>;
const made = (...ops: DraftOp[]): RunsheetDraft => ops.reduce((draft, op) => applyDraft(plan, draft, op), createDraft(plan, 'key'));
const rowIn = (draft: RunsheetDraft, id: number) => draftPlan(plan, draft).activities.find((one) => one.id === id);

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
/** The sheet's Done on the newer plan, over what it opened on. */
const chosen = (base?: string) => applyDraft(theirs, createDraft(theirs, 'key'), timing(base));

describe('a set time chosen over one that someone else has since saved', () => {
  it('is asked about when the change says what it was chosen over', () => {
    const [conflict] = draftConflicts(theirs, chosen('end:75'));
    expect(conflict).toMatchObject({ kind: 'value', itemId: SECTION_ROW.fastSongs, field: SECTION_FIELD_KEY, yours: 'end:80', theirs: 'end:90' });
  });

  it('is made over what the plan holds when the change says nothing', () => {
    expect(draftConflicts(theirs, chosen())).toEqual([]);
  });

  it('reads in words in Review, never as it is stored', () => {
    const draft = chosen('end:75');
    const [card] = reviewCards(theirs, draft, draftConflicts(theirs, draft));
    expect(card).toMatchObject({ kind: 'field', fieldLabel: 'Section time', mine: 'Ends 9:20 AM', theirs: 'Ends 9:30 AM' });
  });
});

describe('a section change', () => {
  const convert: DraftOp = {
    kind: 'section',
    fields: [
      { id: SECTION_ROW.angelsMedley, field: SECTION_FIELD_KEY, value: 'none' },
      { id: SECTION_ROW.theJoy, field: DURATION_FIELD_KEY, value: '4' },
    ],
    insert: { beforeId: SECTION_ROW.welcome, title: 'After', section: { kind: 'none' } },
  };

  it('keeps the conversion when the next heading it was to make is deleted', () => {
    const draft = made(convert, { kind: 'delete', id: -1 });
    expect(rowIn(draft, -1)).toBeUndefined();
    expect(rowIn(draft, SECTION_ROW.angelsMedley)!.section).toEqual({ kind: 'none' });
    expect(rowIn(draft, SECTION_ROW.theJoy)!.durationMinutes).toBe(4);
    expect(draft.edits.groups).toEqual([expect.not.objectContaining({ insert: expect.anything() })]);
    expect(draftCount(draft)).toBe(1);
  });

  it('goes with its new heading when the heading is all it does', () => {
    const draft = made({ kind: 'section', fields: [], insert: { beforeId: SECTION_ROW.welcome, title: 'New section', section: { kind: 'none' } } }, { kind: 'delete', id: -1 });
    expect(draft.edits.groups).toEqual([]);
    expect(draftCount(draft)).toBe(0);
  });

  it('can be saved over a new row whose Duration box was emptied', () => {
    const draft = made(
      { kind: 'add', after: SECTION_ROW.welcome, values: { [TITLE_FIELD_KEY]: 'Prayer', [DURATION_FIELD_KEY]: '5' } },
      { kind: 'set', id: -1, field: DURATION_FIELD_KEY, value: ' ' },
      {
        kind: 'section',
        fields: [
          { id: -1, field: SECTION_FIELD_KEY, value: 'none' },
          { id: -1, field: DURATION_FIELD_KEY, value: '0' },
        ],
      },
    );
    expect(draftErrors(plan, draft)).toEqual([]);
  });

  it('that was not stored marks the converted row, its songs and the heading it was to make', () => {
    const marks = draftRowMarks(plan, { ...made(convert), errors: { 'group|g1': 'Not saved' } });
    expect([...marks].filter(([, mark]) => mark.notSaved).map(([id]) => id).sort()).toEqual([-1, SECTION_ROW.angelsMedley, SECTION_ROW.theJoy].sort());
  });
});
