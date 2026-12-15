/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { configure, render, screen } from '@testing-library/react';
import { shellFixtures } from '../fixtures';

// Async waits get headroom for a loaded machine; the default 1s flaked under heavy parallel load.
configure({ asyncUtilTimeout: 5000 });

// The renders import stylesheets, which Jest cannot load. Styles are build-time only.
jest.mock('../shell.css', () => ({}));
jest.mock('../fixtures/m01.css', () => ({}));
jest.mock('@/v3/signin/signin.css', () => ({}));
jest.mock('next/navigation', () => ({ usePathname: jest.fn(() => '/') }));

const LOAD = { timeout: 15000 };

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
    ['N04', 'This account has no Runsheet Studio access'],
    ['N06', 'This account has no Runsheet Studio access'],
    ['N05', 'Sign in'],
  ])('%s renders the sign-in state for %s', async (id, heading) => {
    const Fixture = shellFixtures[id];
    const { container } = render(<Fixture />);
    expect(await screen.findByRole('heading', { level: 1, name: heading }, LOAD)).toBeInTheDocument();
    expect(container.querySelector('.v3-shell')).toBeNull();
  });
});
