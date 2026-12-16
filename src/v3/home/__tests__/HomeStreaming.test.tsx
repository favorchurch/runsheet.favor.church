/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import { FIXTURE_TODAY, fixtureRespond, plannerAssignments, volunteerAssignments } from '@/v3/roster/fixtureData';
import type { RosterData } from '@/v3/roster/RosterScreen';
import { HomeScreen, type HomeScreenProps } from '../HomeScreen';
import type { HomeChange, HomeService, SectionData } from '../types';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const SERVICES: HomeService[] = [
  {
    id: 1,
    date: FIXTURE_TODAY,
    title: 'Sunday Service · 9:00 AM',
    href: '/services/1',
  },
];
const CHANGES: HomeChange[] = [
  {
    id: 1,
    title: 'Sunday Service · 9:00 AM',
    summary: 'Sermon is now 45 min.',
    href: '/services/1',
  },
];

/** A suspending tree must mount inside an awaited act, or React warns and never retries it. */
async function setup(props: Partial<HomeScreenProps> = {}) {
  const roster = deferred<RosterData>();
  const services = deferred<SectionData<HomeService>>();
  const changes = deferred<SectionData<HomeChange>>();
  await act(async () => {
    render(
      <HomeScreen
        today={FIXTURE_TODAY}
        campusName="Manila"
        canPlan={false}
        roster={roster.promise}
        respond={fixtureRespond}
        services={services.promise}
        changes={changes.promise}
        online
        {...props}
      />,
    );
  });
  return { roster, services, changes };
}
const loading = (name: string) => screen.queryByRole('status', { name });

describe('Home while its reads are in flight', () => {
  it('shows the page bar, the section headings and one loading line per section before any data arrives', async () => {
    await setup();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Home');
    expect(screen.getByText('Sunday 13 December · Manila')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Your serving', 'Services you can view']);
    expect(loading('Loading your serving')).toBeInTheDocument();
    expect(loading('Loading services')).toBeInTheDocument();
    expect(loading('Checking for changes')).toBeInTheDocument();
  });

  it('keeps the planner layout and its New service link while the services are read', async () => {
    await setup({ canPlan: true });
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Services you plan', 'Your serving']);
    expect(screen.getByRole('link', { name: 'New service' })).toHaveAttribute('href', '/services?new=1');
  });

  it('does not make a section wait for another: the roster alone fills Your serving', async () => {
    const { roster } = await setup();
    await act(async () => roster.resolve({ state: 'ready', assignments: volunteerAssignments() }));
    expect(loading('Loading your serving')).not.toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Your next assignment' })).toBeInTheDocument();
    expect(loading('Loading services')).toBeInTheDocument();
    expect(loading('Checking for changes')).toBeInTheDocument();
  });

  it('fills the services and the changes as their own reads settle, leaving Your serving loading', async () => {
    const { services, changes } = await setup();
    await act(async () => services.resolve({ state: 'ready', items: SERVICES }));
    expect(loading('Loading services')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Sunday Service · 9:00 AM/ })).toBeInTheDocument();
    expect(loading('Checking for changes')).toBeInTheDocument();
    await act(async () => changes.resolve({ state: 'ready', items: CHANGES }));
    expect(loading('Checking for changes')).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: 'Changed since you last looked',
      }),
    ).toBeInTheDocument();
    expect(loading('Loading your serving')).toBeInTheDocument();
  });

  it('leaves no changes section behind when there are none', async () => {
    const { changes } = await setup();
    await act(async () => changes.resolve({ state: 'ready', items: [] }));
    expect(loading('Checking for changes')).not.toBeInTheDocument();
    expect(screen.queryByText('Changed since you last looked')).not.toBeInTheDocument();
  });

  it('puts a planner who serves their strip inside the layout once the roster is read, and keeps Your serving beside it', async () => {
    const { roster } = await setup({ canPlan: true });
    expect(document.querySelector('.v3-serve-strip')).not.toBeInTheDocument();
    await act(async () => roster.resolve({ state: 'ready', assignments: plannerAssignments() }));
    const strip = document.querySelector('.v3-serve-strip');
    expect(strip).toHaveAttribute('href', '/roster');
    expect(document.querySelector('.v3-cols-plan > .v3-side')).toContainElement(strip as HTMLElement);
    // Under 900 the strip stands in for the section, so the section is desktop-only.
    expect(screen.getByRole('heading', { level: 2, name: 'Your serving' }).closest('section')).toHaveClass('v3-only-desk');
  });
});
