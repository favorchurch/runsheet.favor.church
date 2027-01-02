/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { comparedServices, dayBar, pressCompare } from '@/v3/actions/__fixtures__/compareMenu';
import { FIXTURE_NOW, fixtureServiceApi, sourcePlan } from '@/v3/actions/fixtures/data';
import { diffServiceApi, diffSourcePlan } from '@/v3/actions/fixtures/compareDiff';
import { useCompareSet } from '@/v3/actions/useCompareSet';
import { useState } from 'react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { fixtureActions } from '../fixtures/data';
import { ServiceWorkspace, type ServiceWorkspaceProps } from '../ServiceWorkspace';
import { CarryContext } from '../savedView';
import { StubGrid } from '@/v3/workspace/__fixtures__/stubGrid';

configure({ asyncUtilTimeout: 5000 });

// The workspace keeps its view in the address (issue 336): one test's compare must not open the next.
beforeEach(() => window.history.replaceState(null, '', '/'));

const HEADING = { title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', campus: 'Manila' };
const ELEVEN = 'MNL Sunday Service · 11:00 AM · today';

/** The workspace with the same compare set the real route hands it (ServiceActionsHost). */
function Workspace({ plan, ...props }: Partial<ServiceWorkspaceProps> & { plan: ServicePlan }) {
  const compare = useCompareSet({ plan, api: fixtureServiceApi(), now: FIXTURE_NOW, offline: false });
  return <ServiceWorkspace {...HEADING} offline={false} {...props} plan={plan} compare={compare} />;
}

function setup(over: Partial<ServiceWorkspaceProps> = {}, canEdit = true) {
  const plan = sourcePlan(canEdit);
  const onLayoutChange = jest.fn();
  const utils = render(
    <Workspace
      plan={plan}
      actions={canEdit ? fixtureActions(plan) : undefined}
      renderBulk={() => <StubGrid />}
      onLayoutChange={onLayoutChange}
      layout="timeline"
      {...over}
    />,
  );
  return { ...utils, onLayoutChange };
}

const toggles = dayBar;
const layoutIcons = () => within(screen.getByRole('group', { name: 'View' })).getAllByRole('button');

describe('compare in the workspace (issue 303, Rico compare R4)', () => {
  it('scrolls a read-first planner to the activity instead of the saved reading anchor without opening an editor', () => {
    const plan = sourcePlan(true);
    const scroll = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const restore = jest.fn();
    window.scrollBy = restore;
    const carry = { read: null, taken: { channelId: plan.channelId, expanded: [], disclosures: [], view: 'all' as const, anchor: { id: plan.activities[0].id, top: 100 } } };
    const live = { phase: 'running', readFirst: true, editing: false, setEditing: () => undefined, clock: null, schedule: { dateKey: '2026-12-13', timeZone: 'Asia/Manila', campusName: 'Manila' } } as unknown as ServiceWorkspaceProps['live'];
    render(<CarryContext.Provider value={carry}><Workspace plan={plan} actions={fixtureActions(plan)} live={live} focusActivityId={plan.activities[1].id} renderEditor={() => <aside aria-label="Edit activity" />} /></CarryContext.Provider>);
    expect(scroll).toHaveBeenCalled();
    expect(restore).not.toHaveBeenCalled();
    expect(screen.queryByRole('complementary', { name: 'Edit activity' })).not.toBeInTheDocument();
    scroll.mockRestore();
  });

  it('keeps the saved reading place when the focused activity has gone since its link was made', () => {
    const plan = sourcePlan(true);
    const restore = jest.fn();
    window.scrollBy = restore;
    const carry = { read: null, taken: { channelId: plan.channelId, expanded: [], disclosures: [], view: 'all' as const, anchor: { id: plan.activities[0].id, top: 100 } } };
    render(<CarryContext.Provider value={carry}><Workspace plan={plan} actions={fixtureActions(plan)} focusActivityId={999999} /></CarryContext.Provider>);
    expect(restore).toHaveBeenCalledWith(0, -100);
  });

  it('puts the same-day toggles in the second bar of Cards; a toggle shows the whole run as one table in place of the timeline', async () => {
    setup();
    const group = await toggles();
    await waitFor(() => expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['11AM', '4PM']));
    expect(group).toHaveTextContent(/^9AM with/);
    expect(screen.queryByRole('navigation', { name: 'Services of this day' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Compare' })).not.toBeInTheDocument();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'Compare' })).not.toBeInTheDocument();
    expect(layoutIcons().map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false']);

    fireEvent.click(within(group).getByRole('button', { name: 'Compare with ' + ELEVEN }));
    await waitFor(() => expect(document.querySelector('.v3-cmp-strip')).toHaveTextContent('3 of 13 activities differ from 9AM'));
    expect(screen.queryByRole('list', { name: 'Service flow' })).not.toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(table.querySelectorAll('tr.v3-cmp-band')).toHaveLength(13);
    expect(screen.queryByRole('switch', { name: 'Differences only' })).not.toBeInTheDocument();
    expect(document.querySelectorAll('del')).toHaveLength(0);
    // Neither layout is pressed while comparing; the header stays.
    expect(layoutIcons().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sunday Service');
  });

  it('offers Compare to a planner during a running service, with no read-first in the way (Rico, 2026-12-20)', async () => {
    const live = {
      phase: 'running',
      readFirst: false,
      editing: true,
      setEditing: () => undefined,
      clock: null,
      schedule: { dateKey: '2026-12-13', timeZone: 'Asia/Manila', campusName: 'Manila' },
    } as unknown as ServiceWorkspaceProps['live'];
    setup({ live });
    await toggles();
    expect(screen.queryByText('Editing is off during the service')).not.toBeInTheDocument();
    pressCompare(ELEVEN);
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
  });

  it('takes the table tools and their Undo keys away while compare hides the Bulk edit grid (review of #399)', async () => {
    setup({ layout: 'bulk' });
    expect(screen.getByRole('group', { name: 'Table tools' })).toBeInTheDocument();
    await toggles();
    pressCompare(ELEVEN);
    await screen.findByRole('table');
    expect(screen.queryByRole('group', { name: 'Table tools' })).not.toBeInTheDocument();
  });

  it('keeps the focus on a tab as the header moves out of the table into compare (issue 520)', async () => {
    setup({ layout: 'bulk' });
    await toggles();
    const open = () => screen.getByRole('link', { name: '9AM' });
    pressCompare(ELEVEN);
    await screen.findByRole('table');
    act(() => open().focus());
    fireEvent.click(open());
    expect(screen.getByText('grid')).toBeInTheDocument();
    expect(open()).toHaveFocus();
  });

  it('has the tabs in the Table and the toggles in Cards after every switch, also with compare open (Rico, 31 Dec)', async () => {
    function Switching() {
      const [plan] = useState(() => sourcePlan(true));
      const [layout, setLayout] = useState<'timeline' | 'bulk'>('timeline');
      return <Workspace plan={plan} actions={fixtureActions(plan)} moreItems={[{ id: 'pdf', label: 'Export PDF' }]} renderBulk={() => <StubGrid />} layout={layout} onLayoutChange={setLayout} />;
    }
    render(<Switching />);
    const inCards = () => {
      expect(screen.getByRole('group', { name: 'Services on the same day' })).toHaveTextContent('9AM with11AM4PM');
      expect(screen.queryByRole('navigation', { name: 'Services of this day' })).not.toBeInTheDocument();
    };
    const inTable = () => {
      expect(within(screen.getByRole('navigation', { name: 'Services of this day' })).getAllByRole('link').map((tab) => tab.textContent)).toEqual(['9AM', '11AM', '4PM']);
      expect(screen.queryByRole('group', { name: 'Services on the same day' })).not.toBeInTheDocument();
    };
    const view = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    await toggles();
    inCards();
    view('Table');
    inTable();
    view('Cards');
    inCards();
    pressCompare(ELEVEN);
    await screen.findByRole('table');
    inCards();
    expect(comparedServices()).toEqual(['11AM']);
    view('Table');
    inTable();
    expect(screen.getByText('grid')).toBeInTheDocument();
    // Back to that Compare: its Cards control is back with it.
    act(() => window.history.back());
    await screen.findByRole('table');
    inCards();
    expect(comparedServices()).toEqual(['11AM']);
    view('Table');
    inTable();
    // Compare opened from the Table keeps the tabs; the open one goes back to the Table.
    pressCompare(ELEVEN);
    await screen.findByRole('table');
    inTable();
    view('Cards');
    expect(await screen.findByRole('list', { name: 'Service flow' })).toBeInTheDocument();
    inCards();
  });

  it('leaves compare from the toggle itself, from Timeline, and from Bulk edit', async () => {
    const { onLayoutChange } = setup();
    await toggles();
    pressCompare(ELEVEN);
    await screen.findByRole('table');
    pressCompare(ELEVEN, false);
    expect(await screen.findByRole('list', { name: 'Service flow' })).toBeInTheDocument();

    pressCompare(ELEVEN);
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
    expect(onLayoutChange).toHaveBeenLastCalledWith('timeline');
    expect(await screen.findByRole('list', { name: 'Service flow' })).toBeInTheDocument();

    pressCompare(ELEVEN);
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(onLayoutChange).toHaveBeenLastCalledWith('bulk');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('gives view-only people the toggles too, beside Timeline and Table', async () => {
    setup({}, false);
    const group = await toggles();
    fireEvent.click(await within(group).findByRole('button', { name: 'Compare with ' + ELEVEN }));
    await screen.findByRole('table');
    expect(layoutIcons().map((b) => b.textContent)).toEqual(['Cards', 'Table']);
  });
});

describe('compare with more than two services a day, and opening a compared service (Rico compare R5)', () => {
  const OTHER = (time: string) => 'MNL Sunday Service · ' + time + ' · today';

  function DiffWorkspace(props: Partial<ServiceWorkspaceProps> & { plan: ServicePlan }) {
    const compare = useCompareSet({ plan: props.plan, api: diffServiceApi(''), now: FIXTURE_NOW, offline: false });
    return <ServiceWorkspace {...HEADING} offline={false} {...props} compare={compare} />;
  }

  function diffSetup(over: Partial<ServiceWorkspaceProps> = {}, canEdit = true) {
    const plan = { ...diffSourcePlan(), canEdit };
    const navigate = jest.fn();
    const flushSaves = jest.fn();
    const utils = render(
      <DiffWorkspace
        plan={plan}
        actions={canEdit ? fixtureActions(plan) : undefined}
        renderEditor={canEdit ? (activity) => <p>Editing {activity.titleText}</p> : undefined}
        navigate={navigate}
        flushSaves={flushSaves}
        {...over}
      />,
    );
    return { ...utils, plan, navigate, flushSaves };
  }

  async function compareAll() {
    const group = await toggles();
    await waitFor(() => expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['11AM', '4PM', '6:30PM']));
    pressCompare(['11:00 AM', '4:00 PM', '6:30 PM'].map(OTHER));
    await waitFor(() => expect(document.querySelector('.v3-cmp-strip')).toHaveTextContent('10 of 22 activities differ from 9AM'));
    return group;
  }

  beforeEach(() => {
    jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/services/3301');
  });
  afterEach(() => jest.restoreAllMocks());

  it('compares three other services at once, a column each, every toggle pressed', async () => {
    diffSetup();
    await compareAll();
    expect(comparedServices()).toEqual(['11AM', '4PM', '6:30PM']);
    expect(within(screen.getByRole('table').querySelector('thead')!).getAllByRole('columnheader')).toHaveLength(5);
    // Turning one off keeps the other two.
    pressCompare(OTHER('4:00 PM'), false);
    expect(within(screen.getByRole('table').querySelector('thead')!).getAllByRole('columnheader')).toHaveLength(4);
  });

  it('opens a compared service in the app from its Edit icon, after sending unsaved values', async () => {
    const { navigate, flushSaves } = diffSetup();
    await compareAll();
    fireEvent.click(screen.getByRole('link', { name: 'Edit 4PM service' }));
    expect(flushSaves).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(expect.stringMatching(/^\/services\/3303\?back=\w+$/));
    expect(flushSaves.mock.invocationCallOrder[0]).toBeLessThan(navigate.mock.invocationCallOrder[0]);
  });

  it("opens a compared service at an activity from that activity's start time", async () => {
    const { navigate } = diffSetup();
    await compareAll();
    const time = screen.getAllByRole('link', { name: /, open Sermon in 6:30PM$/ })[0];
    fireEvent.click(time);
    expect(time.getAttribute('href')).toMatch(/^\/services\/3304\?activity=\d+$/);
    expect(navigate).toHaveBeenCalledWith(expect.stringMatching(new RegExp('^' + time.getAttribute('href')!.replace('?', '\\?') + '&back=\\w+$')));
  });

  it("opens the activity's editor over compare from this service's own time; Close returns to the same table (issue 342)", async () => {
    const { navigate } = diffSetup({
      renderEditor: (activity, close) => (
        <div>
          <p>Editing {activity.titleText}</p>
          <button type="button" onClick={close}>
            Close editor
          </button>
        </div>
      ),
    });
    await compareAll();
    const table = screen.getByRole('table');
    const time = screen.getAllByRole('link', { name: /, open Sermon in 9AM$/ })[0];
    time.focus();
    fireEvent.click(time);
    expect(navigate).not.toHaveBeenCalled();
    expect(await screen.findByText('Editing Sermon')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Edit activity' })).toHaveClass('v3-ws-cmp-ed');
    // Compare stays on screen under the editor, the same table node: nothing behind it remounted.
    expect(screen.getByRole('table')).toBe(table);
    expect(screen.queryByRole('list', { name: 'Service flow' })).not.toBeInTheDocument();
    expect(window.scrollTo).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));
    expect(screen.queryByText('Editing Sermon')).not.toBeInTheDocument();
    expect(screen.getByRole('table')).toBe(table);
    expect(screen.queryByRole('list', { name: 'Service flow' })).not.toBeInTheDocument();
    expect(time).toHaveFocus();
  });

  it("closes the editor opened over compare with the phone's Back, sending nothing; compare stays (issue 342 F3)", async () => {
    const { flushSaves } = diffSetup();
    await compareAll();
    const table = screen.getByRole('table');
    fireEvent.click(screen.getAllByRole('link', { name: /, open Sermon in 9AM$/ })[0]);
    expect(await screen.findByText('Editing Sermon')).toBeInTheDocument();
    await act(async () => {
      window.history.back();
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
    expect(screen.queryByText('Editing Sermon')).not.toBeInTheDocument();
    // Nothing is sent without a press of Save (runsheet 542).
    expect(flushSaves).not.toHaveBeenCalled();
    expect(screen.getByRole('table')).toBe(table);
    expect(screen.queryByRole('list', { name: 'Service flow' })).not.toBeInTheDocument();
  });

  it('closes an editor opened over compare when compare is turned off, so it never reopens over the timeline (issue 342)', async () => {
    diffSetup();
    await compareAll();
    fireEvent.click(screen.getAllByRole('link', { name: /, open Sermon in 9AM$/ })[0]);
    expect(await screen.findByText('Editing Sermon')).toBeInTheDocument();
    pressCompare(['11:00 AM', '4:00 PM', '6:30 PM'].map(OTHER), false);
    expect(await screen.findByRole('list', { name: 'Service flow' })).toBeInTheDocument();
    expect(screen.queryByText('Editing Sermon')).not.toBeInTheDocument();
  });

  it('keeps the timeline when compare is turned off with the editor open: its close does not step back over the view change (review of #376)', async () => {
    window.history.replaceState(null, '', '/services/1');
    diffSetup();
    await compareAll();
    expect(window.location.search).toContain('view=compare');
    fireEvent.click(screen.getAllByRole('link', { name: /, open Sermon in 9AM$/ })[0]);
    expect(await screen.findByText('Editing Sermon')).toBeInTheDocument();
    pressCompare(['11:00 AM', '4:00 PM', '6:30 PM'].map(OTHER), false);
    expect(await screen.findByRole('list', { name: 'Service flow' })).toBeInTheDocument();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(window.location.search).not.toContain('view=compare');
    expect(screen.getByRole('list', { name: 'Service flow' })).toBeInTheDocument();
  });

  it("leaves compare at the activity from this service's own time for a view-only person", async () => {
    const { navigate } = diffSetup({}, false);
    await compareAll();
    fireEvent.click(screen.getAllByRole('link', { name: /, open Sermon in 9AM$/ })[0]);
    expect(navigate).not.toHaveBeenCalled();
    expect(await screen.findByRole('list', { name: 'Service flow' })).toBeInTheDocument();
    expect(window.scrollTo).toHaveBeenCalled();
  });

  it('opens at the linked activity with its editor for a planner (?activity=)', () => {
    const plan = diffSourcePlan();
    const sermon = plan.activities.find((a) => a.titleText === 'Sermon')!;
    diffSetup({ focusActivityId: sermon.id });
    expect(screen.getByText('Editing Sermon')).toBeInTheDocument();
    expect(window.scrollTo).toHaveBeenCalled();
  });

  it('only scrolls to the linked activity for a planner reading a running service', () => {
    const plan = diffSourcePlan();
    const sermon = plan.activities.find((a) => a.titleText === 'Sermon')!;
    const live = {
      phase: 'running',
      readFirst: true,
      clock: null,
      schedule: { dateKey: '2026-12-13', timeZone: 'Asia/Manila', campusName: 'Manila' },
    } as unknown as ServiceWorkspaceProps['live'];
    diffSetup({ focusActivityId: sermon.id, live });
    expect(screen.queryByText('Editing Sermon')).not.toBeInTheDocument();
    expect(window.scrollTo).toHaveBeenCalled();
  });

  it('only scrolls to the linked activity for a view-only person', () => {
    const plan = diffSourcePlan();
    const sermon = plan.activities.find((a) => a.titleText === 'Sermon')!;
    diffSetup({ focusActivityId: sermon.id }, false);
    expect(screen.queryByText(/^Editing/)).not.toBeInTheDocument();
    expect(window.scrollTo).toHaveBeenCalled();
  });
});
