/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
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
});

describe('Services screen', () => {
  it('lists Today, This week and Later with titles, meta, flags and links to the workspace', () => {
    renderScreen();
    expect(groupHeadings()).toEqual(['Today', 'This week', 'Later', 'Templates']);
    expect(screen.getByRole('heading', { level: 1, name: 'Services' })).toBeInTheDocument();
    const first = screen.getAllByRole('link').find((a) => a.textContent?.includes('Sunday Service · 9:00 AM'))!;
    expect(first).toHaveAttribute('href', '/services/101');
    expect(first).toHaveTextContent('Main Auditorium · 13 activities, ends 10:46 AM');
    expect(first).toHaveTextContent('You serve: Service Producer');
    expect(first).toHaveTextContent('Changed 12 min ago');
    expect(within(first).getByRole('img')).toHaveAccessibleName('Today, Sunday 13 December');
    expect(screen.getByText('2 key roles unfilled')).toBeInTheDocument();
    expect(screen.getByText('Grow team only')).toBeInTheDocument();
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

  it('shows Archived only when a planner asks for it', () => {
    renderScreen();
    expect(screen.queryByRole('heading', { name: 'Archived' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show archived services' }));
    expect(screen.getByRole('heading', { name: 'Archived' })).toBeInTheDocument();
  });

  it('searches and filters by type, with a clear action when nothing matches', () => {
    renderScreen();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search services' }), { target: { value: 'youth' } });
    expect(rowTitles()).toEqual(['Favor Youth Night · 7:00 PM']);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search services' }), { target: { value: '' } });

    const type = screen.getByRole('combobox', { name: 'Type' });
    expect(within(type).getAllByRole('option').map((o) => o.textContent)).toEqual(['All types', 'Sunday', 'Youth', 'Kids', 'Grow', 'Other']);
    fireEvent.change(type, { target: { value: 'grow' } });
    expect(rowTitles()).toEqual(['Grow Class, Session 4 · 2:00 PM']);
    fireEvent.change(type, { target: { value: 'kids' } });
    expect(screen.getByText('No services match.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search and type' }));
    expect(rowTitles()).toHaveLength(8);
  });

  it('offers a campus switcher only to people with several campuses, and filters by it', () => {
    const { unmount } = renderScreen({ groups: BNE_GROUPS });
    const switcher = screen.getByRole('button', { name: 'Campus: Manila' });
    expect(rowTitles()).not.toContain('Brisbane Sunday · 11:00 AM');
    fireEvent.click(switcher);
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Brisbane' }));
    expect(screen.getByRole('button', { name: 'Campus: Brisbane' })).toBeInTheDocument();
    expect(rowTitles()).toEqual(['Brisbane Sunday · 11:00 AM']);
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
    expect(screen.queryByRole('checkbox', { name: 'Show archived services' })).toBeNull();
    expect(screen.queryByText('Manila', { selector: '.v3-campus-label' })).toBeNull();
    expect(screen.getAllByText('Sunday Service · 9:00 AM').length).toBeGreaterThan(0);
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

  it('shows a load error with Try again', () => {
    renderScreen({ error: 'Could not load services from Rock. Try again.', groups: [] });
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load services from Rock. Try again.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refresh).toHaveBeenCalled();
  });

  it('registers a gallery fixture for every render this screen owns', () => {
    expect(Object.keys(servicesFixtures).sort()).toEqual(
      ['D04', 'D18', 'D19', 'cards-event-services', 'M12', 'M13', 'M46', 'M47', 'M48', 'M49', 'M50', 'M51', 'M52', 'M53', 'M54', 'M55'].sort(),
    );
  });
});
