/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { shellFixtures } from '../fixtures';

// Async waits get headroom for a loaded machine; the default 1s flaked under heavy parallel load.
configure({ asyncUtilTimeout: 5000 });

// The renders import stylesheets, which Jest cannot load. Styles are build-time only.
jest.mock('../shell.css', () => ({}));
jest.mock('../fixtures/m01.css', () => ({}));
jest.mock('@/v3/signin/signin.css', () => ({}));
jest.mock('next/navigation', () => ({ usePathname: jest.fn(() => '/') }));

const LOAD = { timeout: 15000 };

describe('shell avatar photo renders', () => {
  it('shell-avatar-photo draws the photo over the initials in the account button once it loads', async () => {
    const Fixture = shellFixtures['shell-avatar-photo'];
    const { container } = render(<Fixture />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' }, LOAD)).toBeInTheDocument();
    const pictures = () => Array.from(container.querySelectorAll<HTMLImageElement>('img.v3-photo'));
    // The rail and the top bar each draw the picture.
    await waitFor(() => expect(pictures()).toHaveLength(2), LOAD);
    for (const picture of pictures()) expect(picture).toHaveAttribute('data-state', 'pending');
    pictures().forEach((picture) => fireEvent.load(picture));
    for (const picture of pictures()) expect(picture).toHaveAttribute('data-state', 'loaded');
    expect(within(screen.getAllByRole('button', { name: 'Account: Bea Villanueva' })[0]).getByText('BV')).toBeInTheDocument();
  });

  it('shell-avatar-broken takes the picture out when its address fails, and keeps the initials', async () => {
    const Fixture = shellFixtures['shell-avatar-broken'];
    const { container } = render(<Fixture />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' }, LOAD)).toBeInTheDocument();
    const pictures = () => Array.from(container.querySelectorAll<HTMLImageElement>('img.v3-photo'));
    await waitFor(() => expect(pictures()).toHaveLength(2), LOAD);
    pictures().forEach((picture) => fireEvent.error(picture));
    expect(container.querySelector('img.v3-photo')).toBeNull();
    expect(within(screen.getAllByRole('button', { name: 'Account: Bea Villanueva' })[0]).getByText('BV')).toBeInTheDocument();
  });
});

describe('shell avatar photo in the collapsed rail and the Account sheet', () => {
  it('shell-avatar-photo-collapsed keeps the rail collapsed and draws the picture in its account button', async () => {
    const Fixture = shellFixtures['shell-avatar-photo-collapsed'];
    const { container } = render(<Fixture />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' }, LOAD)).toBeInTheDocument();
    expect(container.querySelector('.v3-shell')).toHaveClass('v3-rail-min');
    const rail = screen.getByRole('complementary', { name: 'Sidebar' });
    const picture = rail.querySelector<HTMLImageElement>('img.v3-photo');
    expect(picture).toHaveAttribute('data-state', 'pending');
    fireEvent.load(picture!);
    expect(picture).toHaveAttribute('data-state', 'loaded');
    expect(within(within(rail).getByRole('button', { name: 'Account: Bea Villanueva' })).getByText('BV')).toBeInTheDocument();
  });

  it('shell-avatar-broken-collapsed takes a failed picture out of the collapsed rail and keeps the initials', async () => {
    const Fixture = shellFixtures['shell-avatar-broken-collapsed'];
    const { container } = render(<Fixture />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' }, LOAD)).toBeInTheDocument();
    expect(container.querySelector('.v3-shell')).toHaveClass('v3-rail-min');
    const rail = screen.getByRole('complementary', { name: 'Sidebar' });
    fireEvent.error(rail.querySelector('img.v3-photo')!);
    expect(rail.querySelector('img.v3-photo')).toBeNull();
    expect(within(within(rail).getByRole('button', { name: 'Account: Bea Villanueva' })).getByText('BV')).toBeInTheDocument();
  });

  it('shell-avatar-photo-account opens the Account sheet on load, with the picture in it', async () => {
    const Fixture = shellFixtures['shell-avatar-photo-account'];
    render(<Fixture />);
    const sheet = await screen.findByRole('dialog', { name: 'Account' }, LOAD);
    const picture = sheet.querySelector<HTMLImageElement>('img.v3-photo');
    expect(picture).toHaveAttribute('data-state', 'pending');
    fireEvent.load(picture!);
    expect(picture).toHaveAttribute('data-state', 'loaded');
    expect(within(sheet).getByText('BV')).toBeInTheDocument();
  });

  it('shell-avatar-broken-account takes a failed picture out of the open sheet and keeps the initials', async () => {
    const Fixture = shellFixtures['shell-avatar-broken-account'];
    render(<Fixture />);
    const sheet = await screen.findByRole('dialog', { name: 'Account' }, LOAD);
    fireEvent.error(sheet.querySelector('img.v3-photo')!);
    expect(sheet.querySelector('img.v3-photo')).toBeNull();
    expect(within(sheet).getByText('BV')).toBeInTheDocument();
  });
});

describe('gallery renders N01-N07 (SPEC section 13)', () => {
  it.each([
    ['N01', 'Home'],
    ['N02', 'Roster'],
    ['N03', 'Home'],
    ['N07', 'Home'],
  ])('%s renders the shell with the Runsheet Studio wordmark', async (id, heading) => {
    const Fixture = shellFixtures[id];
    const { container } = render(<Fixture />);
    expect(await screen.findByRole('heading', { level: 1, name: heading }, LOAD)).toBeInTheDocument();
    expect(container.querySelector('.v3-brand-word')).toHaveTextContent(/^Runsheet Studio$/);
  });

  it('N03 starts with the rail collapsed', async () => {
    const Fixture = shellFixtures.N03;
    const { container } = render(<Fixture />);
    await screen.findByRole('heading', { level: 1, name: 'Home' }, LOAD);
    expect(container.querySelector('.v3-shell')).toHaveClass('v3-rail-min');
  });

  it('N07 is the phone home, with the volunteer body', async () => {
    const Fixture = shellFixtures.N07;
    render(<Fixture />);
    expect(await screen.findByRole('heading', { level: 2, name: 'Your serving' }, LOAD)).toBeInTheDocument();
  });

  it.each([
    ['N04', 'No Runsheet Studio access'],
    ['N06', 'No Runsheet Studio access'],
    ['N05', 'Sign in'],
  ])('%s renders the sign-in state for %s', async (id, heading) => {
    const Fixture = shellFixtures[id];
    const { container } = render(<Fixture />);
    expect(await screen.findByRole('heading', { level: 1, name: heading }, LOAD)).toBeInTheDocument();
    expect(container.querySelector('.v3-shell')).toBeNull();
  });
});
