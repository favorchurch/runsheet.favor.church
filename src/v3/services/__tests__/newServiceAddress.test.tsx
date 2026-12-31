/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fixtureData, fixtureServiceActions, fixtureTemplateActions } from '../fixtures/data';
import { useFilterAddressSync } from '../filter/FilterLine';
import { ServicesScreen } from '../ServicesScreen';
import type { ServicesPageData, ServicesTemplates } from '../types';

/* /services?new=1, where old links and the old /create lead, opens the New service sheet (issue 660). */
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
  usePathname: () => '/services',
  useSearchParams: () => query,
}));
let query = new URLSearchParams();

const screenOf = (data: Partial<ServicesPageData> = {}, templates?: Promise<ServicesTemplates>) => (
  <ServicesScreen
    data={{ ...fixtureData(), ...data }}
    templates={templates}
    serviceActions={fixtureServiceActions()}
    templateActions={fixtureTemplateActions}
    now={new Date('2026-12-13T09:47:00+08:00')}
  />
);
const sheet = () => screen.queryByRole('dialog', { name: 'New service' });
const address = () => window.location.pathname + window.location.search;

beforeEach(() => window.history.replaceState({}, '', '/services?new=1&show=kids'));

it('opens the sheet once, and keeps the rest of the address', async () => {
  const { unmount } = render(screenOf());
  expect(sheet()).toBeInTheDocument();
  expect(address()).toBe('/services?show=kids');
  fireEvent.keyDown(sheet()!, { key: 'Escape' });
  await waitFor(() => expect(sheet()).toBeNull());
  // The sheet's own history step is taken back.
  await waitFor(() => expect(window.history.state).not.toHaveProperty('__runsheetOverlay'));
  expect(address()).toBe('/services?show=kids');
  // Drawn again, as by a reload or Back.
  unmount();
  render(screenOf());
  expect(sheet()).toBeNull();
});

it('waits for the templates, as the button does', async () => {
  let done: (value: ServicesTemplates) => void = () => undefined;
  const templates = new Promise<ServicesTemplates>((resolve) => (done = resolve));
  await act(async () => void render(screenOf({}, templates)));
  expect(sheet()).toBeNull();
  expect(address()).toContain('new=1');
  await act(async () => done({ templates: fixtureData().templates ?? [] }));
  expect(sheet()).toBeInTheDocument();
});

it('shows the list to someone who may not plan', () => {
  render(screenOf({ canPlan: false, planning: [] }));
  expect(sheet()).toBeNull();
  expect(screen.getByRole('heading', { level: 1, name: 'Services' })).toBeInTheDocument();
  expect(address()).toBe('/services?show=kids');
});

it('opens over a list that is already open, when the router brings the question', async () => {
  // As ServicesPageClient does.
  const Page = () => {
    useFilterAddressSync();
    return screenOf();
  };
  window.history.replaceState({}, '', '/services');
  query = new URLSearchParams();
  const { rerender } = render(<Page />);
  expect(sheet()).toBeNull();
  window.history.pushState({}, '', '/services?new=1');
  query = new URLSearchParams('new=1');
  rerender(<Page />);
  expect(sheet()).toBeInTheDocument();
  expect(address()).toBe('/services');
  // The router follows the cleaned address, and nothing is asked twice.
  fireEvent.keyDown(sheet()!, { key: 'Escape' });
  await waitFor(() => expect(sheet()).toBeNull());
  await waitFor(() => expect(window.history.state).not.toHaveProperty('__runsheetOverlay'));
  query = new URLSearchParams();
  rerender(<Page />);
  expect(sheet()).toBeNull();
});

it('opens nothing without being asked', () => {
  window.history.replaceState({}, '', '/services');
  render(screenOf());
  expect(sheet()).toBeNull();
});
