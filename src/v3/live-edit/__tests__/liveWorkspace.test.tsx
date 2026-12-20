/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, within } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import { useMemo, useState } from 'react';
import { readCampusClock, type CampusClock } from '@/lib/runsheetLiveProgress';
import { ServiceActionsHost } from '@/v3/actions/ServiceActions';
import { FIXTURE_NOW, fixtureServiceApi } from '@/v3/actions/fixtures/data';
import { VersionHistory } from '@/v3/history/VersionHistory';
import { fixtureHistoryClient } from '@/v3/history/fixtures/data';
import type { MenuItem } from '@/v3/ui';
import { ACT, FIXTURE_SONGS, fixtureActions, fixtureChanges, fixturePlan } from '@/v3/workspace/fixtures/data';
import { ServiceWorkspace, type ServiceWorkspaceProps, type TodayChoice, type WorkspaceLayout } from '@/v3/workspace/ServiceWorkspace';
import type { WorkspaceActions } from '@/v3/workspace/types';
import type { PendingWork } from '../finishMessage';
import { serviceWindow, type ServiceSchedule } from '../lifecycle';
import { useLiveService } from '../useLiveService';

// Async waits get headroom for a loaded machine; the default 1s flaked under heavy parallel load.
configure({ asyncUtilTimeout: 5000 });

/*
 * Revision 6 journeys (prototype journey.mjs) on the workspace: J1 to J9, J15 and J17 to J21 where
 * they touch the workspace, the picker, entry, read-first, Edit, Finish editing, revisit reset and
 * no carry-over between services. Fixture clock: Sunday 13 December 2026, Manila.
 */

const TODAY = '2026-12-13';
const MANILA: ServiceSchedule = { dateKey: TODAY, timeZone: 'Asia/Manila', campusName: 'Manila' };
const at = (hour: number, minute: number): CampusClock => ({ dateKey: TODAY, minutes: hour * 60 + minute });
const DURING = at(9, 47);

const CHOICES: TodayChoice[] = [
  { id: 2291, title: 'Sunday Service', time: '9:00 AM', window: { start: 480, end: 646 } },
  { id: 2292, title: 'Sunday Service', time: '11:00 AM', window: { start: 600, end: 766 } },
  { id: 2293, title: 'Sunday Service', time: '4:00 PM', window: { start: 900, end: 1066 } },
];

/** First activity of each fixture service: 8:00, 10:00 and 3:00 PM. */
const START: Record<number, number> = { 2291: 480, 2292: 600, 2293: 900 };

interface HarnessProps {
  canEdit?: boolean;
  serviceId?: number;
  schedule?: ServiceSchedule;
  clock?: CampusClock;
  frozen?: boolean;
  initialEditing?: boolean;
  layout?: WorkspaceLayout;
  pending?: PendingWork;
  entry?: 'tab' | 'link';
  onPick?: (id: number) => void;
  withMenu?: boolean;
  narrow?: boolean;
  extra?: Partial<ServiceWorkspaceProps>;
}

function Harness({
  canEdit = true,
  serviceId = 2291,
  schedule = MANILA,
  clock = DURING,
  frozen = true,
  initialEditing,
  layout: initialLayout = 'timeline',
  pending,
  entry = 'tab',
  onPick,
  withMenu = false,
  extra,
}: HarnessProps) {
  const plan = useMemo(() => ({ ...fixturePlan({ canEdit, startMinutes: START[serviceId] ?? 480 }), channelId: serviceId }), [canEdit, serviceId]);
  const actions = useMemo(() => (canEdit ? fixtureActions(plan) : undefined), [canEdit, plan]);
  const [layout, setLayout] = useState<WorkspaceLayout>(initialLayout);
  const [historyOpen, setHistoryOpen] = useState(false);
  const live = useLiveService({
    serviceId,
    canEdit,
    schedule,
    window: serviceWindow(plan.activities, plan.serviceStartMinutes),
    clock,
    frozenClock: frozen,
    initialEditing,
  });
  const historyItems: MenuItem[] = [{ id: 'history', label: 'Version history', onSelect: () => setHistoryOpen(true) }];
  const workspace = (moreItems?: MenuItem[]) => (
    <ServiceWorkspace
      plan={plan}
      title="Sunday Service"
      time="9:00 AM"
      date="Sun 13 Dec"
      sub="Manila · Main Auditorium"
      songs={FIXTURE_SONGS}
      offline={false}
      actions={actions}
      live={live}
      entry={entry}
      services={CHOICES}
      onPickService={onPick ?? (() => undefined)}
      layout={layout}
      onLayoutChange={setLayout}
      renderBulk={() => <table aria-label="Bulk edit grid" />}
      renderEditor={(activity, close) => (
        <div>
          <p>Editing {activity.titleText}</p>
          <button type="button" onClick={close}>
            Close editor
          </button>
        </div>
      )}
      presence={<span>PR HL</span>}
      pending={pending}
      changes={fixtureChanges()}
      moreItems={moreItems}
      {...extra}
    />
  );
  if (!withMenu) return workspace();
  return (
    <>
      <ServiceActionsHost
        plan={plan}
        api={fixtureServiceApi()}
        now={FIXTURE_NOW}
        offline={false}
        navigate={() => undefined}
        extraItems={canEdit ? historyItems : undefined}
        readFirst={live.readFirst}
        onAccount={entry === 'tab' ? () => undefined : undefined}
      >
        {(parts) => workspace(parts.moreItems)}
      </ServiceActionsHost>
      <VersionHistory open={historyOpen} onClose={() => setHistoryOpen(false)} plan={plan} client={fixtureHistoryClient()} readFirst={live.readFirst} />
    </>
  );
}

let scrollTo: jest.SpyInstance;
beforeEach(() => {
  scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  jest.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  delete (window as { matchMedia?: unknown }).matchMedia;
});

function mockNarrow() {
  window.matchMedia = ((query: string) => ({
    matches: query === '(max-width: 899px)',
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

const flow = () => screen.getByRole('list', { name: 'Service flow' });
const rowButton = (title: string) => within(flow()).getByRole('button', { name: new RegExp(`^\\d{1,2}:\\d{2} [AP]M \\d+ min ${title}`) });
const editButton = () => screen.getByRole('button', { name: 'Edit' });
const finishButton = () => screen.getByRole('button', { name: 'Finish editing and return to reading' });
const announcer = () => screen.getAllByRole('status').find((el) => el.classList.contains('v3-vh'))!;
const menuLabels = () => within(screen.getByRole('menu')).getAllByRole('menuitem').map((item) => item.textContent);

/** A planner editing a running service: the bar is in its live-edit state, with Finish editing and no reading row. */
function expectLiveEditing() {
  expect(document.querySelector('.v3-wsbar')).toHaveAttribute('data-state', 'live-edit');
  expect(finishButton()).toBeInTheDocument();
  expect(screen.queryByText('Editing is off during the service')).not.toBeInTheDocument();
  expect(document.querySelector('.v3-ws-reading')).toBeNull();
  expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument();
}

function expectReadFirst() {
  expect(screen.getByText('Editing is off during the service')).toBeInTheDocument();
  expect(editButton()).toBeInTheDocument();
  expect(screen.queryByRole('group', { name: 'Workspace layout' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
  expect(screen.queryByRole('table', { name: 'Bulk edit grid' })).not.toBeInTheDocument();
}

describe('campus time line across the service day', () => {
  it('shows above the first activity without an earlier-activities claim', () => {
    render(<Harness clock={at(7, 15)} />);
    const line = screen.getByText('7:15 AM Manila time.');
    expect(flow().firstElementChild).toBe(line.closest('li'));
    expect(scrollTo).not.toHaveBeenCalled();
    expect(screen.queryByText(/Activities above were planned for earlier/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Earlier/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Live')).not.toBeInTheDocument();
  });

  it('uses each campus date and clock, including midnight and the planned-end boundary', () => {
    const instant = new Date('2026-12-12T15:59:00Z');
    const manila = readCampusClock(instant, 'Asia/Manila');
    const brisbane = readCampusClock(instant, 'Australia/Brisbane');
    const { rerender } = render(<Harness clock={manila} />);
    expect(screen.queryByText(/Manila time\./)).not.toBeInTheDocument();
    rerender(<Harness key="brisbane" schedule={{ ...MANILA, timeZone: 'Australia/Brisbane', campusName: 'Brisbane' }} clock={brisbane} />);
    expect(screen.getByText('1:59 AM Brisbane time.')).toBeInTheDocument();
    rerender(<Harness key="before-end" clock={at(10, 45)} />);
    expect(screen.getByText(/10:45 AM Manila time\./)).toBeInTheDocument();
    rerender(<Harness key="end" clock={at(10, 46)} />);
    expect(screen.queryByText(/Manila time\./)).not.toBeInTheDocument();
    rerender(<Harness key="later" clock={{ dateKey: '2026-12-14', minutes: 0 }} />);
    expect(screen.queryByText(/Manila time\./)).not.toBeInTheDocument();
  });

  it('hides the line for templates and empty runsheets', () => {
    const { rerender } = render(<Harness schedule={{ ...MANILA, dateKey: null, template: true }} />);
    expect(screen.queryByText(/Manila time\./)).not.toBeInTheDocument();
    const plan = { ...fixturePlan({ canEdit: true }), activities: [] };
    rerender(<Harness key="empty" clock={at(7, 15)} extra={{ plan }} />);
    expect(screen.queryByText(/Manila time\./)).not.toBeInTheDocument();
  });
});

describe('J1 a planner on a running service', () => {
  it('opens with editing on (Rico, 2026-12-20: planners edit during the service), with the live context shown', () => {
    render(<Harness />);
    expectLiveEditing();
    expect(screen.getByRole('group', { name: 'Workspace layout' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.getByText('9:47 AM Manila time. Activities above were planned for earlier.')).toBeInTheDocument();
  });

  it('reading (after Finish editing) gives a planner no edit controls, no layout switch and no route into the grid, with the live context shown', () => {
    render(<Harness initialEditing={false} />);
    expectReadFirst();
    fireEvent.click(rowButton('Sermon'));
    expect(screen.queryByRole('button', { name: 'Add below' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More actions for Sermon' })).not.toBeInTheDocument();
    expect(screen.getByText('Live')).toBeInTheDocument();
    const line = screen.getByText('9:47 AM Manila time. Activities above were planned for earlier.').closest('li')!;
    expect(line.previousElementSibling).toHaveClass('v3-act-past');
    expect(line.nextElementSibling).toBe(rowButton('Sermon').closest('li'));
    expect(screen.getByRole('button', { name: /^Earlier/ })).toHaveTextContent('Earlier · 10 activities, 8:00 AM to 9:44 AM');
    // Key roles are plain text while reading.
    expect(screen.queryByRole('button', { name: /Service Director: .*Change/ })).not.toBeInTheDocument();
  });

  it('opens at the campus time line, once, with nothing marked current or done', () => {
    render(<Harness />);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('.v3-act-past')).toHaveLength(10);
    expect(rowButton('Sermon').closest('li')).not.toHaveClass('v3-act-past');
    expect(rowButton('Sermon').closest('li')).not.toHaveClass('v3-act-quiet');
    expect(document.querySelector('[aria-current]')).toBeNull();
    expect(screen.queryByText(/done|now playing|current/i)).not.toBeInTheDocument();
  });

  it('keeps the date in the sub line but lets it step aside on narrow widths while running', () => {
    render(<Harness />);
    const sub = document.querySelector('.v3-ws-sub')!;
    expect(sub).toHaveTextContent('Live · 9:00 AM · Sun 13 Dec · Manila · Main Auditorium');
    expect(within(sub as HTMLElement).getByText(/Sun 13 Dec/)).toHaveClass('v3-ws-date-live');
  });

  it('folds and shows the Earlier band', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /^Earlier/ }));
    expect(screen.getByRole('button', { name: /^Earlier/ })).toHaveAttribute('aria-expanded', 'false');
    expect(document.querySelectorAll('.v3-act-past')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /^Earlier/ }));
    expect(document.querySelectorAll('.v3-act-past')).toHaveLength(10);
  });
});

describe('J2 Edit', () => {
  it('is one tap with no dialog: the controls appear, the live context stays, focus moves to Finish editing', () => {
    render(<Harness initialEditing={false} />);
    fireEvent.click(rowButton('Sermon'));
    editButton().focus();
    fireEvent.click(editButton());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(finishButton()).toHaveFocus();
    expect(screen.getByRole('group', { name: 'Workspace layout' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add below' })).toBeInTheDocument();
    expect(screen.getByText('9:47 AM Manila time. Activities above were planned for earlier.')).toBeInTheDocument();
    expect(document.querySelectorAll('.v3-act-past')).toHaveLength(10);
    expect(rowButton('Sermon')).toHaveAttribute('aria-expanded', 'true');
    expect(announcer()).toHaveTextContent('Editing is on.');
    // The reading position is not moved: only the opening scroll happened.
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('keeps the reader on the activity they were reading when the controls appear above it', () => {
    // Sermon is read 300px down; once editing is on, the controls above push it 40px lower.
    jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const sermon = this.tagName === 'LI' && this.querySelector('.v3-act-title')?.textContent === 'Sermon';
      const top = sermon ? (document.querySelector('.v3-wsbar-done') ? 340 : 300) : -1000;
      return { x: 0, y: top, top, left: 0, right: 0, width: 0, height: 50, bottom: top + 50, toJSON: () => ({}) } as DOMRect;
    });
    render(<Harness initialEditing={false} />);
    const scrollBy = jest.mocked(window.scrollBy);
    scrollBy.mockClear();
    fireEvent.click(editButton());
    expect(scrollBy).toHaveBeenCalledWith(0, 40);
    scrollBy.mockClear();
    fireEvent.click(finishButton());
    expect(scrollBy).toHaveBeenCalledWith(0, -40);
  });
});

describe('J3 editing held across views, layouts and the editor', () => {
  it('stays on through Bulk edit, back to Timeline, a team view and the activity editor', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Bulk edit' }));
    expect(screen.getByRole('table', { name: 'Bulk edit grid' })).toBeInTheDocument();
    expect(finishButton()).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Timeline' }));
    expect(finishButton()).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View: All' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Audio' }));
    expect(finishButton()).toBeInTheDocument();
    fireEvent.click(rowButton('Sermon'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByText('Editing Sermon')).toBeInTheDocument();
    expect(finishButton()).toBeInTheDocument();
  });
});

describe('J4 Finish editing', () => {
  it('returns to reading with the toast, announces it, closes the editor and leaves Bulk edit, discarding nothing', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Bulk edit' }));
    fireEvent.click(finishButton());
    expectReadFirst();
    expect(editButton()).toHaveFocus();
    expect(screen.getByText('Editing is off. Your changes are saved.')).toBeInTheDocument();
    expect(announcer()).toHaveTextContent('Editing is off.');
    expect(screen.getByRole('list', { name: 'Service flow' })).toBeInTheDocument();
  });

  it('closes an open activity editor', () => {
    render(<Harness />);
    fireEvent.click(rowButton('Sermon'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByText('Editing Sermon')).toBeInTheDocument();
    fireEvent.click(finishButton());
    expect(screen.queryByText('Editing Sermon')).not.toBeInTheDocument();
  });

  it('J15: says how many changes are still on this device when offline', () => {
    render(<Harness pending={{ kind: 'offline', count: 3 }} />);
    fireEvent.click(finishButton());
    expect(screen.getByText('Editing is off. 3 changes are saved on this device and will sync when you reconnect.')).toBeInTheDocument();
  });
});

describe('J5 and J6: Finish editing never outlives the visit or the service', () => {
  it('J5: leaving the workspace after Finish editing and coming back starts with editing on again', () => {
    const { unmount } = render(<Harness />);
    fireEvent.click(finishButton());
    expectReadFirst();
    unmount();
    render(<Harness />);
    expectLiveEditing();
  });

  it('J6: another service does not inherit reading, and coming back to the running one starts with editing on', () => {
    const { rerender } = render(<Harness />);
    fireEvent.click(finishButton());
    expectReadFirst();
    // The 11:00 AM service has not started: planners edit it without the gate.
    rerender(<Harness serviceId={2292} />);
    expect(screen.queryByText('Editing is off during the service')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument();
    rerender(<Harness serviceId={2291} />);
    expectLiveEditing();
  });

  it('J6: after Finish editing, switching to another running service starts it with editing on', () => {
    const { rerender } = render(<Harness />);
    fireEvent.click(finishButton());
    expectReadFirst();
    rerender(<Harness serviceId={2299} />);
    expectLiveEditing();
  });

  it('R9: a service that starts while its planner is editing does not interrupt them', () => {
    // 7:59:30 AM Manila: the 9:00 AM service's first activity starts at 8:00.
    jest.useFakeTimers({ now: new Date('2026-12-12T23:59:30Z') });
    render(<Harness clock={{ dateKey: TODAY, minutes: 479.5 }} frozen={false} />);
    expect(screen.getByRole('group', { name: 'Workspace layout' })).toBeInTheDocument();
    expect(screen.queryByText('Live')).not.toBeInTheDocument();
    act(() => {
      jest.advanceTimersByTime(40_000);
    });
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(finishButton()).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Workspace layout' })).toBeInTheDocument();
    fireEvent.click(finishButton());
    expectReadFirst();
  });
});

describe('J7 and J8: no bypass', () => {
  it('J7: a Bulk edit layout or an open activity cannot bypass read-first', () => {
    render(<Harness initialEditing={false} layout="bulk" extra={{ initialEditingId: ACT.sermon }} />);
    expectReadFirst();
    expect(screen.queryByText('Editing Sermon')).not.toBeInTheDocument();
  });

  it('J8: a volunteer gets no bar and no edit controls, even with editing, bulk and the editor forced on', () => {
    render(<Harness canEdit={false} initialEditing layout="bulk" extra={{ initialEditingId: ACT.sermon }} />);
    // #305: the only bar a viewer gets is the Timeline / Table switch, and the table is read-only.
    expect(document.querySelector('.v3-wsbar')).toHaveAttribute('data-state', 'view');
    expect(document.querySelectorAll('.v3-bk-grid input, .v3-bk-grid [contenteditable="true"], .v3-bk-grid [role="textbox"]')).toHaveLength(0);
    fireEvent.click(within(screen.getByRole('group', { name: 'Workspace layout' })).getByRole('button', { name: /Timeline/ }));
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByText('Editing is off during the service')).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Bulk edit grid' })).not.toBeInTheDocument();
    expect(screen.queryByText('Editing Sermon')).not.toBeInTheDocument();
    fireEvent.click(rowButton('Sermon'));
    expect(screen.queryByRole('button', { name: 'Add below' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
    // The live context is still shown.
    expect(screen.getByText('Live')).toBeInTheDocument();
  });

  it('J8: a view-only person with actions but no edit right gets no bar on an upcoming service either', () => {
    render(<Harness canEdit={false} clock={at(7, 15)} />);
    // #305: only the Timeline / Table switch, no Edit.
    expect(document.querySelector('.v3-wsbar')).toHaveAttribute('data-state', 'view');
    expect(screen.queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument();
  });
});

describe('bulk edit gate after the T14 restack', () => {
  const BEFORE = at(7, 15); // the 9:00 AM service has not started: no read-first
  const emptyPlan = (canEdit: boolean) => ({ ...fixturePlan({ canEdit, startMinutes: 480 }), channelId: 2291, activities: [] });

  it('J8: a viewer on an empty runsheet asked for Bulk edit gets the empty state, no grid', () => {
    render(<Harness canEdit={false} layout="bulk" extra={{ plan: emptyPlan(false) }} />);
    expect(screen.getByText('Nothing has been added to this runsheet yet.')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Bulk edit grid' })).not.toBeInTheDocument();
  });

  it('J7: reading first, an empty runsheet asked for Bulk edit shows no grid until Edit', () => {
    render(<Harness initialEditing={false} layout="bulk" extra={{ plan: emptyPlan(true) }} />);
    expect(screen.getByText('Turn on Edit to add the first activity.')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Bulk edit grid' })).not.toBeInTheDocument();
    fireEvent.click(editButton());
    expect(screen.getByRole('table', { name: 'Bulk edit grid' })).toBeInTheDocument();
  });

  it('opens the side editor for an add from the timeline when Bulk edit has no grid to show', async () => {
    render(<Harness clock={BEFORE} layout="bulk" extra={{ renderBulk: undefined }} />);
    const adds = screen.getAllByRole('button', { name: 'Add activity' });
    fireEvent.click(adds[adds.length - 1]);
    expect(await screen.findByText('Editing New activity')).toBeInTheDocument();
  });

  it('an add that lands after switching to Bulk edit queues no hidden side editor', async () => {
    type Added = Awaited<ReturnType<WorkspaceActions['addActivity']>>;
    let land: (value: Added) => void = () => undefined;
    const plan = { ...fixturePlan({ canEdit: true, startMinutes: 480 }), channelId: 2291 };
    const actions: WorkspaceActions = { ...fixtureActions(plan), addActivity: () => new Promise<Added>((r) => (land = r)) };
    render(<Harness clock={BEFORE} extra={{ actions }} />);
    const adds = screen.getAllByRole('button', { name: 'Add activity' });
    fireEvent.click(adds[adds.length - 1]);
    fireEvent.click(screen.getByRole('button', { name: 'Bulk edit' }));
    await act(async () => land({ status: 'saved', itemId: 4242 } as Added));
    fireEvent.click(screen.getByRole('button', { name: 'Timeline' }));
    expect(screen.queryByText('Editing New activity')).not.toBeInTheDocument();
  });
});

describe('C5 and J9: menus under read-first', () => {
  it('C5 and T5: More shows Edit first, then Share, Export PDF, Version history, Duplicate, then the caption (compare is the toggles, issue 330)', () => {
    render(<Harness withMenu entry="link" initialEditing={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(menuLabels()).toEqual([
      'Edit',
      'Share',
      'Export PDF',
      'Version history',
      'Duplicate',
      'Turn on Edit for more actions.',
    ]);
  });

  it('C5: editing brings back Copy changes and Delete service', () => {
    render(<Harness withMenu entry="link" initialEditing={false} />);
    fireEvent.click(editButton());
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(menuLabels()).toEqual(expect.arrayContaining(['Copy rows to another service', 'Delete service']));
    expect(menuLabels()).not.toContain('Turn on Edit for more actions.');
  });

  it('C5: Version history has no Restore while reading', async () => {
    render(<Harness withMenu entry="link" initialEditing={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Version history' }));
    expect(await screen.findByRole('list', { name: 'Versions' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Restore/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Turn on Edit to restore a version./)).toBeInTheDocument();
  });

  it('J9: a volunteer on the Runsheet tab under 900 gets Share, Export PDF and Account (compare is the toggles, issue 330)', () => {
    mockNarrow();
    render(<Harness withMenu canEdit={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(menuLabels()).toEqual(['Share', 'Export PDF', 'Account']);
  });

  it('R6: a planner reading on the Runsheet tab under 900 ends the menu with Account', () => {
    mockNarrow();
    render(<Harness withMenu initialEditing={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(menuLabels().slice(-2)).toEqual(['Turn on Edit for more actions.', 'Account']);
  });
});

describe('J17 to J19: entries and lifecycle', () => {
  it('J17/J18: a service link has Back and no picker; the Runsheet tab has no Back and a picker', () => {
    const { unmount } = render(<Harness entry="link" />);
    expect(screen.getByRole('link', { name: 'Back to Services' })).toHaveAttribute('href', '/services');
    expect(screen.queryByRole('button', { name: /Choose another service today/ })).not.toBeInTheDocument();
    // Same workspace, editing on from either entry.
    expectLiveEditing();
    unmount();
    render(<Harness entry="tab" />);
    expect(screen.queryByRole('link', { name: 'Back to Services' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sunday Service, 9:00 AM. Choose another service today' })).toBeInTheDocument();
    expectLiveEditing();
  });

  it('the picker lists today with Live and Ended after each time, the open one checked', () => {
    const onPick = jest.fn();
    render(<Harness onPick={onPick} clock={at(11, 20)} serviceId={2292} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sunday Service, 11:00 AM. Choose another service today' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).getByText('Today · Manila')).toBeInTheDocument();
    expect(within(menu).getAllByRole('menuitemradio').map((o) => [o.textContent, o.getAttribute('aria-checked')])).toEqual([
      ['Sunday Service · 9:00 AM · Ended', 'false'],
      ['Sunday Service · 11:00 AM · Live', 'true'],
      ['Sunday Service · 4:00 PM', 'false'],
    ]);
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: /4:00 PM/ }));
    expect(onPick).toHaveBeenCalledWith(2293);
  });

  it('has no picker with one service today', () => {
    render(<Harness extra={{ services: CHOICES.slice(0, 1) }} />);
    expect(screen.queryByRole('button', { name: /Choose another service today/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sunday Service · 9:00 AM');
  });

  it('J19: after the planned end the service reads Ended, with a plain timeline and editing as usual', () => {
    render(<Harness clock={at(11, 20)} />);
    expect(document.querySelector('.v3-ws-sub')).toHaveTextContent('Ended · 9:00 AM · Sun 13 Dec · Manila · Main Auditorium');
    expect(screen.queryByRole('button', { name: /^Earlier/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Activities above were planned for earlier/)).not.toBeInTheDocument();
    expect(document.querySelectorAll('.v3-act-quiet')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Workspace layout' })).toBeInTheDocument();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('upcoming: no live marks and the planner edits without the gate', () => {
    render(<Harness clock={at(7, 15)} />);
    expect(document.querySelector('.v3-ws-sub')).toHaveTextContent(/^9:00 AM · Sun 13 Dec · Manila · Main Auditorium$/);
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Finish editing and return to reading' })).not.toBeInTheDocument();
  });

  it('a template reads "Template · campus" with no live marks', () => {
    render(<Harness entry="link" schedule={{ ...MANILA, dateKey: null, template: true }} />);
    expect(document.querySelector('.v3-ws-sub')).toHaveTextContent('Template · Manila. New services start from this.');
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument();
  });
});

describe('J21 and 13.9: accessibility of the new controls', () => {
  const tokens = fs.readFileSync(path.join(process.cwd(), 'src/v3/styles/tokens.css'), 'utf8');
  const hex = (name: string) => tokens.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))![1];
  const lum = (color: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [x, y] = [lum(hex(a)), lum(hex(b))];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };

  it.each([
    ['nav-muted', 'nav-bg'],
    ['nav-bg', 'nav-ink'],
    ['nav-ink', 'nav-bg'],
    ['muted', 'sunk'],
    ['ink', 'bg'],
  ])('%s on %s is at least 4.5:1', (fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('Live and Ended are words, with an icon for Live', () => {
    render(<Harness />);
    const live = screen.getByText('Live');
    expect(live).toHaveClass('v3-ws-live');
    expect(live.querySelector('svg')).not.toBeNull();
  });
});


describe('T4 to T6 (14.21): the reading row, Edit in More, calm springs and swipe buttons', () => {
  const header = () => document.querySelector('header') as HTMLElement;

  it('under 900 the reading row sits under the header, not in it, and Edit works from there', () => {
    mockNarrow();
    render(<Harness initialEditing={false} />);
    expect(within(header()).queryByText('Editing is off during the service')).not.toBeInTheDocument();
    expect(within(header()).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    const row = document.querySelector('.v3-ws-reading') as HTMLElement;
    expect(row).toBeInTheDocument();
    expect(header().nextElementSibling).toBe(row);
    expect(within(row).getByText('Editing is off during the service')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(1);
    fireEvent.click(editButton());
    expect(document.querySelector('.v3-ws-reading')).toBeNull();
    expect(finishButton()).toBeInTheDocument();
    expect(header()).toContainElement(finishButton());
    expect(announcer()).toHaveTextContent('Editing is on.');
  });

  it('at 900 and up Edit stays in the header row and there is no reading row', () => {
    render(<Harness initialEditing={false} />);
    expect(within(header()).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(within(header()).getByText('Editing is off during the service')).toBeInTheDocument();
    expect(document.querySelector('.v3-ws-reading')).toBeNull();
  });

  it('on a phone in landscape the bar joins the header row, as at 900', () => {
    window.matchMedia = ((query: string) => ({
      matches: query.startsWith('(max-width: 899px)') || query.startsWith('(min-width: 600px) and (max-width: 899px)'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    render(<Harness initialEditing={false} />);
    expect(within(header()).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(document.querySelector('.v3-ws-reading')).toBeNull();
  });

  it('keeps the reading position when Edit is pressed under the header, and does not scroll to the focused button', () => {
    mockNarrow();
    render(<Harness initialEditing={false} />);
    const focus = jest.spyOn(HTMLElement.prototype, 'focus');
    fireEvent.click(editButton());
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(finishButton());
  });

  it('returns focus to the reading row Edit button after Finish editing under 900', () => {
    mockNarrow();
    render(<Harness />);
    fireEvent.click(finishButton());
    fireEvent.click(editButton());
    fireEvent.click(finishButton());
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus();
    expect(document.querySelector('.v3-ws-reading')).toContainElement(screen.getByRole('button', { name: 'Edit' }));
  });

  it('before the browser has said how wide it is, both Edit buttons are rendered for the stylesheet to choose between', () => {
    // react-dom/server wants MessageChannel and TextEncoder, which jsdom does not carry.
    const { MessageChannel: NodeChannel } = jest.requireActual('worker_threads') as typeof import('worker_threads');
    const { TextEncoder } = jest.requireActual('util') as typeof import('util');
    // react-dom/server opens a port and never closes it, which keeps --runInBand from exiting (#261).
    // Track each channel so both ports can be closed once the render is done.
    const opened: InstanceType<typeof NodeChannel>[] = [];
    class TrackedChannel extends NodeChannel {
      constructor() {
        super();
        opened.push(this);
      }
    }
    Object.assign(globalThis, { MessageChannel: TrackedChannel, TextEncoder });
    const { renderToString } = jest.requireActual('react-dom/server') as typeof import('react-dom/server');
    const html = renderToString(<Harness initialEditing={false} />);
    for (const channel of opened) {
      channel.port1.close();
      channel.port2.close();
    }
    expect(html.match(/v3-wsbar-edit/g)).toHaveLength(2);
    expect(html).toContain('v3-ws-reading');
  });

  it('shows the reading row in the empty-plan state too', () => {
    mockNarrow();
    render(<Harness initialEditing={false} extra={{ plan: { ...fixturePlan({ canEdit: true }), activities: [] } }} />);
    expect(document.querySelector('.v3-ws-reading')).toBeInTheDocument();
  });

  it('the reading row scrolls away: it is not sticky or fixed and is shown under 900 only', () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/v3/workspace/workspace.css'), 'utf8');
    const rule = css.match(/\.v3 \.v3-ws-reading \{[^}]*\}/g)!.join('\n');
    expect(rule).not.toMatch(/position:\s*(sticky|fixed)/);
    expect(css).toMatch(/@media \(max-width: 899px\) \{\s*\.v3 \.v3-ws-reading \{\s*display: flex/);
  });

  it('T5: a planner reading a running service finds Edit first in More, at every width, and it turns editing on', () => {
    for (const narrow of [false, true]) {
      if (narrow) mockNarrow();
      const { unmount } = render(<Harness withMenu entry="link" initialEditing={false} />);
      fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
      expect(menuLabels()[0]).toBe('Edit');
      expect(menuLabels()[1]).toBe('Share');
      fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
      expect(finishButton()).toBeInTheDocument();
      expect(document.activeElement).toBe(finishButton());
      fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
      expect(menuLabels()).not.toContain('Edit');
      unmount();
    }
  });

  it('T5: no Edit in More for an upcoming service, a volunteer or while editing', () => {
    const { unmount } = render(<Harness withMenu entry="link" clock={at(7, 15)} />);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(menuLabels()).not.toContain('Edit');
    unmount();
    render(<Harness withMenu entry="link" canEdit={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(menuLabels()).not.toContain('Edit');
  });

  it('a running service is calm for everyone, editing on or off; an upcoming one is expressive', () => {
    const { unmount } = render(<Harness initialEditing={false} />);
    expect(document.querySelector('[data-motion]')).toHaveAttribute('data-motion', 'calm');
    fireEvent.click(editButton());
    expect(document.querySelector('[data-motion]')).toHaveAttribute('data-motion', 'calm');
    unmount();
    render(<Harness canEdit={false} />);
    expect(document.querySelector('[data-motion]')).toHaveAttribute('data-motion', 'calm');
    document.body.innerHTML = '';
    render(<Harness clock={at(7, 15)} />);
    expect(document.querySelector('[data-motion]')).toHaveAttribute('data-motion', 'expressive');
  });

  it('swipe buttons are absent while reading, a volunteer or a viewer, and present once Edit is on', () => {
    const { unmount } = render(<Harness initialEditing={false} />);
    expect(document.querySelector('.v3-ws-act')).toBeNull();
    fireEvent.click(editButton());
    expect(document.querySelectorAll('.v3-ws-act-end').length).toBeGreaterThan(0);
    unmount();
    render(<Harness canEdit={false} />);
    expect(document.querySelector('.v3-ws-act')).toBeNull();
  });

  it('the stylesheet gives the header one height per state under 900 and one bar height at 900 and up (issue 330: 60 and 48)', () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/v3/workspace/workspace.css'), 'utf8');
    expect(css).toMatch(/--ws-head-read: calc\(var\(--tab-h\) \+ (?:1px|var\(--ws-hair\))\)/);
    expect(css).toContain('--ws-head-edit: calc(var(--s7) * 2 + var(--s6))');
    expect(css).toMatch(/@media \(min-width: 900px\) \{\s*\.v3 \.v3-wsbar \{[^}]*height: calc\(var\(--ws-bar2-h\)\)/);
    expect(css).toMatch(/\.v3 \.v3-ws-top \.v3-svc-bar \{[^}]*height: calc\(var\(--ws-bar1-h\) \+ var\(--ws-bar2-h\)\)/);
    const tokens = fs.readFileSync(path.join(process.cwd(), 'src/v3/styles/tokens.css'), 'utf8');
    expect(tokens).toContain('--ws-bar1-h: 60px');
    expect(tokens).toContain('--ws-bar2-h: 48px');
    if (css.includes('var(--ws-hair)')) {
      expect(css).toContain('--ws-hair: var(--hair)');
      expect(fs.readFileSync(path.join(process.cwd(), 'src/v3/styles/tokens.css'), 'utf8')).toContain('--hair: 1px');
    }
    // S2: no background, border or colour is transitioned or animated by this stylesheet's motion block.
    const block = css.slice(css.indexOf('/* ================= motion (SPEC 14'));
    expect(block).not.toMatch(/transition:[^;]*(background|border|color)/);
  });
});
