/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { RouterContext } from 'next/dist/shared/lib/router-context.shared-runtime';
import { useState, type ComponentProps, type ContextType } from 'react';
import { useLeaveGuard } from '@/v3/draft/leave';
import { AppShell } from '../AppShell';
import { SONGS } from '../destinations';
import type { ConnectedAssistants } from '../connectedAssistants';
import { PageHeader } from '../PageHeader';
import { resetReadAccessForTests } from '../readAccess';

jest.mock('@/connect-ai/connect-ai.js', () => ({}));
jest.mock('@/connect-ai/own/connect-ai', () => ({ hosts: {} }));
jest.mock('@/connect-ai/own/connect-ai.js', () => ({ hosts: {} }));
jest.mock('@/connect-ai/own/react', () => ({
  ConnectAi: ({ surface }: { surface?: string }) => <div data-testid={surface === 'sheet' ? 'own-cai-sheet' : 'own-cai-rail'} />,
}));
jest.mock('@/connect-ai/react', () => ({
  ConnectAi: ({ surface }: { surface?: string }) => <div data-testid={surface === 'sheet' ? 'legacy-cai-sheet' : 'legacy-cai-rail'} />,
}));
let mockPath = '/roster';
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), usePathname: () => mockPath }));

const USER = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea@example.test' };
const ASSISTANTS = {
  read: jest.fn().mockResolvedValue({ status: 'ok', assistants: [] }),
  end: jest.fn(),
} as unknown as ConnectedAssistants;

type ShellProps = Partial<Omit<ComponentProps<typeof AppShell>, 'user' | 'children'>>;
/** Every combination of Connect AI, the app's own button and connected assistants, and none of them. */
const COMBINATIONS: Array<[string, ShellProps]> = [];
for (const connectAi of [false, true])
  for (const ownButton of [false, true])
    for (const withAssistants of [false, true]) {
      const parts = [connectAi && 'earlier Connect AI', ownButton && 'own button', withAssistants && 'assistants'].filter(Boolean);
      COMBINATIONS.push([parts.length ? parts.join(', ') : 'none of them', { connectAi, ownButton, assistants: withAssistants ? ASSISTANTS : undefined }]);
    }

/**
 * The navigation a Link click starts. The app router commits the address a little later, after its transition, so the
 * address moves late here too: a close that steps back in that gap would undo the move.
 */
const navigate = jest.fn((href: string) => {
  setTimeout(() => window.history.pushState(null, '', href), 20);
});
let router: AppRouterInstance;
const pagesRouter = { push: navigate, replace: jest.fn(), prefetch: jest.fn().mockResolvedValue(undefined) };

beforeEach(() => {
  resetReadAccessForTests();
  navigate.mockClear();
  mockPath = '/roster';
  window.history.replaceState({}, '', '/roster');
  router = {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    forward: jest.fn(),
    refresh: jest.fn(),
    prefetch: jest.fn(),
  } as unknown as AppRouterInstance;
});

function renderShell(children: React.ReactNode = <PageHeader title="Roster" sub="Sunday 13 December · Manila" />, props: ShellProps = {}) {
  return render(
    <AppRouterContext.Provider value={router}>
      <RouterContext.Provider value={pagesRouter as unknown as ContextType<typeof RouterContext>}>
        <AppShell user={USER} {...props}>
          {children}
        </AppShell>
      </RouterContext.Provider>
    </AppRouterContext.Provider>,
  );
}

const navs = () => screen.getAllByRole('navigation', { name: 'Main' });
const linkNames = (nav: HTMLElement) => within(nav).getAllByRole('link').map((link) => link.textContent);
const openAccount = () => fireEvent.click(screen.getAllByRole('button', { name: 'Account: Bea Villanueva' })[0]);
const account = () => screen.getByRole('dialog', { name: 'Account' });
const songsLink = () => within(account()).getByRole('link', { name: 'Songs' });
const closed = () => waitFor(() => expect(screen.queryByRole('dialog', { name: 'Account' })).toBeNull());
/** True when `later` comes after `first` in the document, which is the order the tab key follows. */
const after = (first: Element, later: Element) => Boolean(first.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('the bars without Songs (issue 766)', () => {
  it('lists Home, Roster and Services in both bars, and the rail adds Runsheet', () => {
    renderShell();
    expect(navs().map(linkNames)).toEqual([
      ['Home', 'Roster', 'Services', 'Runsheet'],
      ['Home', 'Roster', 'Services'],
    ]);
  });

  it.each([
    ['/', 0],
    ['/roster', 1],
    ['/services/9', 2],
  ])('puts the mark on the current item at %p, index %p, in both bars', (path, index) => {
    mockPath = path;
    const { container } = renderShell();
    const marks = Array.from(container.querySelectorAll<HTMLElement>('.v3-mark'));
    expect(marks.map((mark) => mark.style.getPropertyValue('--i'))).toEqual([String(index), String(index)]);
    marks.forEach((mark) => expect(mark).not.toHaveAttribute('data-none'));
  });

  it('marks no item and hides the mark on /songs, in both bars', () => {
    mockPath = '/songs';
    window.history.replaceState({}, '', '/songs');
    const { container } = renderShell(<PageHeader title="Songs" sub="One library for every campus" />);
    for (const nav of navs()) expect(nav.querySelectorAll('[aria-current]')).toHaveLength(0);
    container.querySelectorAll<HTMLElement>('.v3-mark').forEach((mark) => expect(mark).toHaveAttribute('data-none'));
  });

  it('opens /songs directly, with the page it shows', () => {
    mockPath = '/songs';
    renderShell(<p>The library</p>);
    expect(screen.getByText('The library')).toBeInTheDocument();
  });
});

describe('the Songs row in the Account window (issue 766)', () => {
  it.each(COMBINATIONS)('sits under the person and above Connect AI, assistants and Sign out, with %s', (_name, props) => {
    renderShell(undefined, props);
    openAccount();
    const dialog = account();
    const songs = songsLink();
    const details = dialog.querySelector('.v3-acct');
    const signOut = within(dialog).getByRole('link', { name: 'Sign out' });
    expect(details).not.toBeNull();
    expect(after(details!, songs)).toBe(true);
    const connectAi = dialog.querySelector('[data-testid$="-cai-sheet"]');
    if (props.connectAi || props.ownButton) expect(after(songs, connectAi!)).toBe(true);
    else expect(connectAi).toBeNull();
    if (props.assistants) expect(after(songs, dialog.querySelector('.ai-conn') ?? signOut)).toBe(true);
    expect(after(songs, signOut)).toBe(true);
  });

  it('is a real link to /songs named Songs, with the music note', () => {
    renderShell();
    openAccount();
    const link = songsLink();
    expect(link.tagName).toBe('A');
    expect(link).toHaveAttribute('href', '/songs');
    expect(link).toHaveAccessibleName('Songs');
    const { container } = render(<SONGS.Icon aria-hidden="true" className="v3-ic" />);
    expect(link.querySelector('svg')?.innerHTML).toBe(container.querySelector('svg')?.innerHTML);
  });

  it('can take the focus, so the keyboard reaches it before Connect AI', () => {
    renderShell(undefined, { connectAi: true });
    openAccount();
    const link = songsLink();
    expect(link).not.toHaveAttribute('tabindex', '-1');
    act(() => link.focus());
    expect(link).toHaveFocus();
    expect(after(link, account().querySelector('[data-testid$="-cai-sheet"]')!)).toBe(true);
  });

  it('is left alone by a new-tab click, which opens Songs as any link does and keeps the window open', () => {
    renderShell();
    openAccount();
    const event = createEvent.click(songsLink(), { metaKey: true });
    fireEvent(songsLink(), event);
    expect(event.defaultPrevented).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    expect(account()).toBeInTheDocument();
  });
});

describe('a plain click on Songs (issue 766)', () => {
  it('closes the window and goes to /songs, and the close does not undo or race the move', async () => {
    renderShell();
    openAccount();
    const back = jest.spyOn(window.history, 'back');
    fireEvent.click(songsLink());
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate.mock.calls[0][0]).toBe('/songs');
    await closed();
    await waitFor(() => expect(window.location.pathname).toBe('/songs'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(back).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/songs');
    back.mockRestore();
  });

  it('leaves one Back to the page the person came from, with the window closed', async () => {
    renderShell();
    openAccount();
    fireEvent.click(songsLink());
    await waitFor(() => expect(window.location.pathname).toBe('/songs'));
    act(() => window.history.back());
    await waitFor(() => expect(window.location.pathname).toBe('/roster'));
    await closed();
  });

  it('on the Songs page only closes the window and keeps the address, filters included', async () => {
    mockPath = '/songs';
    window.history.replaceState({}, '', '/songs?key=G');
    renderShell(<PageHeader title="Songs" sub="One library for every campus" />);
    openAccount();
    const link = songsLink();
    expect(link).toHaveAttribute('data-keeps-page');
    fireEvent.click(link);
    expect(navigate).not.toHaveBeenCalled();
    await closed();
    expect(window.location.pathname + window.location.search).toBe('/songs?key=G');
  });
});

/** A page with unsaved changes, held by the real leave guard (not a mock of it). */
function Runsheet() {
  const [dirty, setDirty] = useState(true);
  const guard = useLeaveGuard({
    dirty,
    save: async () => {
      setDirty(false);
      return true;
    },
    discard: () => setDirty(false),
    dialog: (question) => (
      <div role="alertdialog" aria-label="Leave this runsheet?">
        <button type="button" onClick={question.keepEditing}>Keep editing</button>
        <button type="button" onClick={question.save}>Save</button>
        <button type="button" onClick={question.discard}>Discard</button>
      </div>
    ),
  });
  return (
    <>
      <PageHeader title="Sunday Service" sub="Sunday 13 December · Manila" />
      {guard.dialog}
    </>
  );
}

describe('Songs with unsaved changes in an open runsheet (issue 766)', () => {
  beforeEach(() => {
    mockPath = '/services/1';
    window.history.replaceState({}, '', '/services/1');
  });

  it('asks the same question as the tab did, and Keep editing loses nothing and stays on the runsheet', () => {
    renderShell(<Runsheet />);
    openAccount();
    fireEvent.click(songsLink());
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/services/1');
  });

  it('Save goes on to /songs with no account window left open', async () => {
    renderShell(<Runsheet />);
    openAccount();
    fireEvent.click(songsLink());
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(navigate.mock.calls[0][0]).toBe('/songs');
    await closed();
    await waitFor(() => expect(window.location.pathname).toBe('/songs'));
  });

  it('Discard goes on to /songs with no account window left open', async () => {
    renderShell(<Runsheet />);
    openAccount();
    fireEvent.click(songsLink());
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(navigate.mock.calls[0][0]).toBe('/songs');
    await closed();
    await waitFor(() => expect(window.location.pathname).toBe('/songs'));
  });
});
