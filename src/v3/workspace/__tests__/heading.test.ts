import { serviceSchedule } from '@/v3/live-edit/lifecycle';
import { globalViewerTime } from '../globalTime';
import { planLoadState, serviceHeading, titleStartMinutes, workspaceHeading } from '../heading';
import { captureReadingAnchor, restoreReadingAnchor } from '../readingPosition';

describe('serviceHeading', () => {
  it('splits "{prefix} // {date} // {time}" names into title, time and sub line', () => {
    expect(serviceHeading('Sunday Service // Sun 13 Dec // 9AM', 'Main Auditorium')).toEqual({
      title: 'Sunday Service',
      time: '9AM',
      sub: 'Sun 13 Dec · Main Auditorium',
    });
    expect(serviceHeading('Youth Night // 11:30PM')).toEqual({ title: 'Youth Night', time: '11:30PM', sub: '' });
  });

  it('shows other names as they are', () => {
    expect(serviceHeading('Christmas Eve Candlelight', 'Main Auditorium')).toEqual({
      title: 'Christmas Eve Candlelight',
      sub: 'Main Auditorium',
    });
    expect(serviceHeading('Grow // Session 4')).toEqual({ title: 'Grow // Session 4', sub: '' });
    expect(serviceHeading('Session // 13:99PM')).toEqual({ title: 'Session // 13:99PM', sub: '' });
    expect(serviceHeading('Session // 0AM')).toEqual({ title: 'Session // 0AM', sub: '' });
    expect(serviceHeading('  ')).toEqual({ title: 'Runsheet', sub: '' });
  });
});

describe('Global runsheet heading (#286)', () => {
  const NAME = 'Global Prayer Night // January 20, 2027 // 6PM';
  const schedule = serviceSchedule(NAME);

  it('reads the start from the title', () => {
    expect(titleStartMinutes(NAME)).toBe(18 * 60);
    expect(titleStartMinutes('Global Prayer Night')).toBeNull();
  });

  it('shows "<name> · 6PM" over "<Wed 20 Jan> · Global" in Manila', () => {
    expect(workspaceHeading(NAME, '', schedule, globalViewerTime('2027-01-20', 18 * 60, 'MNL'))).toEqual({
      title: 'Global Prayer Night',
      time: '6PM',
      date: 'Wed 20 Jan',
      sub: 'Global',
    });
  });

  it('shows the start in the viewer zone, with the strip naming Manila', () => {
    const bne = globalViewerTime('2027-01-20', 18 * 60, 'BNE');
    expect(bne.strip).toBe('Times are in BNE time. Starts 6PM MNL.');
    expect(workspaceHeading(NAME, '', schedule, bne)).toMatchObject({ time: '8PM', date: 'Wed 20 Jan', sub: 'Global' });
  });

  it('moves the date when the viewer zone crosses midnight', () => {
    const sel = globalViewerTime('2027-01-20', 23 * 60, 'SEL');
    expect(sel.dayShift).toBe(1);
    expect(workspaceHeading('Global Late Night // January 20, 2027 // 11PM', '', serviceSchedule('Global Late Night // January 20, 2027 // 11PM'), sel)).toMatchObject({
      time: '12AM',
      date: 'Thu 21 Jan',
    });
  });

  it('leaves Manila viewers, and viewers with no campus, without a strip or shift', () => {
    for (const viewer of [globalViewerTime('2027-01-20', 18 * 60, 'MNL'), globalViewerTime('2027-01-20', 18 * 60, null), globalViewerTime('not-a-date', 18 * 60, 'BNE')]) {
      expect(viewer).toMatchObject({ code: 'MNL', shiftMinutes: 0, dayShift: 0 });
      expect(viewer).not.toHaveProperty('strip');
    }
  });

  it('keeps a campus runsheet heading exactly as before', () => {
    const campus = 'BNE Sunday Service // December 13, 2026 // 9:30AM';
    expect(workspaceHeading(campus, 'Main', serviceSchedule(campus))).toEqual({
      title: 'BNE Sunday Service',
      time: '9:30AM',
      date: 'Sun 13 Dec',
      sub: 'Brisbane · Main',
    });
  });
});

describe('template heading', () => {
  const NAME = 'MNL // Runsheet Master Template';

  it("reads the template's own name, as in the Templates list", () => {
    expect(workspaceHeading(NAME, 'Main', serviceSchedule(NAME), undefined, 'Sunday Template')).toEqual({ title: 'Sunday Template', sub: '' });
  });

  it('falls back to the channel name', () => {
    expect(workspaceHeading(NAME, '', serviceSchedule(NAME))).toEqual({ title: NAME, sub: '' });
  });

  it('is not used for a service', () => {
    const service = 'BNE Sunday Service // December 13, 2026 // 9:30AM';
    expect(workspaceHeading(service, '', serviceSchedule(service), undefined, 'Sunday Template').title).toBe('BNE Sunday Service');
  });
});

describe('planLoadState', () => {
  it('shows No access for a hidden, refused or invalid runsheet', () => {
    expect(planLoadState({ error: 'This runsheet no longer exists.', notFound: true })).toBe('no-access');
    expect(planLoadState({ error: 'Unauthorized: Authentication required.' })).toBe('no-access');
    expect(planLoadState({ error: 'You do not have access to runsheets.' })).toBe('no-access');
    expect(planLoadState({ error: 'Invalid channel id.' })).toBe('no-access');
    expect(planLoadState({ error: 'Runsheet not found.' })).toBe('no-access');
  });

  it('shows a retryable error when Rock did not answer', () => {
    expect(planLoadState({ error: 'Could not verify your access to this runsheet right now. Please try again.' })).toBe('error');
    expect(planLoadState({ error: 'Could not load this service plan right now.' })).toBe('error');
  });
});

function box(top: number, height: number): Element {
  return { getBoundingClientRect: () => ({ top, bottom: top + height }) } as unknown as Element;
}

describe('reading position', () => {
  it('anchors on the first activity still showing under the sticky header', () => {
    const rows = [
      { id: 1, el: box(-200, 80) },
      { id: 2, el: box(-120, 100) },
      { id: 3, el: box(-20, 100) },
      { id: 4, el: box(80, 100) },
    ];
    expect(captureReadingAnchor(rows, 68)).toEqual({ id: 3, top: -20 });
    expect(captureReadingAnchor([{ id: 1, el: null }], 0)).toBeNull();
  });

  it('scrolls by however far the anchored activity moved', () => {
    const scrollBy = jest.fn();
    expect(restoreReadingAnchor({ id: 3, top: -20 }, box(-60, 80), scrollBy)).toBe(-40);
    expect(scrollBy).toHaveBeenCalledWith(-40);
    scrollBy.mockClear();
    expect(restoreReadingAnchor({ id: 3, top: -20 }, box(-20, 80), scrollBy)).toBe(0);
    expect(restoreReadingAnchor(null, box(0, 1), scrollBy)).toBe(0);
    expect(scrollBy).not.toHaveBeenCalled();
  });
});
