/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import { FIXTURE_TODAY, volunteerAssignments } from '@/v3/roster/fixtureData';
import { fixtureRegistry } from '@/v3/fixtures/registry';
import { HomeEventCards } from '../fixtures';
import { homeRosterFixtures } from '../fixtureIndex';
import { HomeScreen } from '../HomeScreen';
import type { HomeEventCard, HomeService, HomeServiceItem } from '../types';

jest.mock('@/v3/roster/roster.css', () => ({}));
jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('../home.css', () => ({}));
jest.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ refresh: jest.fn() }) }));

const card = (over: Partial<HomeEventCard> = {}): HomeEventCard => ({
  kind: 'event',
  key: 'event-1|MNL|2026-12-18',
  date: '2026-12-18',
  title: 'Harvest Prayer Night',
  sessions: [
    { id: 11, time: '9:00 AM', youServe: 'Prayer Lead', href: '/services/11' },
    { id: 12, time: '7:00 PM', changed: 'Changed 12 min ago', unfilled: 2, href: '/services/12' },
  ],
  ...over,
});
const svc = (id: number, date: string): HomeService => ({ id, date, title: `Service ${id}`, href: `/services/${id}` });

function renderHome(items: HomeServiceItem[]) {
  return render(
    <HomeScreen
      today={FIXTURE_TODAY}
      campusName="Manila"
      canPlan
      roster={{ state: 'ready', assignments: volunteerAssignments() }}
      respond={jest.fn()}
      services={{ state: 'ready', items }}
      changes={{ state: 'ready', items: [] }}
      online
    />,
  );
}

const servicesSection = () => document.querySelector('[aria-labelledby="home-services"]') as HTMLElement;

describe('Home: one card for a special event', () => {
  it('shows the event once, each session time its own link with its own flags', () => {
    renderHome([svc(1, '2026-12-13'), svc(2, '2026-12-13'), card()]);
    const section = within(servicesSection());
    expect(section.getAllByText('Harvest Prayer Night')).toHaveLength(1);
    const morning = section.getByRole('link', { name: /Harvest Prayer Night, 9:00 AM/ });
    const evening = section.getByRole('link', { name: /Harvest Prayer Night, 7:00 PM/ });
    expect(morning).toHaveAttribute('href', '/services/11');
    expect(evening).toHaveAttribute('href', '/services/12');
    expect(morning).toHaveTextContent('You serve: Prayer Lead');
    expect(morning).not.toHaveTextContent('Changed');
    expect(evening).toHaveTextContent('Changed 12 min ago');
    expect(evening).toHaveTextContent('2 key roles unfilled');
    expect(evening).not.toHaveTextContent('You serve');
    expect(section.getByRole('link', { name: /Service 1$/ })).toHaveAttribute('href', '/services/1');
    expect(section.getByRole('link', { name: /Service 2$/ })).toHaveAttribute('href', '/services/2');
  });

  it('counts a card as one entry toward the later limit of four', () => {
    renderHome([card(), svc(21, '2026-12-19'), svc(22, '2026-12-20'), svc(23, '2026-12-21'), svc(24, '2026-12-22')]);
    const section = within(servicesSection());
    expect(section.getAllByRole('link', { name: /Harvest Prayer Night/ })).toHaveLength(2);
    expect(section.getAllByRole('link', { name: /Service \d+$/ }).map((a) => a.querySelector('.v3-row-t')?.textContent)).toEqual(['Service 21', 'Service 22', 'Service 23']);
  });

  it('serves the cards-event-home fixture: one card beside two separate Sunday services', () => {
    expect(fixtureRegistry['cards-event-home']).toBe(homeRosterFixtures['cards-event-home']);
    window.scrollTo = jest.fn();
    render(<HomeEventCards />);
    const section = within(servicesSection());
    expect(section.getAllByText('Harvest Prayer Night')).toHaveLength(1);
    expect(section.getAllByRole('link', { name: /Harvest Prayer Night, / })).toHaveLength(2);
    expect(section.getByRole('link', { name: /Sunday Service · 9:00 AM/ })).toHaveAttribute('href', '/services/4101');
    expect(section.getByRole('link', { name: /Sunday Service · 11:00 AM/ })).toHaveAttribute('href', '/services/4102');
  });
});
