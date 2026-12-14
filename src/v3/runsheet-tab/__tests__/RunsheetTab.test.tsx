/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { FIXTURE_SONGS, fixtureChanges, fixturePlan } from '@/v3/workspace/fixtures/data';
import { RunsheetTab, type RunsheetTabProps } from '../RunsheetTab';

afterEach(() => {
  jest.useRealTimers();
});

const SERVICE = { title: 'Sunday Service', time: '9:00 AM', dateKey: '2026-12-13', timeZone: 'Asia/Manila', campusName: 'Manila' };
const CHOICES = [
  { id: 2291, time: '9:00 AM', title: 'Sunday Service' },
  { id: 2292, time: '11:00 AM', title: 'Sunday Service' },
];
const at = (hour: number, minute: number, dateKey = '2026-12-13') => ({ dateKey, minutes: hour * 60 + minute });

function setup(props: Partial<RunsheetTabProps> = {}) {
  const plan = props.plan ?? fixturePlan({ canEdit: false, entitled: false });
  return render(
    <RunsheetTab
      plan={plan}
      service={SERVICE}
      clock={at(9, 47)}
      songs={FIXTURE_SONGS}
      offline={false}
      frozenClock
      {...props}
    />,
  );
}

const flow = () => screen.getByRole('list', { name: 'Service flow' });
const rows = () => Array.from(flow().querySelectorAll(':scope > li.v3-act'));
const titles = () => rows().map((row) => row.querySelector('.v3-act-title')?.textContent);
const rowButton = (title: string) =>
  within(flow()).getByRole('button', { name: new RegExp(`^\\d{1,2}:\\d{2} [AP]M \\d+ min ${title}`) });
const earlierButton = () => within(flow()).getByRole('button', { name: /^Earlier/ });

describe('while a service is in progress (9:47 AM)', () => {
  it('shows the campus time in the header under one Runsheet heading', () => {
    setup();
    expect(screen.getByRole('heading', { level: 1, name: 'Runsheet' })).toBeInTheDocument();
    expect(screen.getByText('Sunday Service · 9:00 AM · Manila time 9:47 AM')).toBeInTheDocument();
  });

  it('puts the activities whose planned end has passed in a muted band under an Earlier header', () => {
    setup();
    expect(earlierButton()).toHaveTextContent('Earlier · 10 activities, 8:00 AM to 9:44 AM');
    expect(earlierButton()).toHaveAttribute('aria-expanded', 'true');
    expect(within(earlierButton()).getByText('Hide')).toBeInTheDocument();
    const pastRows = rows().filter((row) => row.classList.contains('v3-act-past'));
    expect(pastRows.map((row) => row.querySelector('.v3-act-title')?.textContent)).toEqual([
      'Runsheet Huddle',
      'All-In Huddle',
      'All Teams Prep, Doors Open',
      'Doors Open',
      'Pre-roll Starts',
      'Fast Songs',
      'MC1',
      'Slow Songs',
      'MC2',
      'Just A Minute',
    ]);
    // Past rows go quiet; the rest are not tinted.
    expect(pastRows.every((row) => row.classList.contains('v3-act-quiet'))).toBe(true);
    expect(rowButton('Sermon').closest('li')).not.toHaveClass('v3-act-past');
    expect(rowButton('Sermon').closest('li')).not.toHaveClass('v3-act-quiet');
  });

  it('puts one campus-time line between the past band and the rest', () => {
    setup();
    const items = Array.from(flow().children);
    const line = screen.getByText('9:47 AM Manila time. Activities above were planned for earlier.');
    const index = items.indexOf(line.closest('li')!);
    expect(items[index - 1]).toBe(rowButton('Just A Minute').closest('li'));
    expect(items[index + 1]).toBe(rowButton('Sermon').closest('li'));
  });

  it('keeps past activities readable: songs and people stay, the detail preview goes', () => {
    setup();
    expect(rowButton('Fast Songs')).toHaveTextContent('Morning Mercies · Higher Than the Hills · Alive in Us');
    expect(rowButton('Fast Songs')).toHaveTextContent('Ana Lopez, Carlo Mendoza');
    expect(rowButton('Runsheet Huddle')).toHaveTextContent('Mara Santos');
    expect(rowButton('Runsheet Huddle')).not.toHaveTextContent('Service Producer walks the full flow');
    // An upcoming activity keeps its detail preview.
    expect(rowButton('Ministry Time and Salvation Altar Call')).toHaveTextContent("Band returns quietly at the preacher's cue.");
  });

  it('opens a past activity in full on tap', () => {
    setup();
    fireEvent.click(rowButton('Fast Songs'));
    const open = rowButton('Fast Songs').closest('li')!;
    expect(rowButton('Fast Songs')).toHaveAttribute('aria-expanded', 'true');
    expect(within(open).getByText('Key G · 128 BPM')).toBeInTheDocument();
  });

  it('highlights no current activity: the activity in progress renders exactly as it does before it starts', () => {
    // At 9:47 the Sermon (9:44 to 10:29) is in progress. At 9:30 it has not started.
    const inProgress = setup({ clock: at(9, 47) });
    const duringHtml = rowButton('Sermon').closest('li')!.outerHTML;
    const laterHtml = rowButton('Wrap-up and Announcements').closest('li')!.outerHTML;
    inProgress.unmount();
    setup({ clock: at(9, 30) });
    expect(rowButton('Sermon').closest('li')!.outerHTML).toBe(duringHtml);
    expect(rowButton('Wrap-up and Announcements').closest('li')!.outerHTML).toBe(laterHtml);
    expect(duringHtml).not.toMatch(/aria-current|data-current|now|live|done/i);
  });

  it('marks nothing done: no check marks, no done or progress wording, no controls beyond the rows', () => {
    const { container } = setup();
    expect(container.querySelector('[aria-current], [aria-checked], [aria-selected], [aria-busy]')).toBeNull();
    expect(screen.queryByText(/\b(done|completed|in progress|now playing|live)\b/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(container.querySelectorAll('li.v3-act button')).toHaveLength(13);
  });

  it('counts an activity as elapsed only from the minute its planned end arrives', () => {
    // Just A Minute runs 9:43 to 9:44.
    const before = setup({ clock: at(9, 43) });
    expect(earlierButton()).toHaveTextContent('Earlier · 9 activities, 8:00 AM to 9:43 AM');
    expect(rowButton('Just A Minute').closest('li')).not.toHaveClass('v3-act-past');
    expect(rowButton('Just A Minute').closest('li')).not.toHaveClass('v3-act-quiet');
    before.unmount();
    setup({ clock: at(9, 44) });
    expect(earlierButton()).toHaveTextContent('Earlier · 10 activities, 8:00 AM to 9:44 AM');
    expect(rowButton('Just A Minute').closest('li')).toHaveClass('v3-act-past');
    expect(rowButton('Sermon').closest('li')).not.toHaveClass('v3-act-past');
  });

  it('offers no add, reorder, duplicate, delete or edit controls', () => {
    setup();
    fireEvent.click(rowButton('Sermon'));
    for (const name of [/add/i, /move/i, /duplicate/i, /delete/i, /^edit/i, /more actions/i]) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name })).not.toBeInTheDocument();
    }
  });
});

describe('Hide and Show', () => {
  it('hides the past rows into the one header row, and the timeline starts at the time line', () => {
    setup();
    fireEvent.click(earlierButton());
    expect(earlierButton()).toHaveAttribute('aria-expanded', 'false');
    expect(within(earlierButton()).getByText('Show')).toBeInTheDocument();
    expect(titles()).toEqual(['Sermon', 'Ministry Time and Salvation Altar Call', 'Wrap-up and Announcements']);
    const items = Array.from(flow().children);
    expect(items[0]).toBe(earlierButton().closest('li'));
    expect(items[1]).toHaveTextContent('9:47 AM Manila time. Activities above were planned for earlier.');
    fireEvent.click(earlierButton());
    expect(titles()).toHaveLength(13);
    expect(earlierButton()).toHaveAttribute('aria-expanded', 'true');
  });

  it('starts shown by default and can start hidden', () => {
    setup();
    expect(titles()).toHaveLength(13);
    setup({ initial: { hideEarlier: true } });
    expect(screen.getAllByRole('list', { name: 'Service flow' })[1].querySelectorAll(':scope > li.v3-act')).toHaveLength(3);
  });

  it('holds the choice while moving between team views', () => {
    setup();
    fireEvent.click(earlierButton());
    fireEvent.click(screen.getByRole('button', { name: 'View: All' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Audio' }));
    expect(screen.getByRole('button', { name: 'View: Audio' })).toBeInTheDocument();
    expect(earlierButton()).toHaveAttribute('aria-expanded', 'false');
    expect(titles()).toHaveLength(3);
    // Shown again in another view stays shown.
    fireEvent.click(earlierButton());
    fireEvent.click(screen.getByRole('button', { name: 'View: Audio' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Lighting' }));
    expect(titles()).toHaveLength(13);
  });
});

describe('Hide and Show while the clock moves', () => {
  it('keeps the band hidden as more activities elapse, and counts them in the header', () => {
    jest.useFakeTimers({ now: new Date('2026-12-13T01:47:10Z') });
    setup({ frozenClock: false });
    fireEvent.click(earlierButton());
    expect(titles()).toHaveLength(3);
    act(() => {
      jest.setSystemTime(new Date('2026-12-13T02:30:30Z'));
      jest.advanceTimersByTime(20_000);
    });
    expect(earlierButton()).toHaveAttribute('aria-expanded', 'false');
    expect(earlierButton()).toHaveTextContent('Earlier · 11 activities, 8:00 AM to 10:29 AM');
    expect(titles()).toEqual(['Ministry Time and Salvation Altar Call', 'Wrap-up and Announcements']);
  });
});

describe('team views', () => {
  it("shows the team's note on past rows and keeps expanded activities across a view change", () => {
    setup();
    fireEvent.click(rowButton('Sermon'));
    fireEvent.click(screen.getByRole('button', { name: 'View: All' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Audio' }));
    expect(rowButton('Fast Songs')).toHaveTextContent('Audio: Full band mix');
    expect(rowButton('Fast Songs').closest('li')).toHaveClass('v3-act-past');
    expect(rowButton('Sermon')).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('before the service (7:15 AM)', () => {
  it('has no Earlier band and no time line, and every activity reads as upcoming', () => {
    setup({ clock: at(7, 15) });
    expect(screen.queryByRole('button', { name: /^Earlier/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Activities above were planned for earlier/)).not.toBeInTheDocument();
    expect(rows().some((row) => row.classList.contains('v3-act-past'))).toBe(false);
    expect(screen.getByText('Sunday Service · 9:00 AM · Manila time 7:15 AM')).toBeInTheDocument();
    expect(screen.getByText('Planned end 10:46 AM')).toBeInTheDocument();
  });
});

describe('after the planned end (11:20 AM)', () => {
  it('folds everything into Earlier and says so at the end', () => {
    setup({ clock: at(11, 20) });
    expect(earlierButton()).toHaveTextContent('Earlier · 13 activities, 8:00 AM to 10:46 AM');
    expect(screen.getByText('Planned end 10:46 AM. All activities were planned for earlier than now.')).toBeInTheDocument();
    expect(screen.queryByText(/Activities above were planned for earlier/)).not.toBeInTheDocument();
  });
});

describe('on another day', () => {
  it('marks nothing as elapsed when the campus date is not the service date', () => {
    setup({ clock: at(9, 47, '2026-12-14') });
    expect(screen.queryByRole('button', { name: /^Earlier/ })).not.toBeInTheDocument();
    expect(rows().some((row) => row.classList.contains('v3-act-past'))).toBe(false);
  });
});

describe('the clock', () => {
  it('moves the band forward as the campus minute advances, and stops at the service date', () => {
    jest.useFakeTimers({ now: new Date('2026-12-13T01:47:10Z') });
    const onNewDay = jest.fn();
    setup({ frozenClock: false, onNewDay });
    expect(screen.getByText('Sunday Service · 9:00 AM · Manila time 9:47 AM')).toBeInTheDocument();
    expect(earlierButton()).toHaveTextContent('10 activities');

    // 10:30 AM: Sermon (9:44 to 10:29) has now ended.
    act(() => {
      jest.setSystemTime(new Date('2026-12-13T02:30:30Z'));
      jest.advanceTimersByTime(20_000);
    });
    expect(screen.getByText('Sunday Service · 9:00 AM · Manila time 10:30 AM')).toBeInTheDocument();
    expect(earlierButton()).toHaveTextContent('11 activities, 8:00 AM to 10:29 AM');
    expect(onNewDay).not.toHaveBeenCalled();

    // Past midnight in Manila the service is no longer today.
    act(() => {
      jest.setSystemTime(new Date('2026-12-13T16:05:00Z'));
      jest.advanceTimersByTime(20_000);
    });
    expect(onNewDay).toHaveBeenCalledWith('2026-12-14');
    expect(screen.queryByRole('button', { name: /^Earlier/ })).not.toBeInTheDocument();
  });
});

describe('the service picker', () => {
  it('appears when several services run today and picks by id', () => {
    const onPickService = jest.fn();
    setup({ choices: CHOICES, onPickService });
    const trigger = screen.getByRole('button', { name: 'Service: 9:00 AM' });
    fireEvent.click(trigger);
    expect(screen.getByRole('menuitemradio', { name: '9:00 AM · Sunday Service' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('menuitemradio', { name: '11:00 AM · Sunday Service' }));
    expect(onPickService).toHaveBeenCalledWith(2292);
  });

  it('is absent for a single service', () => {
    setup({ choices: [CHOICES[0]], onPickService: jest.fn() });
    expect(screen.queryByRole('button', { name: /^Service:/ })).not.toBeInTheDocument();
  });
});

describe('context', () => {
  it('shows key roles read-only, changes, and preacher notes only when the server sent them', () => {
    const onMarkSeen = jest.fn();
    setup({ changes: fixtureChanges(onMarkSeen) });
    expect(screen.getByText('4 changes since you last opened. Latest 12 min ago.')).toBeInTheDocument();
    expect(rowButton('Sermon')).toHaveTextContent('Changed 12 min ago: Duration 42 min to 45 min');
    fireEvent.click(screen.getByRole('button', { name: 'Mark as seen' }));
    expect(onMarkSeen).toHaveBeenCalled();
    expect(screen.queryByText('Preacher notes')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Service Director/ })).not.toBeInTheDocument();
  });

  it('shows restricted preacher notes to an entitled person', () => {
    setup({ plan: fixturePlan({ canEdit: false, entitled: true }) });
    expect(screen.getAllByText('Preacher notes').length).toBeGreaterThan(0);
  });

  it('says so when the runsheet has no activities', () => {
    setup({ plan: fixturePlan({ canEdit: false, empty: true }) });
    expect(screen.getByText('This runsheet has no activities yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Earlier/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add/i })).not.toBeInTheDocument();
  });

  it('tells readers they are offline and that team views still work', () => {
    setup({ offline: true });
    expect(screen.getByRole('status')).toHaveTextContent('Offline. Showing the last confirmed runsheet. Team views still work.');
  });
});
