import { planLoadState, serviceHeading } from '../heading';
import { captureReadingAnchor, restoreReadingAnchor } from '../readingPosition';

describe('serviceHeading', () => {
  it('splits "{prefix} // {date} // {time}" names into title, time and sub line', () => {
    expect(serviceHeading('Sunday Service // Sun 13 Dec // 9AM', 'Main Auditorium')).toEqual({
      title: 'Sunday Service',
      time: '9:00 AM',
      sub: 'Sun 13 Dec · Main Auditorium',
    });
    expect(serviceHeading('Youth Night // 11:30PM')).toEqual({ title: 'Youth Night', time: '11:30 PM', sub: '' });
  });

  it('shows other names as they are', () => {
    expect(serviceHeading('Christmas Eve Candlelight', 'Main Auditorium')).toEqual({
      title: 'Christmas Eve Candlelight',
      sub: 'Main Auditorium',
    });
    expect(serviceHeading('Grow // Session 4')).toEqual({ title: 'Grow // Session 4', sub: '' });
    expect(serviceHeading('Session // 13:99 PM')).toEqual({ title: 'Session // 13:99 PM', sub: '' });
    expect(serviceHeading('Session // 0AM')).toEqual({ title: 'Session // 0AM', sub: '' });
    expect(serviceHeading('  ')).toEqual({ title: 'Runsheet', sub: '' });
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
