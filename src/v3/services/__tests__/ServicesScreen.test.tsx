/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { FIXTURE_GROUPS, fixtureData, fixtureServiceActions, fixtureTemplateActions } from '../fixtures/data';
import { servicesFixtures } from '../fixtures';
import type { ServiceGroupView } from '../model';
import { ServicesScreen } from '../ServicesScreen';
import type { ServicesPageData } from '../types';

const push = jest.fn();
const refresh = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh }),
  usePathname: () => '/services',
}));

function renderScreen(data: Partial<ServicesPageData> = {}) {
  return render(
    <ServicesScreen
      data={{ ...fixtureData(), ...data }}
      serviceActions={fixtureServiceActions()}
      templateActions={fixtureTemplateActions}
      now={new Date('2026-12-13T09:47:00+08:00')}
    />,
  );
}

const rowTitles = () => Array.from(document.querySelectorAll('.v3-svcs-grp .v3-row-t'), (el) => el.textContent);
const groupHeadings = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);

const BNE_GROUPS: ServiceGroupView[] = [
  ...FIXTURE_GROUPS.slice(0, 1),
  {
    key: 'week',
    label: 'This week',
    services: [
      { ...FIXTURE_GROUPS[0].services[1], id: 201, campus: 'BNE', name: 'Brisbane Sunday', meta: 'Hall' },
    ],
  },
];

beforeEach(() => {
  push.mockReset();
  refresh.mockReset();
  window.history.replaceState({}, '', '/services');
});

describe('Services screen', () => {
  it('lists Today, This week and Later with titles, meta, flags and links to the workspace', () => {
    renderScreen();
    expect(groupHeadings()).toEqual(['Today', 'This week', 'Later', 'Templates']);
    expect(screen.getByRole('heading', { level: 1, name: 'Services' })).toBeInTheDocument();
    const first = screen.getAllByRole('link').find((a) => a.textContent?.includes('Sunday Service · 9AM'))!;
    expect(first).toHaveAttribute('href', '/services/101');
    expect(first).toHaveTextContent('Main Auditorium · 13 activities, ends 10:46AM');
    expect(first).toHaveTextContent('You serve: Service Producer');
    expect(first).toHaveTextContent('Changed 12 min ago');
    expect(within(first).getByRole('img')).toHaveAccessibleName('Today, Sunday 13 December');
    expect(screen.getByText('2 key roles unfilled')).toBeInTheDocument();
    expect(screen.getByText('Grow team only')).toBeInTheDocument();
  });

  it('names the own day of a service that runs past midnight, under Today', () => {
    const [group] = FIXTURE_GROUPS;
    renderScreen({ groups: [{ ...group, services: [{ ...group.services[0], date: '2026-12-12', runsPastMidnight: true, fromYesterday: true }, group.services[1]] }] });
    const names = screen.getAllByRole('img').map((tile) => tile.getAttribute('aria-label')).filter(Boolean);
    expect(names).toEqual(expect.arrayContaining(['Saturday 12 December', 'Today, Sunday 13 December']));
    expect(names).not.toContain('Today, Saturday 12 December');
  });

  it('uses the default flag words when no detail is known', () => {
    const base = FIXTURE_GROUPS[0].services[0];
    renderScreen({
      groups: [{ ...FIXTURE_GROUPS[0], services: [{ ...base, youServeRole: undefined, changedLabel: undefined, flags: { ...base.flags, keyRolesUnfilled: true } }] }],
    });
    expect(screen.getByText('You serve')).toBeInTheDocument();
    expect(screen.getByText('Changed')).toBeInTheDocument();
    expect(screen.getByText('Key roles unfilled')).toBeInTheDocument();
  });

  it('shows Archived only when a planner presses the Archived chip', () => {
    renderScreen();
    expect(screen.queryByRole('heading', { name: 'Archived' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Archived' }));
    expect(screen.getByRole('heading', { name: 'Archived' })).toBeInTheDocument();
  });

  it('filters by typed text and chips with a clear action when nothing matches', () => {
    renderScreen();
    const box = screen.getByRole('searchbox', { name: 'Filter services' });
    fireEvent.change(box, { target: { value: 'youth' } });
    expect(rowTitles()).toEqual(['Favor Youth Night · 7PM']);
    expect(screen.getByRole('button', { name: 'Clear filter text' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter text' }));
    expect(box).toHaveValue('');
    expect(box).toHaveFocus();

    fireEvent.change(box, { target: { value: 'grow' } });
    expect(rowTitles()).toEqual(['Grow Class, Session 4 · 2PM']);
    fireEvent.change(box, { target: { value: 'retreat' } });
    expect(screen.getByText('No services match “retreat”.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    expect(rowTitles()).toHaveLength(8);
  });

  it('keeps the selected chip when clearing typed text with x or Escape, and pushes history only for chips', () => {
    renderScreen();
    const startLength = window.history.length;
    fireEvent.click(screen.getByRole('button', { name: 'Sunday' }));
    expect(window.history.length).toBe(startLength + 1);
    expect(window.location.search).toBe('?show=sunday');

    const box = screen.getByRole('searchbox', { name: 'Filter services' });
    fireEvent.change(box, { target: { value: '11AM' } });
    expect(window.history.length).toBe(startLength + 1);
    expect(window.location.search).toBe('?show=sunday&q=11AM');
    expect(rowTitles()).toEqual(['Sunday Service · 11AM', 'Sunday Service · 11AM']);

    fireEvent.keyDown(box, { key: 'Escape' });
    expect(box).toHaveValue('');
    expect(window.location.search).toBe('?show=sunday');
    expect(rowTitles()).toHaveLength(5);

    fireEvent.change(box, { target: { value: '4PM' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter text' }));
    expect(box).toHaveValue('');
    expect(box).toHaveFocus();
    expect(window.location.search).toBe('?show=sunday');
  });

  it('writes the address without the router history keys, so Next learns the new address', () => {
    window.history.replaceState({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: ['tree'], kept: 1 }, '');
    const push = jest.spyOn(window.history, 'pushState');
    const replace = jest.spyOn(window.history, 'replaceState');
    try {
      renderScreen();
      fireEvent.click(screen.getByRole('button', { name: 'Sunday' }));
      expect(push).toHaveBeenLastCalledWith({ kept: 1 }, '', '/services?show=sunday');
      window.history.replaceState({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: ['tree'], kept: 2 }, '');
      fireEvent.change(screen.getByRole('searchbox', { name: 'Filter services' }), { target: { value: '11AM' } });
      expect(replace).toHaveBeenLastCalledWith({ kept: 2 }, '', '/services?show=sunday&q=11AM');
    } finally {
      push.mockRestore();
      replace.mockRestore();
    }
  });

  it('keeps the focus in the box when a word is pressed with the mouse, so the words stay put', () => {
    renderScreen();
    expect(fireEvent.mouseDown(screen.getByRole('button', { name: 'Sunday' }))).toBe(false);
  });

  it('still narrows the list when the browser refuses a history write', () => {
    renderScreen();
    const replace = jest.spyOn(window.history, 'replaceState').mockImplementation(() => {
      throw new DOMException('too many calls', 'SecurityError');
    });
    try {
      const box = screen.getByRole('searchbox', { name: 'Filter services' });
      fireEvent.change(box, { target: { value: 'youth' } });
      expect(box).toHaveValue('youth');
      expect(rowTitles()).toEqual(['Favor Youth Night · 7PM']);
    } finally {
      replace.mockRestore();
    }
  });

  describe('typing fast', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const box = () => screen.getByRole('searchbox', { name: 'Filter services' });
    const type = (value: string) => fireEvent.change(box(), { target: { value } });

    it('writes the address in steps, far below the Safari limit, and ends on the last text', () => {
      renderScreen();
      const replace = jest.spyOn(window.history, 'replaceState');
      try {
        for (let i = 1; i <= 300; i += 1) {
          type('y'.repeat(i));
          expect(box()).toHaveValue('y'.repeat(i));
          act(() => jest.advanceTimersByTime(33));
        }
        act(() => jest.advanceTimersByTime(400));
        // Next writes each of these once more: 300 changes in 10 seconds stay under 100 writes.
        expect(replace.mock.calls.length).toBeLessThan(40);
        expect(window.location.search).toBe(`?q=${'y'.repeat(300)}`);
      } finally {
        replace.mockRestore();
      }
    });

    it('completes the address before a press is handled, so Back returns to the whole text', () => {
      renderScreen();
      type('1');
      type('11AM');
      expect(window.location.search).toBe('?q=1');
      const row = screen.getAllByRole('link', { name: /11AM/ })[0];
      let seen = '';
      row.addEventListener('click', (event) => {
        seen = window.location.search;
        event.preventDefault();
      });
      fireEvent.click(row);
      expect(seen).toBe('?q=11AM');
    });

    it('never writes waiting text onto another address', () => {
      renderScreen();
      type('1');
      type('11AM');
      window.history.pushState({}, '', '/services/611');
      act(() => jest.advanceTimersByTime(1000));
      expect(window.location.pathname + window.location.search).toBe('/services/611');
    });

    it('empties the address at once', () => {
      renderScreen();
      type('1');
      type('');
      expect(window.location.search).toBe('');
      act(() => jest.advanceTimersByTime(1000));
      expect(window.location.search).toBe('');
    });
  });

  it('ignores an address it cannot honour: Archived for a viewer, or an unknown word', () => {
    window.history.replaceState({}, '', '/services?show=archived');
    const { unmount } = renderScreen({ canPlan: false, planning: [] });
    expect(screen.queryByRole('heading', { name: 'Archived' })).toBeNull();
    expect(rowTitles()).toHaveLength(8);
    unmount();

    window.history.replaceState({}, '', '/services?show=nothing-like-this');
    renderScreen();
    expect(rowTitles()).toHaveLength(8);
  });

  it('builds chips from the chosen campus only and ignores a missing chip after switching campus while keeping typed text', () => {
    const groups: ServiceGroupView[] = [
      ...FIXTURE_GROUPS,
      {
        key: 'week',
        label: 'This week',
        services: [
          { ...FIXTURE_GROUPS[0].services[1], id: 201, campus: 'BNE', name: 'Brisbane Sunday', time: '11AM', meta: 'Hall' },
          { ...FIXTURE_GROUPS[0].services[1], id: 202, campus: 'BNE', name: 'Brisbane Prayer', time: '7PM', meta: 'Hall' },
        ],
      },
    ];
    renderScreen({ groups });
    expect(screen.queryByRole('button', { name: 'Prayer' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Youth' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter services' }), { target: { value: 'prayer' } });
    expect(screen.getByText('No Youth services match “prayer”.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Campus: Manila' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Brisbane' }));
    expect(screen.getByRole('button', { name: 'Prayer' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Youth' })).toBeNull();
    expect(rowTitles()).toEqual(['Brisbane Prayer · 7PM']);
    expect(screen.getByRole('searchbox', { name: 'Filter services' })).toHaveValue('prayer');
  });

  it('sends no network request when filtering and works offline on the loaded list', () => {
    const fetchSpy = jest.fn();
    const originalFetch = global.fetch;
    global.fetch = fetchSpy as unknown as typeof fetch;
    try {
      render(
        <ServicesScreen
          data={fixtureData()}
          serviceActions={fixtureServiceActions()}
          templateActions={fixtureTemplateActions}
          now={new Date('2026-12-13T09:47:00+08:00')}
          online={false}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Youth' }));
      fireEvent.change(screen.getByRole('searchbox', { name: 'Filter services' }), { target: { value: '7PM' } });
      expect(rowTitles()).toEqual(['Favor Youth Night · 7PM']);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('offers a campus switcher only to people with several campuses, and filters by it', () => {
    const { unmount } = renderScreen({ groups: BNE_GROUPS });
    const switcher = screen.getByRole('button', { name: 'Campus: Manila' });
    expect(rowTitles()).not.toContain('Brisbane Sunday · 11AM');
    fireEvent.click(switcher);
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Brisbane' }));
    expect(screen.getByRole('button', { name: 'Campus: Brisbane' })).toBeInTheDocument();
    expect(rowTitles()).toEqual(['Brisbane Sunday · 11AM']);
    // Templates follow the campus too.
    expect(screen.getByRole('link', { name: /Sunday Service.*16 activities/ })).toHaveAttribute('href', '/services/903');
    unmount();

    renderScreen({ campuses: ['MNL'] });
    expect(screen.queryByRole('button', { name: /^Campus:/ })).toBeNull();
    expect(screen.getByText('Manila', { selector: '.v3-campus-label' })).toBeInTheDocument();
  });

  it('shows New service, the archived toggle and Templates to planners only', () => {
    const { unmount } = renderScreen();
    expect(screen.getByRole('button', { name: 'New service' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Templates' })).toBeInTheDocument();
    unmount();

    renderScreen({ canPlan: false, planning: [], campuses: ['MNL'] });
    expect(screen.queryByRole('button', { name: 'New service' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New template' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Templates' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Archived' })).toBeNull();
    expect(screen.queryByText('Manila', { selector: '.v3-campus-label' })).toBeNull();
    expect(screen.getAllByText('Sunday Service · 9AM').length).toBeGreaterThan(0);
  });

  it('offers no New service or New template when Rock planning options could not be read', () => {
    renderScreen({ planning: [], planningError: 'Planning options could not be loaded from Rock. Reload to try again.' });
    expect(screen.getByRole('alert')).toHaveTextContent('Planning options could not be loaded from Rock.');
    expect(screen.queryByRole('button', { name: 'New service' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New template' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Templates' })).toBeInTheDocument();
  });

  it('opens New service and New template', () => {
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: 'New service' }));
    expect(screen.getByRole('dialog', { name: 'New service' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'New template' }));
    expect(screen.getByRole('dialog', { name: 'New template' })).toBeInTheDocument();
  });

  it('shows an empty state with the next step', () => {
    renderScreen({ groups: [] });
    expect(screen.getByText('No upcoming services for Manila.')).toBeInTheDocument();
    expect(screen.getByText('New service plans one from a Rock schedule.')).toBeInTheDocument();
  });

  it('shows a load error with Try again and no filter line', () => {
    renderScreen({ error: 'Could not load services from Rock. Try again.', groups: [] });
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load services from Rock. Try again.');
    expect(screen.queryByRole('search')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refresh).toHaveBeenCalled();
  });

  it('registers a gallery fixture for every render this screen owns', () => {
    expect(Object.keys(servicesFixtures).sort()).toEqual(
      ['D04', 'D18', 'D19', 'cards-event-services', 'M12', 'M13', 'M46', 'M47', 'M48', 'M49', 'M50', 'M51', 'M52', 'M53', 'M54', 'M55'].sort(),
    );
  });
});
