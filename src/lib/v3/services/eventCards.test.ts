import { entryDate, entryRows, groupEventCards, normalizeEventId } from './eventCards';
import type { ServiceRow } from './serviceList';

const EVENT = '5b1f7c52-8a43-8e10-9d2b-0c6a4f3e1a77';

function row(id: number, over: Partial<ServiceRow> = {}): ServiceRow {
  return {
    id,
    title: `MNL Prayer Night // December 18, 2026 // ${id}`,
    name: 'MNL Prayer Night',
    campus: 'MNL',
    kind: 'other',
    date: '2026-12-18',
    time: '7PM',
    group: 'week',
    canEdit: false,
    flags: { youServe: false, changed: false, keyRolesUnfilled: false, teamOnly: null },
    eventId: EVENT,
    ...over,
  };
}

describe('groupEventCards', () => {
  it('makes one card of runsheets sharing an event id, campus and date, with sessions by start time', () => {
    const entries = groupEventCards([row(2, { time: '7PM' }), row(1, { time: '9AM' }), row(3, { time: '11:30AM' })]);
    expect(entries).toHaveLength(1);
    const [card] = entries;
    expect(card.kind).toBe('event');
    expect(entryRows(card).map((r) => r.id)).toEqual([1, 3, 2]);
    expect(entryDate(card)).toBe('2026-12-18');
  });

  it('puts the card where its first runsheet was and keeps the other rows in order', () => {
    const entries = groupEventCards([row(10, { eventId: null, name: 'Before' }), row(1), row(11, { eventId: null, name: 'Between' }), row(2)]);
    expect(entries.map((e) => (e.kind === 'row' ? e.row.id : 'card'))).toEqual([10, 'card', 11]);
  });

  it('groups explicit events on a Sunday and when named Youth, Kids, FY or Grow', () => {
    for (const [name, kind] of [['MNL Youth Camp', 'youth'], ['MNL Kids Camp', 'kids'], ['MNL FY Night', 'youth'], ['MNL Grow Day', 'grow'], ['MNL Sunday Special', 'sunday']] as const) {
      const entries = groupEventCards([row(1, { name, kind, date: '2026-12-20' }), row(2, { name, kind, date: '2026-12-20', time: '9AM' })]);
      expect(entries.map((e) => e.kind)).toEqual(['event']);
    }
  });

  it('never groups without an event id: same title, date and campus stay separate', () => {
    for (const eventId of [null, undefined, '', '   ']) {
      const entries = groupEventCards([row(1, { eventId }), row(2, { eventId })]);
      expect(entries.map((e) => e.kind)).toEqual(['row', 'row']);
    }
  });

  it('never groups different event ids, whatever the title and date', () => {
    const entries = groupEventCards([row(1), row(2, { eventId: '00000000-0000-8000-8000-000000000002' })]);
    expect(entries.map((e) => e.kind)).toEqual(['row', 'row']);
  });

  it('never groups across campus or date, and never without a campus or date', () => {
    expect(groupEventCards([row(1), row(2, { campus: 'BNE' })]).map((e) => e.kind)).toEqual(['row', 'row']);
    expect(groupEventCards([row(1), row(2, { date: '2026-12-19' })]).map((e) => e.kind)).toEqual(['row', 'row']);
    expect(groupEventCards([row(1, { campus: null }), row(2, { campus: null })]).map((e) => e.kind)).toEqual(['row', 'row']);
    expect(groupEventCards([row(1, { date: null }), row(2, { date: null })]).map((e) => e.kind)).toEqual(['row', 'row']);
  });

  it('leaves a lone session with an event id as a normal row', () => {
    expect(groupEventCards([row(1)]).map((e) => e.kind)).toEqual(['row']);
  });

  it('matches an event id regardless of case and padding', () => {
    expect(groupEventCards([row(1), row(2, { eventId: ` ${EVENT.toUpperCase()} ` })]).map((e) => e.kind)).toEqual(['event']);
  });

  it('keeps two regular Sunday services separate', () => {
    const sunday = { name: 'MNL Crowne', kind: 'sunday' as const, date: '2026-12-20', eventId: null };
    expect(groupEventCards([row(1, { ...sunday, time: '9AM' }), row(2, { ...sunday, time: '11AM' })]).map((e) => e.kind)).toEqual(['row', 'row']);
  });
});

describe('normalizeEventId', () => {
  it('returns null for anything that is not a non-empty string', () => {
    expect([undefined, null, '', ' ', 5].map(normalizeEventId)).toEqual([null, null, null, null, null]);
    expect(normalizeEventId(' ABC ')).toBe('abc');
  });
});
