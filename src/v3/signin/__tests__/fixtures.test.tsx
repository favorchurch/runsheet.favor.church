/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import fs from 'fs';
import path from 'path';
import { render, screen } from '@testing-library/react';
import { shellFixtures } from '@/v3/shell/fixtures';
import * as fixtures from '../fixtures';

jest.mock('../signin.css', () => ({}));

const LONG_EMAIL = 'bernadette.villanueva-santiago.worship@favorchurch-volunteers.example.org';

describe('sign-in fixtures', () => {
  it('cover the six states', () => {
    const { unmount: u1 } = render(<fixtures.SignInSignedOut />);
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).toBeEnabled();
    u1();

    const { unmount: u2 } = render(<fixtures.SignInOpening />);
    expect(screen.getByRole('button', { name: 'Opening sign-in' })).toHaveAttribute('aria-busy', 'true');
    u2();

    const { unmount: u3 } = render(<fixtures.SignInOffline />);
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).toBeDisabled();
    expect(screen.getByText('You are offline. Sign in when you are back online.')).toBeInTheDocument();
    u3();

    const { unmount: u4 } = render(<fixtures.SignInAccessCheckFailed />);
    expect(screen.getByRole('button', { name: 'Try again' })).not.toHaveAttribute('aria-busy');
    u4();

    const { unmount: u5 } = render(<fixtures.SignInChecking />);
    expect(screen.getByRole('button', { name: 'Checking again' })).toHaveAttribute('aria-busy', 'true');
    u5();

    render(<fixtures.SignInNoAccess />);
    expect(screen.getByRole('heading', { level: 1, name: 'No Runsheet Studio access' })).toBeInTheDocument();
  });

  it.each([
    ['denied', fixtures.SignInDenied, 'signin-denied', /^Your sign-in was refused\./],
    ['unfinished', fixtures.SignInUnfinished, 'signin-unfinished', /^Sign-in did not finish\./],
  ])('%s fixture shows its note above an enabled button and is in the gallery', (_name, Fixture, id, text) => {
    const { container } = render(<Fixture />);
    expect(container.querySelector('.v3-note')).toHaveTextContent(text);
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).toBeEnabled();
    expect(shellFixtures[id]).toBeDefined();
  });

  it('none of them starts a sign-in', () => {
    const replace = jest.fn();
    const assign = jest.fn();
    const realLocation = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, replace, assign } });
    try {
      for (const Fixture of Object.values(fixtures)) render(<Fixture />).unmount();
      expect(replace).not.toHaveBeenCalled();
      expect(assign).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
    }
  });

  it.each([
    ['failed', fixtures.SignInAccessCheckFailedLongEmail],
    ['no access', fixtures.SignInNoAccessLongEmail],
  ])('long email variant (%s) shows the whole address on its own line', (_name, Fixture) => {
    render(<Fixture />);
    expect(screen.getByText(LONG_EMAIL).tagName).toBe('B');
  });
});

describe('signin.css', () => {
  const css = fs.readFileSync(path.join(__dirname, '../signin.css'), 'utf8');

  it('turns the card rise off under reduced motion', () => {
    const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(block).toMatch(/\.v3-signin-card \{\s*animation: none;/);
  });

  it('builds the card at 600px and up: border, radius, shadow, --side width and 48/32/32 padding', () => {
    const block = css.slice(css.indexOf('@media (min-width: 600px)'), css.indexOf('@media (max-height: 500px)'));
    expect(block).toContain('border: 1px solid var(--rule);');
    expect(block).toContain('border-radius: var(--r2);');
    expect(block).toMatch(/box-shadow:\s*0 1px 2px/);
    expect(block).toContain('padding: var(--s7) var(--s6) var(--s6);');
    expect(css).toMatch(/\.v3-signin-card \{[^}]*max-width: var\(--side\);/);
  });

  it('swaps the lockup for the icon, shrinks the h1 and sets buttons side by side in short landscape', () => {
    const block = css.slice(css.indexOf('@media (max-height: 500px) and (orientation: landscape)'));
    expect(block).toMatch(/\.v3-signin-lockup \{\s*display: none;/);
    expect(block).toMatch(/\.v3-signin-mark \{\s*display: block;/);
    expect(block).toContain('font-size: var(--t-xl);');
    expect(block).toContain('grid-template-columns: 1fr 1fr;');
    expect(css).toMatch(/\.v3-signin-mark \{\s*display: none;\s*width: var\(--s7\);/);
  });

  it('sizes the primary at 48 and keeps the card text centered and notes left-aligned', () => {
    expect(css).toMatch(/\.v3-signin-actions \.v3-btn-primary \{\s*min-height: var\(--s7\);/);
    expect(css).toMatch(/\.v3-signin-card \{[^}]*text-align: center;/);
    expect(css).toMatch(/\.v3-signin-card \.v3-note \{\s*text-align: left;/);
    expect(css).toMatch(/\.v3-signin-who b \{[^}]*overflow-wrap: anywhere;/);
  });

  it('sizes the footer logo at 20px (--ic) and 75% opacity', () => {
    expect(css).toMatch(/\.v3-signin-foot img \{\s*width: var\(--ic\);\s*height: var\(--ic\);\s*opacity: 0\.75;/);
  });
});
