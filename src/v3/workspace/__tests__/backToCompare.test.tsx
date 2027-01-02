/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { placeFor } from '@/v3/service-day/place';
import { StubGrid } from '@/v3/workspace/__fixtures__/stubGrid';
import { OVERLAY_KEY } from '@/v3/ui/overlayHistory';
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { comparedServices, dayBar, pressCompare } from '@/v3/actions/__fixtures__/compareMenu';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { FIXTURE_NOW } from '@/v3/actions/fixtures/data';
import { DIFF_SOURCE_ID, diffServiceApi, diffSourcePlan } from '@/v3/actions/fixtures/compareDiff';
import { useCompareSet } from '@/v3/actions/useCompareSet';
import { fixtureActions } from '../fixtures/data';
import { COMPARE_RETURN_STORE, readCompareReturn } from '../compareReturn';
import { ServiceWorkspace, type ServiceWorkspaceProps } from '../ServiceWorkspace';

/*
 * Issue 330 (Gold Stamped Rev 1, section 3.7): leaving compare by a heading's Edit icon or an activity's
 * time is a real history step, and Back (the header arrow or the browser's) returns to the same compare.
 */

configure({ asyncUtilTimeout: 5000 });

const HEADING = { title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', campus: 'Manila' };
const OTHER = (time: string) => 'MNL Sunday Service · ' + time + ' · today';
const FOUR_PM = 3303;
const SCROLLED = 640;

type WorkspaceProps = Partial<ServiceWorkspaceProps> & { plan: ServicePlan; api?: ReturnType<typeof diffServiceApi> };

function Workspace({ plan, api = diffServiceApi(''), ...props }: WorkspaceProps) {
  const compare = useCompareSet({ plan, api, now: FIXTURE_NOW, offline: false });
  return <ServiceWorkspace {...HEADING} offline={false} {...props} plan={plan} compare={compare} />;
}

function renderService(plan: ServicePlan, over: Omit<Partial<WorkspaceProps>, 'plan'> = {}) {
  const navigate = jest.fn();
  const utils = render(
    <Workspace
      plan={plan}
      actions={plan.canEdit ? fixtureActions(plan) : undefined}
      renderEditor={plan.canEdit ? (activity) => <p>Editing {activity.titleText}</p> : undefined}
      navigate={navigate}
      {...over}
    />,
  );
  return { ...utils, navigate };
}

async function fourPmPlan(canEdit = true): Promise<ServicePlan> {
  const result = await diffServiceApi('').loadPlan(FOUR_PM);
  if (!result.success) throw new Error('fixture');
  return { ...result.plan, canEdit };
}

const toggles = dayBar;
const back = () => screen.getByRole('link', { name: /^Back to / });

/** 9AM with 4PM toggled on, scrolled down the run. */
async function compareWithFour() {
  await toggles();
  pressCompare(OTHER('4:00 PM'));
  await waitFor(() => expect(document.querySelector('.v3-cmp-strip')).toHaveTextContent(/activities differ from 9AM/));
  Object.defineProperty(window, 'scrollY', { value: SCROLLED, configurable: true });
}

/** What the browser does on Back to an entry of another service: that service's page mounts afresh at that address. */
function arriveAt(href: string, ui: () => ReturnType<typeof renderService>) {
  cleanup();
  window.history.replaceState(null, '', href);
  return ui();
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/services/' + DIFF_SOURCE_ID);
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  Object.defineProperty(document.documentElement, 'scrollHeight', { value: 6000, configurable: true });
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('Back to compare (issue 330)', () => {
  it('hands a timeline place to the other service when opening a time from Compare over Table', async () => {
    const first = renderService(diffSourcePlan(), { layout: 'bulk', renderBulk: () => <StubGrid /> });
    await compareWithFour();
    fireEvent.click(screen.getAllByRole('link', { name: /, open Sermon in 4PM$/ })[0]);
    expect(first.navigate).toHaveBeenCalled();
    expect(placeFor(FOUR_PM)).toMatchObject({ layout: 'timeline', table: null });
  });

  it('hands the Table place to a day tab switch', async () => {
    renderService(diffSourcePlan(), { layout: 'bulk', renderBulk: () => <StubGrid /> });
    await toggles();
    expect(screen.getByRole('link', { name: '4PM' })).toHaveAttribute('href', '/services/3303?view=bulk');
    fireEvent.click(screen.getByRole('link', { name: '4PM' }));
    expect(placeFor(FOUR_PM)).toMatchObject({ layout: 'bulk' });
  });

  it('compare > Edit 4PM > Back: the same compare, chips pressed, scroll and focus put back, and it is announced', async () => {
    const nine = diffSourcePlan();
    const first = renderService(nine);
    await compareWithFour();
    fireEvent.click(screen.getByRole('link', { name: 'Edit 4PM service' }));

    // A real history step: this entry now names the compare it left, and 4PM opens with ?back=.
    const to = first.navigate.mock.calls[0][0] as string;
    expect(to).toMatch(/^\/services\/3303\?back=\w+$/);
    const key = new URLSearchParams(to.split('?')[1]).get('back')!;
    expect(window.location.search).toBe('?view=compare&with=3303&compare=' + key);
    const entry = readCompareReturn(key)!;
    expect(entry).toMatchObject({ from: DIFF_SOURCE_ID, to: FOUR_PM, scrollY: SCROLLED, control: 'edit:3303', href: '/services/3301?view=compare&with=3303&compare=' + key });
    expect(entry.with.map((s) => s.channelId)).toEqual([FOUR_PM]);
    expect(entry.at).toBeUndefined();

    // In 4PM, the Back arrow reads "Back to compare" and goes back one step, as the browser's Back does.
    cleanup();
    window.history.pushState(null, '', to);
    const four = await fourPmPlan();
    const historyBack = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
    renderService(four);
    expect(back()).toHaveAccessibleName('Back to compare');
    expect(back()).toHaveAttribute('title', 'Back to compare');
    expect(back()).toHaveAttribute('href', '/services/3301?view=compare&with=3303&compare=' + key);
    fireEvent.click(back());
    expect(historyBack).toHaveBeenCalledTimes(1);
    // A modified click is left to the browser (a new tab), not a step back.
    fireEvent.click(back(), { metaKey: true });
    expect(historyBack).toHaveBeenCalledTimes(1);

    // Back lands on 9AM's compare entry: the same compare, the 4PM chip pressed, the scroll put back.
    arriveAt(entry.href, () => renderService(nine));
    await toggles();
    expect(screen.getByRole('table')).toBeInTheDocument();
    await waitFor(() => expect(window.scrollTo).toHaveBeenLastCalledWith(0, SCROLLED));
    expect(screen.getByRole('link', { name: 'Edit 4PM service' })).toHaveFocus();
    expect(screen.getAllByRole('status').some((el) => el.textContent === 'Back in compare, 9AM with 4PM.')).toBe(true);
    expect(document.querySelector('tr.v3-cmp-band[data-here]')).toBeNull();
    expect(comparedServices()).toEqual(['4PM']);
  });

  it('compare > an activity\'s time > Back: "You were here" on that band for 4 seconds, and the place is announced', async () => {
    const nine = diffSourcePlan();
    const first = renderService(nine);
    await compareWithFour();
    const time = screen.getAllByRole('link', { name: /, open Sermon in 4PM$/ })[0];
    fireEvent.click(time);
    const to = first.navigate.mock.calls[0][0] as string;
    expect(to).toMatch(/^\/services\/3303\?activity=\d+&back=\w+$/);
    const entry = readCompareReturn(new URLSearchParams(to.split('?')[1]).get('back'))!;
    expect(entry.at).toEqual({ channelId: FOUR_PM, activityId: Number(new URLSearchParams(to.split('?')[1]).get('activity')), title: 'Sermon' });

    arriveAt(entry.href, () => renderService(nine));
    await waitFor(() => expect(document.querySelector('tr.v3-cmp-band[data-here]')).toHaveTextContent(/^Sermon\s*You were here/));
    expect(document.querySelectorAll('tr.v3-cmp-band[data-here]')).toHaveLength(1);
    expect(screen.getAllByRole('status').some((el) => el.textContent === 'Back in compare, 9AM with 4PM, at Sermon.')).toBe(true);
    expect(screen.getAllByRole('link', { name: /, open Sermon in 4PM$/ })[0]).toHaveFocus();
    await waitFor(() => expect(document.querySelector('tr.v3-cmp-band[data-here]')).toBeNull(), { timeout: 6000 });
    expect(screen.queryByText('You were here')).not.toBeInTheDocument();
  }, 15000);

  it("this service's own column, planner: its time opens the editor over compare (issue 342), with no step that leaves compare", async () => {
    renderService(diffSourcePlan());
    await compareWithFour();
    const address = window.location.pathname + window.location.search;
    fireEvent.click(screen.getAllByRole('link', { name: /, open Sermon in 9AM$/ })[0]);
    expect(screen.getByText('Editing Sermon')).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    // The open editor is one entry at the same address (issue 342 F3): Back closes it over compare.
    expect(window.location.pathname + window.location.search).toBe(address);
    expect((window.history.state as Record<string, unknown>)[OVERLAY_KEY]).toEqual(expect.any(String));
  });

  it("this service's own column, no editor: its time leaves compare for the timeline as a history step, and the browser's Back returns", async () => {
    renderService({ ...diffSourcePlan(), canEdit: false });
    await compareWithFour();
    const before = window.history.length;
    fireEvent.click(screen.getAllByRole('link', { name: /, open Sermon in 9AM$/ })[0]);
    expect(await screen.findByRole('list', { name: 'Service flow' })).toBeInTheDocument();
    expect(window.history.length).toBe(before + 1);
    expect(window.location.search).toMatch(/^\?back=\w+$/);
    expect(back()).toHaveAccessibleName('Back to compare');

    // The browser's own Back (the arrow calls the same history.back()).
    act(() => window.history.back());
    await waitFor(() => expect(window.location.search).toMatch(/^\?view=compare&with=3303&compare=\w+$/));
    expect(await screen.findByRole('table')).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('tr.v3-cmp-band[data-here]')).toHaveTextContent(/^Sermon/));
    expect(screen.queryByRole('list', { name: 'Service flow' })).not.toBeInTheDocument();
    await waitFor(() => expect(window.scrollTo).toHaveBeenLastCalledWith(0, SCROLLED));
  });

  it("this service's own Edit icon steps to the timeline too, and the arrow goes back to compare", async () => {
    renderService(diffSourcePlan());
    await compareWithFour();
    fireEvent.click(screen.getByRole('link', { name: 'Edit 9AM service' }));
    expect(await screen.findByRole('list', { name: 'Service flow' })).toBeInTheDocument();
    fireEvent.click(back());
    await waitFor(() => expect(window.location.search).toMatch(/^\?view=compare&with=3303&compare=\w+$/));
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });

  it('a viewer leaves by the Open icon and comes back the same way', async () => {
    const nine = { ...diffSourcePlan(), canEdit: false };
    const first = renderService(nine);
    await compareWithFour();
    expect(screen.queryByRole('link', { name: /^Edit / })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Open 4PM service' }));
    const to = first.navigate.mock.calls[0][0] as string;
    expect(to).toMatch(/^\/services\/3303\?back=\w+$/);
    window.history.pushState(null, '', to);
    const historyBack = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
    cleanup();
    renderService(await fourPmPlan(false));
    expect(back()).toHaveAccessibleName('Back to compare');
    fireEvent.click(back());
    expect(historyBack).toHaveBeenCalled();
    const entry = readCompareReturn(new URLSearchParams(to.split('?')[1]).get('back'))!;
    arriveAt(entry.href, () => renderService(nine));
    await waitFor(() => expect(screen.getByRole('link', { name: 'Open 4PM service' })).toHaveFocus());
  });

  it('closing a restored compare stops its entry restoring it', async () => {
    const nine = diffSourcePlan();
    const first = renderService(nine);
    await compareWithFour();
    fireEvent.click(screen.getByRole('link', { name: 'Edit 4PM service' }));
    const entry = readCompareReturn(new URLSearchParams((first.navigate.mock.calls[0][0] as string).split('?')[1]).get('back'))!;
    arriveAt(entry.href, () => renderService(nine));
    await toggles();
    await screen.findByRole('table');
    pressCompare(OTHER('4:00 PM'), false);
    expect(await screen.findByRole('list', { name: 'Service flow' })).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });
});

describe("Back after this service's own column, as a browser runs it (issue 423)", () => {
  /**
   * A browser applies one popstate listener's update before it runs the next. A scripted popstate in
   * jsdom does not, so every listener added from here on is followed by a flush.
   */
  function renderBetweenListeners() {
    const add = window.addEventListener.bind(window);
    const remove = window.removeEventListener.bind(window);
    const flushed = new Map<EventListenerOrEventListenerObject, EventListener>();
    jest.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
      if (type !== 'popstate' || typeof listener !== 'function') return add(type, listener, options);
      const run: EventListener = (event) => act(() => listener(event));
      flushed.set(listener, run);
      add(type, run, options);
    });
    // One function can listen to popstate and to another event: only its popstate listener was wrapped.
    jest
      .spyOn(window, 'removeEventListener')
      .mockImplementation((type, listener, options) => remove(type, (type === 'popstate' && flushed.get(listener)) || listener, options));
  }

  it.each([
    ['its activity time', false, /, open Sermon in 9AM$/, 'Back in compare, 9AM with 4PM, at Sermon.', true],
    ['its Edit icon', true, /^Edit 9AM service$/, 'Back in compare, 9AM with 4PM.', false],
  ])('left by %s: Back restores the focus, the scroll and the mark, announced once, each service read once', async (_by, canEdit, name, said, marked) => {
    renderBetweenListeners();
    const api = diffServiceApi('');
    const loadPlan = jest.spyOn(api, 'loadPlan');
    renderService({ ...diffSourcePlan(), canEdit }, { api });
    await compareWithFour();
    fireEvent.click(screen.getAllByRole('link', { name })[0]);
    expect(await screen.findByRole('list', { name: 'Service flow' })).toBeInTheDocument();

    loadPlan.mockClear();
    jest.mocked(window.scrollTo).mockClear();
    const focus = jest.spyOn(HTMLElement.prototype, 'focus');
    let announced = 0;
    const heard = new WeakMap<Element, string>();
    const observer = new MutationObserver(() => {
      for (const el of screen.queryAllByRole('status')) {
        const text = el.textContent ?? '';
        if (text === said && heard.get(el) !== text) announced += 1;
        heard.set(el, text);
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    act(() => window.history.back());

    await waitFor(() => expect(screen.getAllByRole('link', { name })[0]).toHaveFocus());
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    await waitFor(() => expect(window.scrollTo).toHaveBeenLastCalledWith(0, SCROLLED));
    await waitFor(() => expect(announced).toBe(1));
    const band = document.querySelector('tr.v3-cmp-band[data-here]');
    if (marked) expect(band).toHaveTextContent(/^Sermon\s*You were here/);
    else expect(band).toBeNull();
    expect(loadPlan.mock.calls).toEqual([[FOUR_PM]]);
    observer.disconnect();

    // Forward again is the timeline step: compare closes.
    act(() => window.history.forward());
    expect(await screen.findByRole('list', { name: 'Service flow' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(window.location.search).toMatch(/^\?back=\w+$/);
    expect(loadPlan).toHaveBeenCalledTimes(1);
  });

  it('Back between two compares made on the timeline step keeps compare, reading no service again', async () => {
    renderBetweenListeners();
    const api = diffServiceApi('');
    const loadPlan = jest.spyOn(api, 'loadPlan');
    renderService(diffSourcePlan(), { api });
    await compareWithFour();
    fireEvent.click(screen.getByRole('link', { name: 'Edit 9AM service' }));
    await screen.findByRole('list', { name: 'Service flow' });
    pressCompare(OTHER('4:00 PM'));
    await waitFor(() => expect(window.location.search).toMatch(/back=\w+&view=compare&with=3303$/));
    await screen.findByRole('table');
    pressCompare(OTHER('11:00 AM'));
    await waitFor(() => expect(document.querySelectorAll('thead .v3-cmp-time')).toHaveLength(3));

    loadPlan.mockClear();
    act(() => window.history.back());
    await waitFor(() => expect(document.querySelectorAll('thead .v3-cmp-time')).toHaveLength(2));
    expect(window.location.search).toMatch(/back=\w+&view=compare&with=3303$/);
    expect(loadPlan).not.toHaveBeenCalled();
  });

  it('Back within a compare that was put back changes the services, without restoring it again', async () => {
    renderBetweenListeners();
    const api = diffServiceApi('');
    const loadPlan = jest.spyOn(api, 'loadPlan');
    renderService(diffSourcePlan(), { api });
    await compareWithFour();
    fireEvent.click(screen.getByRole('link', { name: 'Edit 9AM service' }));
    await screen.findByRole('list', { name: 'Service flow' });
    act(() => window.history.back());
    await waitFor(() => expect(screen.getByRole('link', { name: 'Edit 9AM service' })).toHaveFocus());
    pressCompare(OTHER('11:00 AM'));
    await waitFor(() => expect(window.location.search).toContain('with=3303%2C'));
    await waitFor(() => expect(document.querySelectorAll('thead .v3-cmp-time')).toHaveLength(3));

    loadPlan.mockClear();
    jest.mocked(window.scrollTo).mockClear();
    act(() => window.history.back());
    await waitFor(() => expect(document.querySelectorAll('thead .v3-cmp-time')).toHaveLength(2));
    expect(loadPlan).not.toHaveBeenCalled();
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('Back that only closes the editor over compare leaves compare on, on a step this service made', async () => {
    renderBetweenListeners();
    renderService(diffSourcePlan());
    await compareWithFour();
    fireEvent.click(screen.getByRole('link', { name: 'Edit 9AM service' }));
    await screen.findByRole('list', { name: 'Service flow' });
    // Compare again from the timeline step, then the editor over it: its entry is at an address with ?back=.
    pressCompare(OTHER('4:00 PM'));
    await waitFor(() => expect(window.location.search).toMatch(/back=\w+.*view=compare/));
    fireEvent.click((await screen.findAllByRole('link', { name: /, open Sermon in 9AM$/ }))[0]);
    expect(screen.getByText('Editing Sermon')).toBeInTheDocument();

    act(() => window.history.back());
    await waitFor(() => expect(screen.queryByText('Editing Sermon')).not.toBeInTheDocument());
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(comparedServices()).toEqual(['4PM']);
  });

  it('with a service list that cannot be read, Back still puts compare back and adds no history step', async () => {
    renderBetweenListeners();
    const nine = diffSourcePlan();
    const first = renderService(nine);
    await compareWithFour();
    fireEvent.click(screen.getByRole('link', { name: 'Edit 4PM service' }));
    const entry = readCompareReturn(new URLSearchParams((first.navigate.mock.calls[0][0] as string).split('?')[1]).get('back'))!;

    const api = diffServiceApi('');
    const listServices = jest.spyOn(api, 'listServices').mockRejectedValue(new Error('Rock is away'));
    arriveAt(entry.href, () => renderService(nine, { api }));
    await screen.findByRole('table');
    await waitFor(() => expect(listServices).toHaveBeenCalled());
    await act(async () => undefined);
    fireEvent.click(screen.getByRole('link', { name: 'Edit 9AM service' }));
    await screen.findByRole('list', { name: 'Service flow' });

    const push = jest.spyOn(window.history, 'pushState');
    act(() => window.history.back());
    await waitFor(() => expect(screen.getByRole('link', { name: 'Edit 9AM service' })).toHaveFocus());
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(window.location.search).toMatch(/^\?view=compare&with=3303&compare=\w+$/);
    expect(push).not.toHaveBeenCalled();
  });
});

describe("Back keeps today's target when the service was not opened from compare (issue 330)", () => {
  it('opened from Services: Back to Services', async () => {
    window.history.pushState(null, '', '/services/3303');
    renderService(await fourPmPlan());
    expect(back()).toHaveAccessibleName('Back to Services');
    expect(back()).toHaveAttribute('href', '/services');
  });

  it('opened from Home: Back to Home', async () => {
    window.history.pushState(null, '', '/services/3303?from=home');
    renderService(await fourPmPlan(), { backHref: '/' });
    expect(back()).toHaveAccessibleName('Back to Home');
    expect(back()).toHaveAttribute('href', '/');
  });

  it('a remembered entry that is gone (new tab, copied link, ended session) falls back, never leaving the app', async () => {
    window.history.pushState(null, '', '/services/3303?back=gone123');
    renderService(await fourPmPlan());
    expect(back()).toHaveAccessibleName('Back to Services');
    // Session storage that cannot be read is the same.
    cleanup();
    window.sessionStorage.setItem(COMPARE_RETURN_STORE, 'not json');
    renderService(await fourPmPlan());
    expect(back()).toHaveAccessibleName('Back to Services');
  });

  it("an entry remembered for another service does not change this one's Back", async () => {
    const nine = diffSourcePlan();
    const first = renderService(nine);
    await compareWithFour();
    fireEvent.click(screen.getByRole('link', { name: 'Edit 4PM service' }));
    const key = new URLSearchParams((first.navigate.mock.calls[0][0] as string).split('?')[1]).get('back')!;
    cleanup();
    // The same key on a service it was not opened for.
    window.history.pushState(null, '', '/services/3302?back=' + key);
    const result = await diffServiceApi('').loadPlan(3302);
    if (!result.success) throw new Error('fixture');
    renderService(result.plan);
    expect(back()).toHaveAccessibleName('Back to Services');
  });
});

describe('Back to compare on a phone, from a column the table has to scroll to', () => {
  const scrolls = new WeakMap<Element, number>();
  beforeEach(() => {
    window.matchMedia = jest.fn().mockImplementation((query: string) => ({
      matches: query === '(max-width: 599px)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    Object.defineProperty(HTMLElement.prototype, 'scrollLeft', {
      configurable: true,
      get(this: Element) {
        return scrolls.get(this) ?? 0;
      },
      set(this: Element, value: number) {
        scrolls.set(this, value);
      },
    });
    // A 390px box over four 120px columns, the last one out of sight.
    jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const box = this.closest<HTMLElement>('.v3-cmp-xs');
      if (!box || box === this) return { left: 0, right: 390, top: 0, bottom: 0 } as DOMRect;
      const cell = this as HTMLTableCellElement;
      const column = cell.tagName === 'TH' ? cell.cellIndex - 1 : [...(cell.parentElement?.querySelectorAll('td.v3-cmp-at') ?? [])].indexOf(cell);
      const left = column * 120 - box.scrollLeft;
      return { left, right: left + 120, top: 0, bottom: 0 } as DOMRect;
    });
  });
  afterEach(() => {
    delete (window as { matchMedia?: unknown }).matchMedia;
    delete (HTMLElement.prototype as { scrollLeft?: number }).scrollLeft;
  });

  it.each([
    ['an activity time', /, open Sermon in 6:30PM$/, true],
    ['the heading pencil', /^Edit 6:30PM service$/, false],
  ])('left by %s in the last column: Back shows that column, with focus on the control', async (_by, name, marked) => {
    const nine = diffSourcePlan();
    const first = renderService(nine);
    await toggles();
    pressCompare(['11:00 AM', '4:00 PM', '6:30 PM'].map(OTHER));
    await waitFor(() => expect(document.querySelectorAll('thead .v3-cmp-time')).toHaveLength(4));
    await waitFor(() => expect(screen.getAllByRole('link', { name }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole('link', { name })[0]);
    const to = first.navigate.mock.calls[0][0] as string;
    const entry = readCompareReturn(new URLSearchParams(to.split('?')[1]).get('back'))!;

    arriveAt(entry.href, () => renderService(nine));
    await waitFor(() => expect(screen.getAllByRole('link', { name })[0]).toHaveFocus());
    expect(document.querySelector('.v3-cmp-xs')!.scrollLeft).toBe(90);
    expect(document.querySelector('tr.v3-cmp-band[data-here]') !== null).toBe(marked);
  });
});

describe('a compared time tapped while a closed editor is still stepping back (issue 759)', () => {
  const OTHER_TIME = () => screen.getAllByRole('link', { name: /, open Sermon in 4PM$/ })[0];
  const OWN_TIME = () => screen.getAllByRole('link', { name: /, open Sermon in 9AM$/ })[0];
  const marked = () => (window.history.state as Record<string, unknown> | null)?.[OVERLAY_KEY];

  /**
   * history.back() that lands `ms` late. `called` runs in the same task as the real call, and `landed`
   * settles once that step, and whatever waited on it, has run.
   */
  function lateBack(ms: number, called: () => void = () => undefined) {
    const real = window.history.back.bind(window.history);
    let land = () => {};
    const landed = new Promise<void>((resolve) => (land = resolve));
    const spy = jest.spyOn(window.history, 'back').mockImplementation(() => {
      // Added after the module's own listener, so its timer runs after the one that does the waiting work.
      window.addEventListener('popstate', () => setTimeout(land, 0), { once: true });
      if (ms === 0) real();
      else setTimeout(real, ms);
      called();
    });
    return { spy, landed };
  }
  const called = (back: ReturnType<typeof lateBack>) => waitFor(() => expect(back.spy).toHaveBeenCalled());

  /** 9AM compared with 4PM, the editor of 9AM's own Sermon open over it. */
  async function editorOverCompare() {
    const navigate = jest.fn((href: string) => window.history.pushState(null, '', href));
    const utils = renderService(diffSourcePlan(), {
      navigate,
      renderEditor: (_activity, close) => (
        <button type="button" onClick={close}>
          Close editor
        </button>
      ),
    });
    await compareWithFour();
    const compareAt = window.location.search;
    fireEvent.click(OWN_TIME());
    const length = window.history.length;
    return { ...utils, navigate, compareAt, length };
  }
  const close = () => fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));

  /** The other service stayed, directly on the marked compare entry, and one Back returns there. */
  async function expectArrived({ compareAt, length, navigate }: Awaited<ReturnType<typeof editorOverCompare>>) {
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe('/services/3303');
    expect(window.history.length).toBe(length);
    const key = new URLSearchParams(window.location.search).get('back')!;
    act(() => window.history.go(-1));
    await waitFor(() => expect(window.location.search).toBe(compareAt + '&compare=' + key));
    expect(window.location.pathname).toBe('/services/3301');
    expect(marked()).toBeUndefined();
  }

  it.each([60, 300])('waits for a step back that takes %i ms, then opens the other service on the compare entry', async (ms) => {
    const opened = await editorOverCompare();
    const back = lateBack(ms);
    close();
    await called(back);
    fireEvent.click(OTHER_TIME());
    expect(opened.navigate).not.toHaveBeenCalled();
    await act(() => back.landed);
    await expectArrived(opened);
  });

  it('waits for a step back called in the same task as the tap', async () => {
    const opened = await editorOverCompare();
    const back = lateBack(0, () => fireEvent.click(OTHER_TIME()));
    close();
    await called(back);
    await act(() => back.landed);
    await expectArrived(opened);
  });

  it('opens one service when tapped twice while waiting: the later time', async () => {
    const opened = await editorOverCompare();
    const back = lateBack(60);
    close();
    await called(back);
    fireEvent.click(OTHER_TIME());
    fireEvent.click(screen.getByRole('link', { name: 'Edit 4PM service' }));
    await act(() => back.landed);
    expect(opened.navigate).toHaveBeenCalledTimes(1);
    expect(opened.navigate.mock.calls[0][0]).toMatch(/^\/services\/3303\?back=\w+$/);
  });

  it("drops the waiting time when this service's own editor is opened instead, at once", async () => {
    const opened = await editorOverCompare();
    const back = lateBack(60);
    close();
    await called(back);
    fireEvent.click(OTHER_TIME());
    fireEvent.click(OWN_TIME());
    expect(screen.getByRole('button', { name: 'Close editor' })).toBeInTheDocument();
    await act(() => back.landed);
    expect(opened.navigate).not.toHaveBeenCalled();
  });

  it('opens nothing once the workspace has gone', async () => {
    const opened = await editorOverCompare();
    const back = lateBack(60);
    close();
    await called(back);
    fireEvent.click(OTHER_TIME());
    opened.unmount();
    await act(() => back.landed);
    expect(opened.navigate).not.toHaveBeenCalled();
    expect(window.location.search).not.toContain('compare=');
  });
});
