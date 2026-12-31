/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import type { HomeDay, HomeServiceCard } from '@/lib/v3/home/nextServiceDay';
import { GlobalHome, GlobalHomeAwaiting, GlobalHomeBrisbane, GlobalHomeLive, GlobalHomeOffline } from '../globalHomeFixtures';
import { HomeDayScreen } from '../HomeDayScreen';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/',
}));
jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('@/v3/roster/roster.css', () => ({}));
jest.mock('../home-day.css', () => ({}));

const card = (extra: Partial<HomeServiceCard>): HomeServiceCard => ({
  id: 1,
  heading: '8PM',
  meta: 'Global Prayer Night',
  serving: null,
  rundown: { state: 'empty' },
  href: '/services/1',
  ...extra,
});
const ready = (value: HomeServiceCard): HomeDay => ({ state: 'ready', date: '2027-01-20', heading: 'Wednesday, Jan 20', meta: ['Brisbane'], cards: [value] });

const top = () => document.querySelector('.v3-hd-top')!;

describe('a Global card on Home', () => {
  it('has a dark top with the mark and the Manila time', () => {
    render(<HomeDayScreen day={ready(card({ global: { manila: '6PM MNL' } }))} online liveIds={[]} />);
    expect(top()).toHaveClass('v3-gm-ground');
    expect(top().querySelector('.v3-gm')).toHaveTextContent('Global');
    expect(top().querySelector('.v3-hd-meta')).toHaveTextContent('Global Prayer Night · 6PM MNL');
    expect(screen.getByRole('article')).toHaveClass('v3-hd-global');
    expect(screen.getByRole('article')).toHaveAccessibleName(/8PM Global Prayer Night · 6PM MNL/);
  });

  it('leaves a campus card as it was', () => {
    render(<HomeDayScreen day={ready(card({ meta: 'Presence' }))} online liveIds={[]} />);
    expect(top()).not.toHaveClass('v3-gm-ground');
    expect(document.querySelector('.v3-gm')).toBeNull();
    expect(screen.getByRole('article')).not.toHaveClass('v3-hd-global');
  });
});

describe('the Home scenes', () => {
  it('Manila: two cards, one Global, no Manila time', () => {
    render(<GlobalHome />);
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getByText('2 services')).toBeInTheDocument();
    expect(document.querySelector('.v3-hd-mnl')).toBeNull();
    expect(screen.getByText('5:30')).toBeInTheDocument();
  });

  it('Brisbane: one card on its own clock', () => {
    render(<GlobalHomeBrisbane />);
    expect(screen.getByRole('heading', { level: 3, name: '8PM' })).toBeInTheDocument();
    expect(screen.getByText('6PM MNL')).toBeInTheDocument();
    expect(screen.getByText('7:30')).toBeInTheDocument();
  });

  it('live: the Global card says Live', () => {
    render(<GlobalHomeLive />);
    expect(screen.getByText('Today')).toBeInTheDocument();
    expect(document.querySelector('.v3-hd-global .v3-hd-live')).toHaveTextContent('Live');
  });

  it('without a runsheet: the event is there, marked, with nothing to open and no live mark', () => {
    render(<GlobalHomeAwaiting />);
    const shown = document.querySelector<HTMLElement>('.v3-hd-global')!;
    expect(shown).toHaveTextContent('Global Prayer Night');
    expect(shown.querySelector('.v3-aw-mark')).toHaveTextContent('No runsheet yet');
    expect(shown).not.toHaveTextContent('Rundown');
    expect(shown.querySelector('a, button, .v3-hd-live')).toBeNull();
    expect(screen.getAllByRole('link', { name: /Open full runsheet/ })).toHaveLength(1);
  });

  it('offline: the last read stays', () => {
    render(<GlobalHomeOffline />);
    expect(screen.getByText(/last confirmed at 9:47 AM/)).toBeInTheDocument();
    expect(document.querySelector('.v3-hd-global')).not.toBeNull();
  });
});
