import { describe, expect, it } from '@jest/globals';
import { activityRows, risingOrders, savedRow, sameContent, stableText, templateTypeOf } from './model';

const saved = (id: number, order: number) => ({ id, order, title: 'x', values: {} });

describe('reset model', () => {
  it('reads the template type from the title as the service lists do', () => {
    expect(['MNL Service // January 10, 2027 // 10AM', 'MNL Friday Youth // January 8, 2027 // 7PM', 'MNL Kids // January 9, 2027 // 9AM', 'MNL Grow // January 12, 2027 // 7PM', 'MNL Gala // January 8, 2027 // 7PM'].map(templateTypeOf)).toEqual(['sunday', 'youth', 'kids', 'grow', 'events']);
  });

  it('keeps rising orders and parts ties', () => {
    expect(risingOrders([saved(1, 1), saved(2, 3), saved(3, 3), saved(4, 4), saved(5, 9)])).toEqual([1, 3, 4, 5, 9]);
  });

  it('keeps every stored value as it is and never a preacher note', () => {
    const row = savedRow({ Id: 1, Title: 'A', Order: 2, StartDateTime: '2027-01-10T10:00:00', AttributeValues: { DURATION: { Value: '3.283333333333333' }, AUDIO: { Value: '' }, PreacherNotes: { Value: 'x' } } } as any);
    expect(row).toEqual({ id: 1, order: 2, title: 'A', values: { DURATION: '3.283333333333333' }, item: { StartDateTime: '2027-01-10T10:00:00' } });
    expect(sameContent(row, { ...row, values: { ...row.values, AUDIO: '' } })).toBe(true);
    expect(sameContent(row, { ...row, values: { DURATION: '3.283333' } })).toBe(false);
  });

  it('leaves out roster rows, in runsheet order', () => {
    expect(activityRows([{ Id: 3, Title: 'C', Order: 1 }, { Id: 1, Title: 'Roster: Host', Order: 0 }, { Id: 2, Title: 'B', Order: 1 }]).map((r) => r.Id)).toEqual([2, 3]);
  });

  it('compares data whatever the order of its keys', () => {
    expect(stableText({ b: 1, a: [{ d: 1, c: 2 }] })).toBe(stableText({ a: [{ c: 2, d: 1 }], b: 1 }));
    expect(stableText([1, 2])).not.toBe(stableText([2, 1]));
  });
});
