/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { fixtureRegistry } from '@/v3/fixtures/registry';
import { servicesFixtures } from '../fixtures';
import { ServicesEventCard } from '../fixtures/ServicesFixtures';
import { FIXTURE_EVENT_GROUPS, fixtureData, fixtureServiceActions, fixtureTemplateActions } from '../fixtures/data';
import type { ServiceGroupView } from '../model';
import { ServicesScreen } from '../ServicesScreen';
import type { ServicesPageData } from '../types';

jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('../services.css', () => ({}));
jest.mock('@/v3/templates/templates.css', () => ({}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
  usePathname: () => '/services',
}));

beforeEach(() => {
  window.history.replaceState({}, '', '/services');
});

function renderScreen(groups: ServiceGroupView[] = FIXTURE_EVENT_GROUPS, data: Partial<ServicesPageData> = {}) {
  return render(
    <ServicesScreen
      data={{ ...fixtureData(), campuses: ['MNL'], groups, ...data }}
      serviceActions={fixtureServiceActions()}
      templateActions={fixtureTemplateActions}
      now={new Date('2026-12-13T09:47:00+08:00')}
    />,
  );
}

const cards = () => document.querySelectorAll('.v3-evt');
const sessionLink = (name: RegExp) => screen.getByRole('link', { name });
const [today, week] = FIXTURE_EVENT_GROUPS;
const [first, second] = week.services;

describe('Services: one card for a special event', () => {
  it('shows a two-session event as one card beside two separate Sunday services', () => {
    renderScreen();
    expect(cards()).toHaveLength(1);
    expect(within(cards()[0] as HTMLElement).getAllByRole('link')).toHaveLength(2);
    expect(screen.getAllByText('Harvest Prayer Night')).toHaveLength(1);
    // Two regular services without an event id are two rows, each its own link.
    expect(screen.getByRole('link', { name: /Sunday Service · 9AM/ })).toHaveAttribute('href', '/services/301');
    expect(screen.getByRole('link', { name: /Sunday Service · 11AM/ })).toHaveAttribute('href', '/services/302');
  });

  it('makes each session time its own link to that session, with a name that says which event', () => {
    renderScreen();
    expect(sessionLink(/Harvest Prayer Night, 9AM/)).toHaveAttribute('href', '/services/311');
    expect(sessionLink(/Harvest Prayer Night, 7PM/)).toHaveAttribute('href', '/services/312');
    for (const link of within(cards()[0] as HTMLElement).getAllByRole('link')) expect(link).not.toHaveAttribute('tabindex', '-1');
  });

  it('names the own day of an event that runs past midnight, under Today', () => {
    const late = { group: 'today', date: '2026-12-12', runsPastMidnight: true, fromYesterday: true } as const;
    renderScreen([{ ...today, services: [{ ...first, ...late }, { ...second, ...late }] }]);
    expect(cards()).toHaveLength(1);
    expect(within(cards()[0] as HTMLElement).getByRole('img', { name: 'Saturday 12 December' })).toBeInTheDocument();
  });

  it('keeps each flag on the session it belongs to', () => {
    renderScreen();
    const morning = sessionLink(/Harvest Prayer Night, 9AM/);
    const evening = sessionLink(/Harvest Prayer Night, 7PM/);
    expect(morning).toHaveTextContent('You serve: Prayer Lead');
    expect(morning).not.toHaveTextContent('Changed');
    expect(morning).not.toHaveTextContent('key roles unfilled');
    expect(evening).toHaveTextContent('Changed 12 min ago');
    expect(evening).toHaveTextContent('2 key roles unfilled');
    expect(evening).not.toHaveTextContent('You serve');
  });

  it('applies search per session: a card left with one session is a normal row', () => {
    renderScreen();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter services' }), { target: { value: '7PM' } });
    expect(cards()).toHaveLength(0);
    expect(screen.getByRole('link', { name: /Harvest Prayer Night · 7PM/ })).toHaveAttribute('href', '/services/312');
    expect(screen.queryByRole('link', { name: /Harvest Prayer Night · 9AM/ })).toBeNull();
  });

  it('applies the type keyword filter per session', () => {
    const mixed: ServiceGroupView[] = [{ ...week, services: [first, { ...second, kind: 'youth' }] }];
    renderScreen(mixed);
    expect(cards()).toHaveLength(1);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter services' }), { target: { value: 'youth' } });
    expect(cards()).toHaveLength(0);
    expect(screen.getByRole('link', { name: /Harvest Prayer Night · 7PM/ })).toHaveAttribute('href', '/services/312');
  });

  it('applies the campus filter per session', () => {
    const split: ServiceGroupView[] = [{ ...week, services: [first, { ...second, campus: 'BNE' }] }];
    renderScreen(split, { campuses: ['MNL', 'BNE'] });
    // Same event id but another campus: never one card, and the Manila list holds one session.
    expect(cards()).toHaveLength(0);
    expect(screen.getAllByRole('link', { name: /Harvest Prayer Night/ })).toHaveLength(1);
  });

  it('applies the archived filter per session', () => {
    const archived: ServiceGroupView[] = [
      { key: 'archived', label: 'Archived', services: week.services.map((s) => ({ ...s, group: 'archived' as const, date: '2026-12-06' })) },
    ];
    renderScreen(archived);
    expect(cards()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Archived' }));
    expect(cards()).toHaveLength(1);
  });

  it('renders a lone session of an event as a normal row', () => {
    renderScreen([{ ...week, services: [first] }]);
    expect(cards()).toHaveLength(0);
    expect(screen.getByRole('link', { name: /Harvest Prayer Night · 9AM/ })).toHaveAttribute('href', '/services/311');
  });

  it('groups an explicit event on a Sunday and one named Youth, with the Youth kind', () => {
    const sunday = week.services.map((s) => ({ ...s, date: '2026-12-20', group: 'later' as const, kind: 'sunday' as const, name: 'Youth Camp Sunday' }));
    renderScreen([{ key: 'later', label: 'Later', services: sunday }]);
    expect(cards()).toHaveLength(1);
  });

  it('never groups same-title same-date services that have no id or different ids', () => {
    const base = today.services[0];
    const services = [
      { ...base, id: 1, eventId: null },
      { ...base, id: 2, eventId: null, time: '11AM' },
      { ...base, id: 3, eventId: 'aaaa', time: '2PM' },
      { ...base, id: 4, eventId: 'bbbb', time: '4PM' },
    ];
    renderScreen([{ ...today, services }]);
    expect(cards()).toHaveLength(0);
    expect(document.querySelectorAll('.v3-svcs-grp .v3-lrow')).toHaveLength(4);
  });

  it('serves the cards-event-services fixture: one card beside two separate Sunday services', () => {
    expect(fixtureRegistry['cards-event-services']).toBe(servicesFixtures['cards-event-services']);
    window.scrollTo = jest.fn();
    render(<ServicesEventCard />);
    expect(cards()).toHaveLength(1);
    expect(document.querySelectorAll('.v3-svcs-grp .v3-lrow')).toHaveLength(2);
  });
});
