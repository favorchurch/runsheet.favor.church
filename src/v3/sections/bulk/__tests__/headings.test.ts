/* Runsheet 255: the set time on each Table heading. Made-up rows. */
import { SECTION_ROW, sectionPlan } from '../../fixtures/rows';
import { tableHeadings } from '../headings';

const START = 8 * 60;
const over = sectionPlan('over', { canEdit: true, startMinutes: START }).activities;
const gone = (id: number) => (row: { id: number }) => row.id === id;

describe('the set time on each heading', () => {
  it('leaves a deleted row out of its section\'s time', () => {
    expect(tableHeadings(over, () => false, START).get(SECTION_ROW.fastSongs)).toEqual({ setTime: 'Ends 9:15\xa0AM', off: '3 min over' });
    expect(tableHeadings(over, gone(SECTION_ROW.angelsMedley), START).get(SECTION_ROW.fastSongs)).toEqual({ setTime: 'Ends 9:15\xa0AM', off: '5 min free' });
  });

  it('keeps the set time of a deleted heading, with nothing over or free', () => {
    expect(tableHeadings(over, gone(SECTION_ROW.fastSongs), START).get(SECTION_ROW.fastSongs)).toEqual({ setTime: 'Ends 9:15\xa0AM', off: '' });
  });
});
