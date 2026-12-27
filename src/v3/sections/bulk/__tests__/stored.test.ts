/* Runsheet 255 (A4): the section changes of a stored draft, as the steps Undo takes. Made-up rows. */
import type { SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { createDraft } from '@/v3/draft/model';
import type { StoredResult } from '@/v3/workspace/cardsDraft/useCardsDraft';
import { SECTION_ROW, sectionPlan } from '../../fixtures/rows';
import { storedSections } from '../stored';

const plan = sectionPlan('before', { canEdit: true, startMinutes: 8 * 60 });
const rows = plan.activities;
const cell = (itemId: number, field: string, before: string, after: string): StoredResult['changes'][number] => ({
  kind: 'field',
  itemId,
  field,
  fieldKind: field === 'SECTION' ? 'section' : 'duration',
  before,
  after,
  title: '',
});
const answer = (changes: StoredResult['changes']) => ({ status: 'saved', items: [], conflicts: [], newIds: {}, changes }) as unknown as Extract<SaveDraftResult, { items: unknown }>;
const steps = (changes: StoredResult['changes']) => storedSections(createDraft(plan), answer(changes), rows, rows);

describe('a section value stored outside a group', () => {
  it('is one step with the minutes of its row, and leaves other minutes to their own', () => {
    const id = SECTION_ROW.fastSongs;
    const [one, ...more] = steps([cell(SECTION_ROW.angelsMedley, 'DURATION', '0', '8'), cell(id, 'DURATION', '15', '0'), cell(id, 'SECTION', '', 'none')]);
    expect(more).toEqual([]);
    expect(one).toEqual({
      id,
      forward: { fields: [{ itemId: id, field: 'SECTION', baseValue: '', value: 'none' }, { itemId: id, field: 'DURATION', baseValue: '15', value: '0' }] },
      back: { fields: [{ itemId: id, field: 'SECTION', baseValue: 'none', value: '' }, { itemId: id, field: 'DURATION', baseValue: '0', value: '15' }] },
      headingId: null,
    });
  });

  it('is no step for a row this Save made: that row is taken out whole', () => {
    expect(steps([cell(9999, 'SECTION', '', 'none'), cell(9999, 'DURATION', '5', '0')])).toEqual([]);
  });
});
