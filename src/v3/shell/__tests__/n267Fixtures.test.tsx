/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { n267Fixtures } from '@/v3/fixtures/gallery/n267';
import { fixtureRegistry } from '@/v3/fixtures/registry';
import {
  N356RosterLive, N356ServicesLive, N267Ended, N267Live, N267LiveCollapsed, N267Services, N267Upcoming, N267UpcomingCollapsed,
} from '@/v3/fixtures/gallery/n267/N267Fixtures';

// The renders import stylesheets, which Jest cannot load. Styles are build-time only.
jest.mock('../shell.css', () => ({}));
let mockPath = '/dev/v3/N267-services';
jest.mock('next/navigation', () => ({ usePathname: () => mockPath }));

const LIVE_NAME = 'Runsheet, service is live';
const navs = () => screen.getAllByRole('navigation', { name: 'Main' });
const names = (nav: HTMLElement) => within(nav).getAllByRole('link').map((link) => link.getAttribute('aria-label') ?? link.textContent?.replace(/\d+$/, ''));

/** Renders a fixture and lets its static read resolve inside act. */
async function show(element: ReactElement) {
  render(element);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
}

afterEach(() => jest.restoreAllMocks());

it('registers the N267 renders once, in the registry, as static fixtures', () => {
  expect(Object.keys(n267Fixtures).sort()).toEqual(
    ['N267-ended', 'N267-live', 'N267-live-collapsed', 'N267-services', 'N267-upcoming', 'N267-upcoming-collapsed', 'N356-roster-live', 'N356-services-live'],
  );
  for (const [id, screenFixture] of Object.entries(n267Fixtures)) expect(fixtureRegistry[id]).toBe(screenFixture);
});

it('renders Services with four tabs (and the rail\'s Runsheet link) and no live cue', async () => {
  mockPath = '/dev/v3/N267-services';
  await show(<N267Services />);
  expect(navs().map(names)).toEqual([['Home', 'Roster', 'Services', 'Songs', 'Runsheet'], ['Home', 'Roster', 'Services', 'Songs']]);
  expect(document.querySelector('.v3-live-dot')).toBeNull();
});

it.each([
  ['upcoming', N267Upcoming],
  ['ended', N267Ended],
  ['upcoming, collapsed', N267UpcomingCollapsed],
])('renders an %s service with an ordinary Runsheet tab, current, and no dot', async (_name, Fixture) => {
  mockPath = '/dev/v3/N267-open';
  await show(<Fixture />);
  for (const nav of navs()) {
    expect(names(nav)).toEqual(['Home', 'Roster', 'Services', 'Songs', 'Runsheet']);
    expect(within(nav).getByRole('link', { name: 'Runsheet' })).toHaveAttribute('aria-current', 'page');
  }
  expect(document.querySelector('.v3-live-dot')).toBeNull();
});

it.each([
  ['live', N267Live],
  ['live, collapsed', N267LiveCollapsed],
])('renders a %s service with the live name and dot on both navs', async (_name, Fixture) => {
  mockPath = '/dev/v3/N267-open';
  await show(<Fixture />);
  for (const nav of navs()) expect(within(nav).getByRole('link', { name: LIVE_NAME })).toHaveAttribute('aria-current', 'page');
  expect(document.querySelectorAll('.v3-live-dot')).toHaveLength(2);
});

it('never calls the network or a server action: the reader is a static answer', async () => {
  const fetchSpy = jest.fn();
  (globalThis as unknown as { fetch: unknown }).fetch = fetchSpy;
  mockPath = '/dev/v3/N267-open';
  await show(<N267Live />);
  expect(screen.getAllByRole('link', { name: LIVE_NAME })).toHaveLength(2);
  expect(fetchSpy).not.toHaveBeenCalled();
});

it.each([
  ['Roster', N356RosterLive],
  ['Services', N356ServicesLive],
])('shows the live Runsheet tab on %s, which selects no service (#356)', async (_name, Fixture) => {
  mockPath = '/dev/v3/N356';
  await show(<Fixture />);
  for (const nav of navs()) expect(within(nav).getByRole('link', { name: LIVE_NAME })).toBeInTheDocument();
});
