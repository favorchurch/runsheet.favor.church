/**
 * @jest-environment jsdom
 */
/* eslint-disable @next/next/no-html-link-for-pages -- plain anchors stand in for the app's links, some deliberately not internal pages */
import fs from 'fs';
import path from 'path';
import '@testing-library/jest-dom';
import { createRef } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import { AppShell } from '../AppShell';
import { PageHeader } from '../PageHeader';
import { LEAVE_GIVE_UP_MS } from '../pageTransition';
import { RESTORE_GIVE_UP_MS } from '../scrollMemory';
import { ReadingRow } from '../../live-edit/WorkspaceBar';
import { CompareTable } from '../../actions/CompareTable';
import { diffServiceApi, diffSourcePlan } from '../../actions/fixtures/compareDiff';

jest.mock('next/navigation', () => ({ usePathname: jest.fn(() => '/') }));
const mockPathname = jest.mocked(usePathname);

const USER = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea@example.test' };

function Page({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} sub="Sub" />
      <div className="v3-page">
        <a href="/services/12">Open a service</a>
        <a href="https://example.org/x">Elsewhere</a>
        <a href="/services/12" target="_blank" rel="noreferrer">
          New tab
        </a>
        <a href="/api/auth/logout">Sign out</a>
        <a href="/exports/plan.pdf" download>
          Download
        </a>
        <a href="#top">Top</a>
      </div>
    </>
  );
}

/** The address follows the path, as it does in a browser, and the shell reads both. */
const goto = (path: string) => {
  mockPathname.mockReturnValue(path);
  window.history.pushState({}, '', path);
};

const shell = (children: React.ReactNode, props: Partial<Parameters<typeof AppShell>[0]> = {}) => (
  <AppShell user={USER} {...props}>
    {children}
  </AppShell>
);

const main = () => screen.getByRole('main');
const tab = (name: string) => within(document.querySelector('.v3-tabbar') as HTMLElement).getByRole('link', { name });

// jsdom cannot navigate: stop the browser's own part of a click, which the shell never depends on.
const stopNavigation = (event: Event) => event.preventDefault();

beforeEach(() => {
  goto('/');
  jest.useFakeTimers();
  document.addEventListener('click', stopNavigation);
});
afterEach(() => {
  document.removeEventListener('click', stopNavigation);
  jest.useRealTimers();
});

describe('the mark of the current destination (SPEC 14.3 C2, C5)', () => {
  it.each([
    ['/', 0, 0],
    ['/roster', 1, 1],
    ['/services', 2, 2],
    // The rail's Runsheet link (#280) is current on the Runsheet tab; the tab bar marks Services.
    ['/runsheet', 3, 2],
    ['/services/9', 2, 2],
  ])('puts the mark in both bars at destination %p, rail %p, bar %p', (path, rail, bar) => {
    mockPathname.mockReturnValue(path);
    const { container } = render(shell(<Page title="Home" />));
    const marks = container.querySelectorAll<HTMLElement>('.v3-mark');
    expect(marks).toHaveLength(2);
    expect(Array.from(marks, (m) => m.parentElement?.className)).toEqual(['v3-nav', 'v3-tabbar v3-chrome']);
    expect(Array.from(marks, (m) => m.style.getPropertyValue('--i'))).toEqual([String(rail), String(bar)]);
    marks.forEach((mark) => {
      expect(mark).toHaveAttribute('aria-hidden', 'true');
      expect(mark).not.toHaveAttribute('data-none');
    });
  });

  it('keeps one mark element across a change of destination, so it can slide', () => {
    const { container, rerender } = render(shell(<Page title="Home" />, { current: 'home' }));
    const before = Array.from(container.querySelectorAll('.v3-mark'));
    rerender(shell(<Page title="Roster" />, { current: 'roster' }));
    const after = Array.from(container.querySelectorAll<HTMLElement>('.v3-mark'));
    expect(after).toEqual(before);
    after.forEach((mark) => expect(mark.style.getPropertyValue('--i')).toBe('1'));
  });

  it('hides the mark where no destination is current', () => {
    goto('/create');
    const { container } = render(shell(<Page title="Create" />));
    container.querySelectorAll('.v3-mark').forEach((mark) => expect(mark).toHaveAttribute('data-none'));
  });

  it('leaves the bars as they were: the same links, no extra controls, plus the rail\'s Runsheet link', () => {
    render(shell(<Page title="Home" />));
    expect(within(document.querySelector('.v3-tabbar') as HTMLElement).getAllByRole('link')).toHaveLength(3);
    expect(within(document.querySelector('.v3-nav') as HTMLElement).getAllByRole('link')).toHaveLength(4);
  });
});

describe('the old body fades out from the tap (SPEC 14.3 C2)', () => {
  it.each([true, false])('handles Compare links for editable=%s on /runsheet', async (editable) => {
    goto('/runsheet');
    const self = { channelId: 3301, title: 'MNL Sunday Service', time: '9:00 AM', day: 'today', campus: 'MNL' };
    const other = { ...self, channelId: 3302, time: '11:00 AM' };
    const result = await diffServiceApi('').loadPlan(other.channelId);
    if (!result.success) throw new Error('fixture');
    const open = jest.fn();
    const table = <CompareTable slots={[{ service: self, status: 'ready', plan: diffSourcePlan() }, { service: other, status: 'ready', plan: result.plan }]} self={self} viewId="all" songTitle={() => ''} onOpen={open} onRetry={() => undefined} editable={editable} />;
    const { unmount } = render(shell(table));
    const ownTime = screen.getAllByRole('link', { name: /, open Sermon in 9AM$/ })[0];
    const otherTime = screen.getAllByRole('link', { name: /, open Sermon in 11AM$/ })[0];
    const ownIcon = screen.getByRole('link', { name: `${editable ? 'Edit' : 'Open'} 9AM service` });
    const otherIcon = screen.getByRole('link', { name: `${editable ? 'Edit' : 'Open'} 11AM service` });
    for (const link of [ownTime, ownIcon]) {
      expect(link).toHaveAttribute('href', expect.stringMatching(/^\/services\/3301/));
      fireEvent.click(link);
      expect(main()).not.toHaveAttribute('data-leaving');
    }
    for (const link of [otherTime, otherIcon]) {
      for (const modifier of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
        open.mockClear();
        fireEvent.click(link, modifier);
        expect(open).not.toHaveBeenCalled();
        expect(main()).not.toHaveAttribute('data-leaving');
      }
      fireEvent.click(link);
      expect(open).toHaveBeenCalled();
      expect(main()).toHaveAttribute('data-leaving');
      act(() => jest.advanceTimersByTime(LEAVE_GIVE_UP_MS));
    }
    unmount();
  });
  it('marks main as leaving when a tab is tapped, and hands the body back when the path changes', () => {
    const { rerender } = render(shell(<Page title="Home" />));
    expect(main()).not.toHaveAttribute('data-leaving');
    fireEvent.click(tab('Roster'));
    expect(main()).toHaveAttribute('data-leaving');

    goto('/roster');
    rerender(shell(<Page title="Roster" />));
    expect(main()).not.toHaveAttribute('data-leaving');
  });

  it('does the same for a link in the page, such as a service row or the back arrow', () => {
    render(shell(<Page title="Services" />));
    fireEvent.click(screen.getByRole('link', { name: 'Open a service' }));
    expect(main()).toHaveAttribute('data-leaving');
  });

  it('is over once the path has changed: coming back to the old path later does not blank its body', () => {
    const { rerender } = render(shell(<Page title="Home" />));
    fireEvent.click(tab('Roster'));
    goto('/roster');
    rerender(shell(<Page title="Roster" />));
    // The browser's Back button: no tap, the path is simply the old one again, within the give-up time.
    act(() => jest.advanceTimersByTime(500));
    goto('/');
    rerender(shell(<Page title="Home" />));
    expect(main()).not.toHaveAttribute('data-leaving');
    act(() => jest.advanceTimersByTime(LEAVE_GIVE_UP_MS));
    expect(main()).not.toHaveAttribute('data-leaving');
  });

  it('does not start for a tap that opens nothing new in the app', () => {
    render(shell(<Page title="Home" />));
    fireEvent.click(tab('Home'));
    expect(main()).not.toHaveAttribute('data-leaving');
    fireEvent.click(screen.getByRole('link', { name: 'Elsewhere' }));
    fireEvent.click(screen.getByRole('link', { name: 'New tab' }));
    fireEvent.click(screen.getByRole('link', { name: 'Sign out' }));
    fireEvent.click(screen.getByRole('link', { name: 'Download' }));
    fireEvent.click(screen.getByRole('link', { name: 'Top' }));
    fireEvent.click(tab('Roster'), { metaKey: true });
    fireEvent.click(tab('Roster'), { ctrlKey: true });
    fireEvent.click(tab('Roster'), { shiftKey: true });
    fireEvent.click(tab('Roster'), { altKey: true });
    fireEvent.click(tab('Roster'), { button: 1 });
    expect(main()).not.toHaveAttribute('data-leaving');
  });

  it('gives the body back if the new page never comes', () => {
    render(shell(<Page title="Home" />));
    fireEvent.click(tab('Roster'));
    expect(main()).toHaveAttribute('data-leaving');
    act(() => jest.advanceTimersByTime(LEAVE_GIVE_UP_MS - 1));
    expect(main()).toHaveAttribute('data-leaving');
    act(() => jest.advanceTimersByTime(2));
    expect(main()).not.toHaveAttribute('data-leaving');
  });

  it('does not change the bars: the page bar and tab bar carry no leaving state', () => {
    render(shell(<Page title="Home" />));
    fireEvent.click(tab('Roster'));
    expect(document.querySelector('.v3-top')).not.toHaveAttribute('data-leaving');
    expect(document.querySelector('.v3-tabbar')).not.toHaveAttribute('data-leaving');
    expect(document.querySelector('.v3-top')?.closest('[data-leaving]')).toBe(main());
  });
});

describe('the new body fades in (SPEC 14.3 C2, C13)', () => {
  const faded = () => Array.from(main().querySelectorAll('[data-fade]'), (el) => el.className || el.tagName);

  it('marks a body put into main, and never the page bar or the offline strip', async () => {
    const { rerender } = render(shell(<Page title="Home" />));
    // The page that was there from the start is not faded.
    expect(faded()).toEqual([]);

    rerender(
      shell(
        <>
          <div className="v3-offline-strip" role="status">
            Offline
          </div>
          <Page title="Roster" key="roster" />
        </>,
      ),
    );
    await act(async () => undefined);
    expect(main().querySelector('.v3-top')).not.toHaveAttribute('data-fade');
    expect(main().querySelector('.v3-offline-strip')).not.toHaveAttribute('data-fade');
    expect(main().querySelector('.v3-page')).toHaveAttribute('data-fade');
  });

  it('marks what is under a workspace bar and leaves the bar alone', async () => {
    const { rerender } = render(shell(<Page title="Services" />));
    rerender(
      shell(
        <div className="v3-ws">
          <header className="v3-svc-top">Bar</header>
          <div className="v3-ws-page">Body</div>
          <button type="button" className="v3-fab">
            View
          </button>
        </div>,
      ),
    );
    await act(async () => undefined);
    expect(main().querySelector('.v3-ws')).not.toHaveAttribute('data-fade');
    expect(main().querySelector('header')).not.toHaveAttribute('data-fade');
    expect(main().querySelector('.v3-ws-page')).toHaveAttribute('data-fade');
    expect(main().querySelector('.v3-fab')).toHaveAttribute('data-fade');
  });

  it('does not fade a sheet, menu, toast or closing ghost that opens in main, nor a section that appears', async () => {
    const { rerender } = render(shell(<Page title="Home" />));
    rerender(
      shell(
        <>
          <Page title="Home" />
          <div className="v3-scrim" />
          <div className="v3-sheet" role="dialog" aria-label="Details" />
          <div className="v3-pop" role="menu" aria-label="More" />
          <div className="v3-toast" role="status">
            Saved
          </div>
          <div className="v3-ghost" inert />
          <section className="v3-more" />
        </>,
      ),
    );
    await act(async () => undefined);
    expect(faded()).toEqual([]);
  });

  it('fades the new page when an overlay is closing in the same commit', async () => {
    const { rerender } = render(
      shell(
        <>
          <Page title="Home" />
          <div className="v3-sheet" role="dialog" aria-label="Details" />
        </>,
      ),
    );
    rerender(shell(<section className="v3-page v3-next" />));
    await act(async () => undefined);
    expect(faded()).toEqual(['v3-page v3-next']);
  });

  it('fades a body that replaces a loading state, and not one that is only updated', async () => {
    const { rerender } = render(shell(<div className="v3-page v3-loading" />));
    rerender(shell(<div className="v3-page v3-loaded" />));
    await act(async () => undefined);
    // React reuses the div for the same position and type, so a re-render alone adds nothing to fade.
    expect(faded()).toEqual([]);
    rerender(shell(<section className="v3-page v3-content" />));
    await act(async () => undefined);
    expect(faded()).toEqual(['v3-page v3-content']);
  });
});

describe('Services returns at its scroll position (SPEC 14.3 C4)', () => {
  const scrollTo = jest.fn();
  let height = 3000;
  const scrollAt = (y: number) => {
    Object.defineProperty(window, 'scrollY', { configurable: true, value: y });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
  };

  beforeEach(() => {
    scrollTo.mockReset();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    height = 3000;
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => height });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => window.setTimeout(() => cb(performance.now()), 16));
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => window.clearTimeout(id));
  });
  afterEach(() => jest.restoreAllMocks());

  function leaveAndReturn(returnPath: string) {
    goto('/services');
    const { rerender } = render(shell(<Page title="Services" />));
    scrollAt(640);
    goto('/services/12');
    rerender(shell(<Page title="Workspace" />));
    // The new page scrolls itself to the top, which must not be what is remembered.
    scrollAt(0);
    goto(returnPath);
    rerender(shell(<Page title="Services" />));
  }

  it('puts the list back where it was left when the person comes back from a service', () => {
    leaveAndReturn('/services');
    expect(scrollTo).toHaveBeenCalledWith(0, 640);
  });

  it('waits for a list that is still loading to be tall enough, then scrolls once', () => {
    height = 900;
    leaveAndReturn('/services');
    expect(scrollTo).not.toHaveBeenCalled();
    height = 3000;
    act(() => jest.advanceTimersByTime(40));
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith(0, 640);
  });

  it('scrolls as far as it can when the list never gets tall enough', () => {
    height = 900;
    leaveAndReturn('/services');
    act(() => jest.advanceTimersByTime(RESTORE_GIVE_UP_MS + 40));
    expect(scrollTo).toHaveBeenCalledWith(0, 100);
  });

  it.each([
    ['touchStart', fireEvent.touchStart],
    ['keyDown', fireEvent.keyDown],
    ['wheel', fireEvent.wheel],
    ['pointerDown', fireEvent.pointerDown],
  ] as const)('gives way to the person: %s ends the wait', (_name, fire) => {
    height = 900;
    leaveAndReturn('/services');
    fire(window);
    height = 3000;
    act(() => jest.advanceTimersByTime(200));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('does not carry an earlier visit to the list into a later one that did not scroll', () => {
    goto('/services');
    const { rerender } = render(shell(<Page title="Services" />));
    scrollAt(640);
    goto('/roster');
    rerender(shell(<Page title="Roster" />));
    // Back on the list from a tab, at the top: no scroll happens, so nothing updates the position.
    goto('/services');
    rerender(shell(<Page title="Services" />));
    goto('/services/12');
    rerender(shell(<Page title="Workspace" />));
    goto('/services');
    rerender(shell(<Page title="Services" />));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('does not restore on a first visit, or when the list is reached from another tab', () => {
    goto('/services');
    const { rerender } = render(shell(<Page title="Services" />));
    // Nothing was left behind yet: a first arrival at the list stays at the top.
    goto('/roster');
    rerender(shell(<Page title="Roster" />));
    goto('/services');
    rerender(shell(<Page title="Services" />));
    expect(scrollTo).not.toHaveBeenCalled();

    // A position was left, but the person comes from Roster, not from a service under the list.
    scrollAt(640);
    goto('/roster');
    rerender(shell(<Page title="Roster" />));
    scrollAt(0);
    goto('/services');
    rerender(shell(<Page title="Services" />));
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe('a workspace inside a motion wrapper (SPEC 14.3 C2, C3)', () => {
  // MotionProvider puts a display: contents wrapper around the workspace, as ServiceWorkspace does.
  const wrapped = () => (
    <div data-motion="calm" className="contents">
      <div className="v3-ws">
        <header className="v3-svc-top">Bar</header>
        <div className="v3-ws-page">Body</div>
      </div>
    </div>
  );
  // The .v3 root that the shell selectors start from; AppShell itself does not add it.
  const inV3 = (node: React.ReactNode) => <div className="v3">{node}</div>;
  const reaches = (el: Element | null, selectors: string[]) => selectors.some((selector) => el?.matches(selector));

  it('marks the body of the workspace, and never the wrapper or the workspace header', async () => {
    const { rerender } = render(inV3(shell(<Page title="Services" />)));
    rerender(inV3(shell(wrapped())));
    await act(async () => undefined);
    expect(main().querySelector('[data-motion]')).not.toHaveAttribute('data-fade');
    expect(main().querySelector('.v3-ws')).not.toHaveAttribute('data-fade');
    expect(main().querySelector('.v3-svc-top')).not.toHaveAttribute('data-fade');
    expect(main().querySelector('.v3-ws-page')).toHaveAttribute('data-fade');
    expect(reaches(main().querySelector('.v3-ws-page'), fadingIn())).toBe(true);
    expect(reaches(main().querySelector('.v3-svc-top'), fadingIn())).toBe(false);
  });

  it('the fade-out reaches the body inside the wrapper, and not its header', () => {
    const { rerender } = render(inV3(shell(<Page title="Home" />)));
    rerender(inV3(shell(wrapped())));
    fireEvent.click(tab('Roster'));
    expect(main()).toHaveAttribute('data-leaving');
    expect(reaches(main().querySelector('.v3-ws-page'), fadingOut())).toBe(true);
    expect(reaches(main().querySelector('.v3-svc-top'), fadingOut())).toBe(false);
    expect(reaches(main().querySelector('.v3-ws'), fadingOut())).toBe(false);
    // The shell rule also matches the wrapper. It is display: contents, so it has no box and nothing to fade.
    expect(main().querySelector('[data-motion]')).toHaveClass('contents');
  });

  it('leaves the read-first row static: it is unmarked and matches no fade selector, while the body still fades', async () => {
    const { rerender } = render(inV3(shell(<Page title="Services" />)));
    rerender(
      inV3(
        shell(
          <div data-motion="calm" className="contents">
            <div className="v3-ws">
              <header className="v3-svc-top">Bar</header>
              <ReadingRow onEdit={() => undefined} toggleRef={createRef<HTMLButtonElement>()} />
              <div className="v3-wsbar" data-state="read" />
              <div className="v3-ws-page">Body</div>
            </div>
          </div>,
        ),
      ),
    );
    await act(async () => undefined);
    const row = main().querySelector('.v3-ws-reading');
    const bar = main().querySelector('.v3-wsbar');
    const body = main().querySelector('.v3-ws-page');
    expect(row).not.toBeNull();
    expect(bar).not.toBeNull();
    expect(body).toHaveAttribute('data-fade');
    expect(reaches(body, fadingIn())).toBe(true);
    [row, bar].forEach((el) => {
      expect(el).not.toHaveAttribute('data-fade');
      expect(reaches(el, fadingIn())).toBe(false);
    });

    fireEvent.click(tab('Roster'));
    expect(main()).toHaveAttribute('data-leaving');
    expect(reaches(body, fadingOut())).toBe(true);
    [row, bar].forEach((el) => expect(reaches(el, fadingOut())).toBe(false));
  });

  it('keeps the direct child: a workspace in main fades its body and not its header', () => {
    const root = document.createElement('div');
    root.className = 'v3';
    root.innerHTML = '<main class="v3-main" data-leaving><div class="v3-ws"><header class="v3-svc-top"></header><div class="v3-ws-page"></div></div></main>';
    document.body.appendChild(root);
    try {
      expect(reaches(root.querySelector('.v3-ws-page'), fadingOut())).toBe(true);
      expect(reaches(root.querySelector('.v3-svc-top'), fadingOut())).toBe(false);
    } finally {
      root.remove();
    }
  });
});

describe('the update toast during a page change', () => {
  const inV3 = (node: React.ReactNode) => <div className="v3">{node}</div>;
  const toast = () => (
    <div className="v3-update">
      <div className="v3-toast">Runsheet Studio was updated.</div>
    </div>
  );
  const page = (title: string, withToast: boolean) =>
    inV3(
      shell(
        <>
          <Page title={title} />
          {withToast ? toast() : null}
        </>,
      ),
    );

  it('matches no fade-out selector while the page leaves, and is never marked to fade in', async () => {
    const { rerender } = render(page('Home', true));
    fireEvent.click(tab('Roster'));
    expect(main()).toHaveAttribute('data-leaving');
    const el = main().querySelector('.v3-update');
    expect(el).not.toBeNull();
    expect(fadingOut().some((selector) => el?.matches(selector))).toBe(false);
    // The page it sits beside does fade, so the rule is reaching main's children at all.
    expect(fadingOut().some((selector) => main().querySelector('.v3-page')?.matches(selector))).toBe(true);
    rerender(page('Roster', true));
    await act(async () => undefined);
    expect(main().querySelector('.v3-update')).not.toHaveAttribute('data-fade');
  });

  it('is not marked to fade in when it appears together with a new page', async () => {
    const swap = (key: string, withToast: boolean) =>
      inV3(
        shell(
          <>
            <section key={key} className="v3-pg">
              {key}
            </section>
            {withToast ? toast() : null}
          </>,
        ),
      );
    const { rerender } = render(swap('home', false));
    rerender(swap('roster', true));
    await act(async () => undefined);
    // The new page is marked, so the observer did run on this swap, and the toast beside it is not.
    expect(main().querySelector('.v3-pg')).toHaveAttribute('data-fade');
    expect(main().querySelector('.v3-update')).not.toHaveAttribute('data-fade');
  });
});

/** The selectors of the shell.css and workspace.css rules that animate with the named keyframes, normal and reduced-motion alike. */
function selectorsAnimating(name: string): string[] {
  const css = ['../shell.css', '../../workspace/workspace.css']
    .map((rel) => fs.readFileSync(path.join(__dirname, rel), 'utf8'))
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const animates = new RegExp('animation:\\s*' + name + '\\b');
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => animates.test(body))
    .flatMap(([, selectors]) => selectors.split(/,(?![^(]*\))/).map((selector) => selector.trim()));
}
const fadingIn = () => selectorsAnimating('v3-body-in');
const fadingOut = () => selectorsAnimating('v3-body-out');
