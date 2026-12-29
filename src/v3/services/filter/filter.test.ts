import { ARCHIVED_CHIP, filterChips, filterRows, readFilterAddress, writeFilterAddress } from './index';
import type { ServiceGroupView, ServiceRowView } from '../model';
import type { GlobalRowView } from '../global/model';

const row = (id: number, name: string, extra: Partial<ServiceRowView> = {}): ServiceRowView => ({
  id, name, title: name, campus: 'MNL', kind: 'other', date: '2026-12-24', time: '7:00 PM', group: 'later', canEdit: true,
  flags: { youServe: false, changed: false, keyRolesUnfilled: false, teamOnly: null }, ...extra,
});
const group = (services: ServiceRowView[], key: ServiceGroupView['key'] = 'later'): ServiceGroupView => ({ key, label: key, services });

describe('service filters', () => {
  it('makes distinct, ordered chips from upcoming names, joining adjacent words with the same rows', () => {
    const rows = [row(1, 'MNL Christmas Eve Service'), row(2, 'MNL Christmas Eve Service'), row(3, 'MNL Presence Service'), row(4, 'MNL Old Service', { group: 'archived' })];
    expect(filterChips(rows)).toEqual([{ key: 'christmas-eve', label: 'Christmas Eve', words: ['christmas', 'eve'] }, { key: 'presence', label: 'Presence', words: ['presence'] }]);
    expect(filterChips([row(1, 'Sunday Service'), row(2, 'Sunday Service')])).toEqual([]);
    expect(filterChips([row(1, 'Alpha'), row(2, 'Service')])).toEqual([]);
    expect(filterChips(Array.from({ length: 10 }, (_, i) => row(i, `Word${String.fromCharCode(65 + i)}`)))).toHaveLength(8);
  });

  it.each(['kids', '7PM', '24 December', 'Auditorium'])('matches displayed text %s', (query) => {
    const services = [row(1, 'Evening', { kind: 'kids', meta: 'Main Auditorium' }), row(2, 'Morning', { date: '2026-11-01', time: '9AM' })];
    expect(filterRows([group(services)], null, false, query)[0].services.map((item) => item.id)).toEqual([1]);
  });

  it('does not find a service of the day before by "today" while it runs past midnight', () => {
    const services = [row(1, 'Late', { group: 'today', runsPastMidnight: true, fromYesterday: true }), row(2, 'Morning', { group: 'today', date: '2026-12-25' })];
    expect(filterRows([group(services, 'today')], null, false, 'today')[0].services.map((item) => item.id)).toEqual([2]);
    expect(filterRows([group(services, 'today')], null, false, '24 december')[0].services.map((item) => item.id)).toEqual([1]);
  });

  it('finds every Global row by global, including names without that word', () => {
    const global = (key: string, name: string): GlobalRowView => ({ key, name, scheduleId: 1, manilaDate: '2026-12-24', date: '2026-12-24', time: '7PM', manilaTime: '7PM', group: 'later', runsheetId: null, createdBy: null, youServe: false, away: false });
    const groups = [{ key: 'later' as const, label: 'Later', rows: [global('1', 'Prayer'), global('2', 'Worship')] }];
    expect(filterRows(groups, null, false, 'global')[0].rows).toHaveLength(2);
  });

  it('shows only archived rows when selected', () => {
    const groups = [group([row(1, 'Upcoming'), row(3, 'Prayer')]), group([row(2, 'Old', { group: 'archived' })], 'archived')];
    const chip = filterChips(groups[0].services)[0];
    expect(filterRows(groups, chip, true, '').map((g) => g.services[0].id)).toEqual([2]);
    expect(filterRows(groups, null, false, '')[0].services.map((item) => item.id)).toEqual([1, 3]);
    expect(ARCHIVED_CHIP).toBe('archived');
  });

  it('ignores a chip missing after a campus change while retaining the typed query', () => {
    const chip = filterChips([row(1, 'Presence'), row(2, 'Prayer')])[0];
    const other = [group([row(3, 'Worship', { campus: 'BNE' }), row(4, 'Youth', { campus: 'BNE', time: '9AM' })])];
    expect(filterRows(other, chip, false, '7pm')[0].services.map((item) => item.id)).toEqual([3]);
  });

  it('round trips address values and preserves other parameters and hash', () => {
    const address = writeFilterAddress('/services?campus=MNL#list', { show: 'presence', q: '7pm' });
    expect(address).toBe('/services?campus=MNL&show=presence&q=7pm#list');
    expect(readFilterAddress(address.split('?')[1].split('#')[0])).toEqual({ show: 'presence', q: '7pm' });
    expect(writeFilterAddress(address, { show: '', q: '' })).toBe('/services?campus=MNL#list');
    expect(readFilterAddress('?show=unknown&q=kids')).toEqual({ show: 'unknown', q: 'kids' });
  });
});
