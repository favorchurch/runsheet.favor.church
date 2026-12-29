/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
// The node build: the browser one needs MessageChannel, which jsdom does not have.
import { renderToString } from 'react-dom/server.node';
import { getTabbable } from '@/v3/ui';
import { KEPT_TAB_KEY } from '../keptTab';
import { SignInScreen } from '../SignInScreen';

const assign = jest.fn();
const reload = jest.fn();
const replace = jest.fn();
const realLocation = window.location;

beforeAll(() => {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...realLocation, assign, reload, replace },
  });
});
afterAll(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
});

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
}

beforeEach(() => {
  assign.mockReset();
  reload.mockReset();
  replace.mockReset();
  setOnline(true);
});

/** The always-mounted polite live region (the one that is not the offline note). */
function liveRegion(container: HTMLElement) {
  return container.querySelector('.v3-vh[role="status"]');
}

describe('SignInScreen layout and landmarks', () => {
  it('shows the Runsheet Studio lockup, one h1, a main landmark and the skip link first', () => {
    const { container } = render(<SignInScreen state="signedOut" />);
    expect(screen.getByRole('img', { name: 'Runsheet Studio' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
    expect(getTabbable(container)[0]).toHaveTextContent('Skip to content');
  });

  it('is one column: no brand panel or tagline, the card holds the content, the footer sits outside it', () => {
    const { container } = render(<SignInScreen state="signedOut" />);
    expect(container.querySelector('.v3-signin-tag')).toBeNull();
    expect(screen.queryByText(/Service plans and serving schedules/)).toBeNull();
    const card = container.querySelector('.v3-signin-card') as HTMLElement;
    expect(card).toContainElement(screen.getByRole('heading', { level: 1 }));
    const footer = screen.getByRole('contentinfo');
    expect(footer).toHaveTextContent('Favor Church');
    expect(card).not.toContainElement(footer);
    expect(screen.getByRole('main')).not.toContainElement(footer);
    expect(footer.querySelector('img')).toHaveAttribute('width', '20');
  });

  it('carries the 48px icon for short landscape as a decorative image next to the lockup', () => {
    const { container } = render(<SignInScreen state="signedOut" />);
    const mark = container.querySelector('.v3-signin-mark');
    expect(mark).toHaveAttribute('alt', '');
    expect(container.querySelector('.v3-signin-lockup')).toHaveAttribute('alt', 'Runsheet Studio');
    expect(screen.getAllByRole('img', { name: 'Runsheet Studio' })).toHaveLength(1);
  });
});

describe('SignInScreen signed out', () => {
  it('uses the SPEC copy and one primary action plus the passwordless line', () => {
    render(<SignInScreen state="signedOut" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText('Use your Favor Church Rock account.')).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).toHaveClass('v3-btn-primary');
    const aside = screen.getByText('We email you a one-time code. No password.').closest('p') as HTMLElement;
    expect(aside).toHaveClass('v3-signin-aside');
    expect(aside.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(aside.querySelector('svg')).toHaveClass('v3-ic-s');
  });

  it('opens Auth0 with the return path, then reads "Opening sign-in" and announces it', () => {
    const { container } = render(<SignInScreen state="signedOut" returnTo="/services/42" />);
    const button = screen.getByRole('button', { name: 'Sign in with Rock' });
    expect(liveRegion(container)).toBeEmptyDOMElement();

    fireEvent.click(button);
    expect(assign).toHaveBeenCalledWith('/api/auth/login?returnTo=%2Fservices%2F42');
    expect(button).toHaveTextContent('Opening sign-in');
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(liveRegion(container)).toHaveAttribute('aria-live', 'polite');
    expect(liveRegion(container)).toHaveTextContent('Opening sign-in');

    fireEvent.click(button);
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it('unlocks the busy button when Back restores the page from the cache, and only then', () => {
    const { container } = render(<SignInScreen state="signedOut" />);
    const button = screen.getByRole('button', { name: 'Sign in with Rock' });
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-busy', 'true');

    act(() => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }));
    });
    expect(button).toHaveAttribute('aria-busy', 'true');

    act(() => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    });
    expect(button).not.toHaveAttribute('aria-busy');
    expect(button).toHaveTextContent('Sign in with Rock');
    expect(liveRegion(container)).toBeEmptyDOMElement();
  });

  it('never sends Auth0 an off-site return path', () => {
    render(<SignInScreen state="signedOut" returnTo="//evil.example" />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with Rock' }));
    expect(assign).toHaveBeenCalledWith('/api/auth/login?returnTo=%2F');
  });

  it('offline: warns in a status note, disables the action, announces it, and recovers when online returns', () => {
    setOnline(false);
    const { container } = render(<SignInScreen state="signedOut" />);
    const note = screen.getByText('You are offline. Sign in when you are back online.');
    expect(note.closest('[role="status"]')).not.toBeNull();
    expect(note.closest('.v3-note')).toHaveClass('v3-note-warn');
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).toBeDisabled();
    expect(liveRegion(container)).toHaveTextContent('You are offline');

    setOnline(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByText(/You are offline/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).toBeEnabled();
    expect(liveRegion(container)).toBeEmptyDOMElement();
  });

  it('goes offline while open: the button disables on the offline event', () => {
    render(<SignInScreen state="signedOut" />);
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).toBeEnabled();
    setOnline(false);
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).toBeDisabled();
  });
});

describe('SignInScreen automatic start', () => {
  afterEach(() => jest.useRealTimers());

  const skeleton = () => document.querySelector('.v3-shell');
  const tab = (name: string) => screen.getAllByRole('link', { name })[0];
  const kept = () => JSON.parse(window.sessionStorage.getItem(KEPT_TAB_KEY) ?? 'null');
  beforeEach(() => window.sessionStorage.clear());

  it("is the asked page's skeleton from the first paint, with no sign-in card and before anything has run", () => {
    const html = renderToString(<SignInScreen state="signedOut" returnTo="/services?campus=MNL" autoStart />);
    expect(html).toContain('Signing in');
    expect(html).toContain('>Services</h1>');
    expect(html).not.toContain('v3-signin');
    expect(html).not.toContain('Sign in with Rock');
    expect(replace).not.toHaveBeenCalled();
  });

  it.each(['failed', 'ineligible'] as const)('shows no skeleton for the %s state', (state) => {
    render(<SignInScreen state={state} autoStart />);
    expect(skeleton()).toBeNull();
  });

  it('keeps the busy card for a page outside V3, which has no shell to show and would not open a kept tab', () => {
    jest.useFakeTimers();
    render(<SignInScreen state="signedOut" returnTo="/create" autoStart />);
    expect(skeleton()).toBeNull();
    expect(screen.getByRole('button', { name: 'Opening sign-in' })).toHaveAttribute('aria-busy', 'true');
    act(() => {
      jest.advanceTimersByTime(10_000);
    });
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).toBeEnabled();
  });

  it('sends Back to Home for a service opened from Home', () => {
    render(<SignInScreen state="signedOut" returnTo="/services/42?from=home" autoStart />);
    fireEvent.click(screen.getByRole('link', { name: /^Back to Home/ }));
    expect(kept()).toMatchObject({ to: '/' });
  });

  it('keeps the tab pressed last, shows it, and leaves the one sign-in alone', () => {
    render(<SignInScreen state="signedOut" returnTo="/services/42" autoStart />);
    expect(fireEvent.click(tab('Roster'))).toBe(false);
    expect(kept()).toMatchObject({ from: '/services/42', to: '/roster' });
    expect(screen.getByRole('heading', { level: 1, name: 'Roster' })).toBeInTheDocument();
    expect(tab('Roster')).toHaveAttribute('aria-current', 'page');
    fireEvent.click(tab('Services'));
    expect(kept()).toMatchObject({ from: '/services/42', to: '/services' });
    expect(replace).toHaveBeenCalledTimes(1);
    expect(assign).not.toHaveBeenCalled();
  });

  it('leaves a press for a new tab, and the skip link, to the browser', () => {
    render(<SignInScreen state="signedOut" autoStart />);
    const stop = (event: Event) => event.preventDefault();
    document.addEventListener('click', stop);
    fireEvent.click(tab('Roster'), { metaKey: true });
    fireEvent.click(tab('Skip to content'));
    document.removeEventListener('click', stop);
    expect(kept()).toBeNull();
  });

  it('drops a tab kept for an earlier sign-in, with and without an automatic start', () => {
    for (const autoStart of [true, false]) {
      window.sessionStorage.setItem(KEPT_TAB_KEY, '{"from":"/","to":"/roster","at":1}');
      render(<SignInScreen state="signedOut" autoStart={autoStart} />).unmount();
      expect(kept()).toBeNull();
    }
  });

  it("sends the card's button to the pressed tab after the wait, and keeps nothing for later", () => {
    jest.useFakeTimers();
    render(<SignInScreen state="signedOut" returnTo="/services/42" autoStart />);
    fireEvent.click(tab('Roster'));
    act(() => {
      jest.advanceTimersByTime(10_000);
    });
    // The first sign-in may still come back.
    expect(kept()).toMatchObject({ to: '/roster' });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with Rock' }));
    expect(assign).toHaveBeenCalledWith('/api/auth/login?returnTo=%2Froster');
    expect(kept()).toBeNull();
    expect(skeleton()).toBeNull();
  });

  it('gives the card with the offline message when the connection goes while it is starting, and keeps it', () => {
    render(<SignInScreen state="signedOut" autoStart />);
    setOnline(false);
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(skeleton()).toBeNull();
    expect(screen.getByText('You are offline. Sign in when you are back online.')).toBeInTheDocument();
    expect(document.body).toHaveFocus();
    setOnline(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(skeleton()).toBeNull();
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('replaces the page with the login route exactly once, also under Strict Mode', () => {
    const { rerender } = render(
      <StrictMode>
        <SignInScreen state="signedOut" returnTo="/services/42?view=Band" autoStart />
      </StrictMode>,
    );
    rerender(
      <StrictMode>
        <SignInScreen state="signedOut" returnTo="/services/42?view=Band" autoStart />
      </StrictMode>,
    );
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith('/api/auth/login?returnTo=%2Fservices%2F42%3Fview%3DBand');
    expect(assign).not.toHaveBeenCalled();
    expect(skeleton()).toBeInTheDocument();
  });

  it('offline: does not start, shows the offline state, and stays put when the connection returns', () => {
    setOnline(false);
    render(<SignInScreen state="signedOut" autoStart />);
    const button = screen.getByRole('button', { name: 'Sign in with Rock' });
    expect(button).toBeDisabled();
    expect(button).not.toHaveAttribute('aria-busy');
    expect(screen.getByText('You are offline. Sign in when you are back online.')).toBeInTheDocument();

    setOnline(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(replace).not.toHaveBeenCalled();
    expect(button).toBeEnabled();
  });

  it('gives the button back after 10 seconds, under Strict Mode too', () => {
    jest.useFakeTimers();
    render(
      <StrictMode>
        <SignInScreen state="signedOut" autoStart />
      </StrictMode>,
    );
    act(() => {
      jest.advanceTimersByTime(9_999);
    });
    expect(skeleton()).toBeInTheDocument();
    act(() => {
      jest.advanceTimersByTime(1);
    });
    const button = screen.getByRole('button', { name: 'Sign in with Rock' });
    expect(button).not.toHaveAttribute('aria-busy');
    fireEvent.click(button);
    expect(assign).toHaveBeenCalledWith('/api/auth/login?returnTo=%2F');
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('gives the button back when Back restores the page, without starting again', () => {
    render(<SignInScreen state="signedOut" autoStart />);
    act(() => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    });
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).not.toHaveAttribute('aria-busy');
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('does not start without autoStart', () => {
    render(<SignInScreen state="signedOut" />);
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('SignInScreen problem', () => {
  const DENIED =
    'Your sign-in was refused. Try a different email, or ask your team leader to check the email on your Rock profile.';
  const FAILED = 'Sign-in did not finish. Try again.';

  it.each([
    ['denied', DENIED, '/api/auth/login?returnTo=%2Froster&fresh=1'],
    ['failed', FAILED, '/api/auth/login?returnTo=%2Froster'],
  ] as const)('%s: warns in a note above the button, announces it and signs in again', (problem, text, href) => {
    const { container } = render(<SignInScreen state="signedOut" returnTo="/roster" problem={problem} />);
    const note = container.querySelector('.v3-note') as HTMLElement;
    expect(note).toHaveTextContent(text);
    expect(note).toHaveClass('v3-note-warn');
    expect(note.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    const button = screen.getByRole('button', { name: 'Sign in with Rock' });
    expect(note.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(liveRegion(container)).toHaveTextContent(text);

    fireEvent.click(button);
    expect(assign).toHaveBeenCalledWith(href);
    expect(liveRegion(container)).toHaveTextContent('Opening sign-in');
    expect(replace).not.toHaveBeenCalled();
  });

  it.each(['failed', 'ineligible'] as const)('the %s state says nothing about a sign-in problem', (state) => {
    const { container } = render(<SignInScreen state={state} problem="failed" />);
    expect(screen.queryByText(FAILED)).toBeNull();
    expect(liveRegion(container)).toBeEmptyDOMElement();
  });

  it('leaves the live region empty in the first paint, so the reason is announced when it is filled', () => {
    const html = renderToString(<SignInScreen state="signedOut" problem="failed" />);
    expect(html).toContain('<div role="status" aria-live="polite" class="v3-vh"></div>');
  });
});

describe('SignInScreen access check failed', () => {
  it('uses the SPEC copy, names the account on its own line, and offers Try again and Sign out', () => {
    render(<SignInScreen state="failed" email="bea@example.test" />);
    expect(screen.getByRole('heading', { level: 1, name: 'We could not check your access' })).toBeInTheDocument();
    expect(
      screen.getByText('Rock did not answer when we looked up your teams. Your account is fine.'),
    ).toBeInTheDocument();
    const who = screen.getByText('Signed in as').closest('p') as HTMLElement;
    expect(who).toHaveClass('v3-signin-who');
    expect(who.querySelector('b')).toHaveTextContent('bea@example.test');
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveClass('v3-btn-primary');
    expect(screen.getByRole('link', { name: 'Sign out' })).toHaveAttribute('href', '/api/auth/logout');
    expect(screen.queryByRole('button', { name: 'Sign in with Rock' })).toBeNull();
    expect(screen.queryByText('We email you a one-time code. No password.')).toBeNull();
  });

  it('Try again reloads, shows "Checking again" as busy and announces it', () => {
    const { container } = render(<SignInScreen state="failed" email="bea@example.test" />);
    const button = screen.getByRole('button', { name: 'Try again' });
    expect(button).not.toHaveAttribute('aria-busy');

    fireEvent.click(button);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(button).toHaveTextContent('Checking again');
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(liveRegion(container)).toHaveTextContent('Checking your access again');

    fireEvent.click(button);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('leaves out the "Signed in as" box when the email is unknown', () => {
    render(<SignInScreen state="failed" />);
    expect(screen.queryByText(/Signed in as/)).toBeNull();
  });
});

describe('SignInScreen no access', () => {
  it('uses the SPEC copy, shows the account and the team-leader note, and offers a different email with no retry', () => {
    render(<SignInScreen state="ineligible" email="jun@example.test" />);
    expect(screen.getByRole('heading', { level: 1, name: 'No Runsheet Studio access' })).toBeInTheDocument();
    expect(
      screen.getByText('Your sign-in worked, but this email is not on a Favor Church ministry team in Rock.'),
    ).toBeInTheDocument();
    expect(screen.getByText('jun@example.test').tagName).toBe('B');
    const note = screen.getByText(
      'If you serve on a team, ask your team leader to check the email on your Rock profile, then sign in again.',
    );
    expect(note.closest('.v3-note')).not.toHaveClass('v3-note-warn');
    expect(screen.getByRole('link', { name: 'Sign in with a different email' })).toHaveAttribute(
      'href',
      '/api/auth/logout',
    );
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('SignInScreen focus', () => {
  it('does not move focus on first render', () => {
    render(<SignInScreen state="failed" email="bea@example.test" />);
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it('moves focus to the h1 when a new state replaces the content, and not for an unchanged state', () => {
    const { rerender } = render(<SignInScreen state="failed" email="bea@example.test" />);
    rerender(<SignInScreen state="failed" email="bea@example.test" />);
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveFocus();

    rerender(<SignInScreen state="ineligible" email="bea@example.test" />);
    const heading = screen.getByRole('heading', { level: 1, name: 'No Runsheet Studio access' });
    expect(heading).toHaveFocus();
    expect(heading).toHaveAttribute('tabindex', '-1');
  });

  it('drops a stale busy flag when the state changes in place', () => {
    const { rerender } = render(<SignInScreen state="signedOut" />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with Rock' }));
    expect(screen.getByRole('button', { name: 'Opening sign-in' })).toHaveAttribute('aria-busy', 'true');

    rerender(<SignInScreen state="failed" email="bea@example.test" />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('button', { name: 'Checking again' })).toHaveAttribute('aria-busy', 'true');

    rerender(<SignInScreen state="signedOut" />);
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).not.toHaveAttribute('aria-busy');
    rerender(<SignInScreen state="failed" email="bea@example.test" />);
    expect(screen.getByRole('button', { name: 'Try again' })).not.toHaveAttribute('aria-busy');
  });

  it('keeps focus order: skip link, then the action', () => {
    const { container } = render(<SignInScreen state="failed" email="bea@example.test" />);
    const order = getTabbable(container).map((el) => el.textContent);
    expect(order).toEqual(['Skip to content', 'Try again', 'Sign out']);
  });
});

describe('the automatic start held for the fixture gallery', () => {
  it('shows the skeleton without leaving, then today\'s card after the same time limit', () => {
    jest.useFakeTimers();
    render(<SignInScreen state="signedOut" initialStarting />);
    expect(screen.getByText('Loading home')).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(10_000));
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    jest.useRealTimers();
  });
});

// The live card shows from the start, so when its start is given up nothing takes focus. The card that
// follows the skeleton does the same.
describe('focus on the card that follows the skeleton', () => {
  it.each([
    ['the time limit', () => act(() => jest.advanceTimersByTime(10_000))],
    ['a return from the back cache', () => act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })))],
  ])('stays where the browser has it after %s', (_name, giveUp) => {
    jest.useFakeTimers();
    render(<SignInScreen state="signedOut" autoStart />);
    giveUp();
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).toBeEnabled();
    expect(document.body).toHaveFocus();
    jest.useRealTimers();
  });
});
