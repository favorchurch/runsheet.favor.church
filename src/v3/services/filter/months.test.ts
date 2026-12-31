import { filterChips, filterRows } from './index';
import type { ServiceGroupView, ServiceRowView } from '../model';

const row = (id: number, name: string, date = '2026-12-24'): ServiceRowView => ({
  id, name, title: name, campus: 'MNL', kind: 'other', date, time: '7PM', group: 'later', canEdit: true,
  flags: { youServe: false, changed: false, keyRolesUnfilled: false, teamOnly: null },
});

const months = 'january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec'.split(' ');

describe('month words in service filters', () => {
  it.each(months)('does not offer %s in any letter case, including next to another word', (month) => {
    for (const spelling of [month, month.toUpperCase(), month[0].toUpperCase() + month.slice(1)]) {
      const chips = filterChips([row(1, `${spelling} Prayer`), row(2, 'Worship')]);
      expect(chips).toEqual([
        { key: 'prayer', label: 'Prayer', words: ['prayer'] },
        { key: 'worship', label: 'Worship', words: ['worship'] },
      ]);
    }
  });

  it('keeps typed month searches matching dates and names', () => {
    const groups: ServiceGroupView[] = [{ key: 'later', label: 'Later', services: [
      row(1, 'Prayer', '2026-12-24'), row(2, 'December Gathering', '2026-11-01'), row(3, 'Worship', '2026-10-01'),
    ] }];
    expect(filterRows(groups, null, false, 'dEcEmBeR')[0].services.map((service) => service.id)).toEqual([1, 2]);
  });
});
