import { eventSessionGuid } from './eventRunsheetIdentity';

describe('eventSessionGuid', () => {
  const session = { campus: 'MNL' as const, title: 'Prayer Night', date: '2027-03-14', time: '9AM' };

  it('uses the same identity for equivalent session spelling and time', () => {
    const first = eventSessionGuid(session);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(eventSessionGuid({ ...session, title: 'prayer-night', time: '09:00' })).toBe(first);
  });

  it('separates campus, date, title, time, and deterministic collision slots', () => {
    const first = eventSessionGuid(session);
    const alternatives = [
      eventSessionGuid({ ...session, campus: 'BNE' }),
      eventSessionGuid({ ...session, date: '2027-03-15' }),
      eventSessionGuid({ ...session, title: 'Worship Night' }),
      eventSessionGuid({ ...session, time: '10AM' }),
      eventSessionGuid(session, 1),
      eventSessionGuid(session, 2),
    ];
    expect(new Set([first, ...alternatives]).size).toBe(7);
    expect(eventSessionGuid(session, 1)).toBe(alternatives[4]);
  });

  it('rejects invalid sessions and collision slots', () => {
    expect(() => eventSessionGuid({ ...session, time: 'invalid' })).toThrow();
    expect(() => eventSessionGuid(session, -1)).toThrow();
    expect(() => eventSessionGuid(session, 0.5)).toThrow();
  });
});
