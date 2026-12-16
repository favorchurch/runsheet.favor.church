/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, render, screen } from '@testing-library/react';
import { fixtureRegistry } from '@/v3/fixtures/registry';
import { shellFixtures } from '../fixtures';
import { OPEN_SERVICE_MS, TAB_TRANSITION_MS } from '../fixtures/TabTransition';

configure({ asyncUtilTimeout: 5000 });

// The renders import stylesheets, which Jest cannot load. Styles are build-time only.
jest.mock('../shell.css', () => ({}));
jest.mock('../fixtures/m01.css', () => ({}));
jest.mock('@/v3/signin/signin.css', () => ({}));
jest.mock('@/v3/roster/roster.css', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('next/navigation', () => ({ usePathname: jest.fn(() => '/dev/v3/MG-35'), useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }) }));

const LOAD = { timeout: 15000 };

interface FakeAnimation {
  effect: { target: Element };
  paused: boolean;
  currentTime: number | null;
  pause(): void;
}

/** jsdom has no Web Animations: stand in with one running animation per marked element. */
function stubAnimations() {
  const held: FakeAnimation[] = [];
  const seen = new Map<Element, FakeAnimation>();
  (document as unknown as { getAnimations: () => FakeAnimation[] }).getAnimations = () => {
    for (const target of Array.from(document.querySelectorAll('.v3-mark, .v3-main [data-fade]'))) {
      if (seen.has(target)) continue;
      const animation: FakeAnimation = { effect: { target }, paused: false, currentTime: 0, pause() { this.paused = true; held.push(this); } };
      seen.set(target, animation);
    }
    // Bars have animations too in this stub, so a fixture that held them would show up.
    for (const target of Array.from(document.querySelectorAll('.v3-top, .v3-svc-top, .v3-tab'))) {
      if (seen.has(target)) continue;
      const animation: FakeAnimation = { effect: { target }, paused: false, currentTime: 0, pause() { this.paused = true; held.push(this); } };
      seen.set(target, animation);
    }
    return Array.from(seen.values());
  };
  return held;
}

afterEach(() => {
  delete (document as unknown as { getAnimations?: unknown }).getAnimations;
});

describe('navigation stills MG-35 and MG-36 (SPEC 14.3 C2, C3)', () => {
  it('are served by the shell fixtures and the registry, and by nobody else', () => {
    for (const id of ['MG-35', 'MG-36']) {
      expect(shellFixtures[id]).toBeDefined();
      expect(fixtureRegistry[id]).toBe(shellFixtures[id]);
    }
  });

  it('MG-35 moves from Home to Roster, with the mark on its way and the body held part way into its fade', async () => {
    const held = stubAnimations();
    const Fixture = shellFixtures['MG-35'];
    const { container } = render(<Fixture />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Roster' }, LOAD)).toBeInTheDocument();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));

    // The mark has been given the Roster position, which the stylesheet slides to.
    container.querySelectorAll<HTMLElement>('.v3-mark').forEach((mark) => expect(mark.style.getPropertyValue('--i')).toBe('1'));
    expect(container.querySelector('[data-held="true"]')).not.toBeNull();
    // Every held animation was set to the same instant: the marks and the body, never the bars.
    expect(held.length).toBeGreaterThanOrEqual(3);
    held.forEach((animation) => expect(animation.currentTime).toBe(TAB_TRANSITION_MS));
    held.forEach((animation) => expect(animation.effect.target.closest('header, .v3-tab')).toBeNull());
    // The body is among them: its fade is pinned at the same instant as the mark, not left to run.
    const body = container.querySelector('.v3-main > .v3-page');
    expect(body).toHaveAttribute('data-fade');
    expect(held.filter((animation) => animation.effect.target === body).map((animation) => animation.currentTime)).toEqual([TAB_TRANSITION_MS]);
    expect(held.some((animation) => animation.effect.target.matches('.v3-mark'))).toBe(true);
    // The first-use hint does not play over the still.
    expect(container.querySelector('.v3-tip')).toBeNull();
  });

  it('MG-36 opens a service with the workspace bar in place and the mark on Runsheet', async () => {
    const held = stubAnimations();
    const Fixture = shellFixtures['MG-36'];
    const { container } = render(<Fixture />);
    expect(await screen.findByRole('heading', { level: 1, name: /^Sunday Service/ }, LOAD)).toBeInTheDocument();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));

    container.querySelectorAll<HTMLElement>('.v3-mark').forEach((mark) => expect(mark.style.getPropertyValue('--i')).toBe('3'));
    expect(container.querySelector('[data-held="true"]')).not.toBeNull();
    expect(held.length).toBeGreaterThanOrEqual(3);
    held.forEach((animation) => expect(animation.currentTime).toBe(OPEN_SERVICE_MS));
    held.forEach((animation) => expect(animation.effect.target.closest('header, .v3-tab')).toBeNull());
    // The workspace bar is not faded.
    expect(container.querySelector('.v3-ws > header')).not.toHaveAttribute('data-fade');
    expect(container.querySelector('.v3-ws > [data-fade]')).not.toBeNull();
  });
});
