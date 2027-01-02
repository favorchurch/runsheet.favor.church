/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { TITLE_FIELD_KEY, type ServicePlan } from '@/lib/v3/plan/types';
import { saveDraft } from '@/server-actions/v3/plan/saveDraft';
import { dayBar, pressCompare } from '@/v3/actions/__fixtures__/compareMenu';
import { laterPlan, SERVICES, sourcePlan } from '@/v3/actions/fixtures/data';
import { awarenessClient } from '@/v3/awareness/client';
import type { ApplyController } from '@/v3/apply/controller';
import { openDraftDevice, type DraftDevice } from '@/v3/draft/device/store';
import { createDraftTabs, type DraftTabs, type TabChannel } from '@/v3/draft/tabs';
import { createDraftController } from '@/v3/draft/useRunsheetDraft';
import { offlineKey } from '@/v3/offline/store';
import { OVERLAY_KEY } from '@/v3/ui/overlayHistory';
import { loadUnsaved, saveUnsaved, unsavedKey } from '@/v3/sync/unsavedStore';
import { rememberDay } from '@/v3/service-day/day';
import { forgetKept, keep } from '@/v3/draft/kept';
import { applyDraft, createDraft } from '@/v3/draft/model';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import type { CardsDraftOptions, DraftScreen } from '../cardsDraft/useCardsDraft';
import { usePageTransition } from '@/v3/shell/pageTransition';
import { ConnectedWorkspace, type ConnectedWorkspaceProps } from '../ConnectedWorkspace';
import { stored } from '../__fixtures__/cardsDraft';
import { ACT } from '../fixtures/data';

/* Runsheet 542: another service's activity is edited over Compare, as a draft of its own. */

configure({ asyncUtilTimeout: 5000 });

let mockDevice: DraftDevice;
/** This service's own draft, as its screen hands it to fixtures. */
let mockScreen: DraftScreen | undefined;
jest.mock('@/v3/workspace/cardsDraft/useCardsDraft', () => {
  const real = jest.requireActual('@/v3/workspace/cardsDraft/useCardsDraft');
  const onReady = (screen: DraftScreen) => (mockScreen = screen);
  return {
    ...real,
    useCardsDraft: (options: CardsDraftOptions) => real.useCardsDraft(!options.host || options.host.over ? options : { ...options, host: { ...options.host, onReady } }),
  };
});
/** What Rock holds of each compared service, and when it was read. */
let mockPlans: Record<number, ServicePlan>;
const mockLoadPlan = jest.fn(async (channelId: number) => ({ success: true as const, plan: mockPlans[channelId] }));
const mockLoadSong = jest.fn(async (_input?: unknown) => ({ success: false as const, song: null }));
const mockSearchPeople = jest.fn(async (_query?: string) => [] as never[]);
const mockPush = jest.fn();
const mockReplace = jest.fn();
/** This service's Apply list, and the Runsheet tab's new campus day. */
let mockApply: ApplyController;
let mockNewDay: () => void;
/** The other tabs, where a test has some. */
let mockTabs: DraftTabs | null = null;
jest.mock('@/v3/apply/useApply', () => {
  const real = jest.requireActual('@/v3/apply/useApply');
  return { ...real, useApplyController: (...args: unknown[]) => (mockApply = real.useApplyController(...args)) };
});
jest.mock('@/v3/live-edit/useLiveService', () => {
  const real = jest.requireActual('@/v3/live-edit/useLiveService');
  return {
    ...real,
    useLiveService: (options: { onNewDay?: (dateKey: string) => void }) => {
      mockNewDay = () => options.onNewDay?.('2026-12-14');
      return real.useLiveService(options);
    },
  };
});
jest.mock('@/v3/draft/tabs', () => ({ ...jest.requireActual('@/v3/draft/tabs'), getDraftTabs: () => mockTabs }));

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/offline/styles', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/actions/actions.css', () => ({}));
jest.mock('@/v3/draft/device/store', () => ({
  ...jest.requireActual('@/v3/draft/device/store'),
  getDraftDevice: () => Promise.resolve(mockDevice),
}));
jest.mock('@/server-actions/searchRockPeople', () => ({ searchRockPeople: (query: string) => mockSearchPeople(query) }));
jest.mock('@/server-actions/v3/plan/saveDraft', () => ({ saveDraft: jest.fn() }));
jest.mock('@/server-actions/v3/plan/saveField', () => ({ saveField: jest.fn() }));
jest.mock('@/server-actions/v3/plan/activities', () => ({
  addActivity: jest.fn(),
  moveActivity: jest.fn(),
  duplicateActivity: jest.fn(),
  deleteActivity: jest.fn(),
  restoreActivity: jest.fn(),
}));
jest.mock('@/v3/actions/connected', () => ({
  connectServiceActions: () => ({
    listServices: async () => ({ success: true, services: jest.requireActual('@/v3/actions/fixtures/data').SERVICES }),
    loadPlan: (channelId: number) => mockLoadPlan(channelId),
    loadSong: (input: unknown) => mockLoadSong(input),
  }),
}));
jest.mock('next/navigation', () => {
  const router = { prefetch: jest.fn(), refresh: jest.fn(), replace: (href: string) => mockReplace(href), push: (href: string) => mockPush(href) };
  return { useRouter: () => router, usePathname: () => '/services/2291' };
});
jest.mock('@/v3/awareness/client', () => {
  const ok = { success: true, available: true } as const;
  return {
    awarenessClient: {
      heartbeat: jest.fn(async () => ({ ...ok, entry: { personId: 7 }, activeUsers: [] })),
      getAwareness: jest.fn(async () => ({ ...ok, awareness: { currentRevision: 0, seenMarker: null } })),
      getChanges: jest.fn(async () => ({ ...ok, currentRevision: 0, entries: [] })),
      markSeen: jest.fn(async () => ({ ...ok, seenMarker: null })),
      leave: jest.fn(async () => ({ ...ok, entry: null })),
    },
  };
});

const PERSON = { personId: 7, campus: 'Manila' };
const SELF = 2291;
const OTHER = 2292;
const READ_AT = '2026-12-13T00:00:00.000Z';
const send = jest.mocked(saveDraft);

const planOf = (channelId: number): ServicePlan => {
  const base = channelId === SELF ? sourcePlan() : laterPlan(channelId, SERVICES.find((s) => s.channelId === channelId)!.name);
  return { ...base, loadedAt: READ_AT };
};
const titleOf = (channelId: number, itemId: number) => planOf(channelId).activities.find((a) => a.id === itemId)!.fields[TITLE_FIELD_KEY];
const order = (channelId: number) => planOf(channelId).activities.map((a) => a.id);
/** The whole input a Save of one retitled activity sends. */
const retitled = (channelId: number, value: string, itemId = ACT.mc2): SaveDraftInput => ({
  channelId,
  saveKey: expect.any(String) as unknown as string,
  baseOrder: order(channelId),
  fields: [{ itemId, field: TITLE_FIELD_KEY, baseValue: titleOf(channelId, itemId), value }],
  newRows: [],
  groups: [],
  moves: [],
  deletes: [],
});

beforeEach(async () => {
  jest.clearAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/services/2291');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  mockDevice = await openDraftDevice(createFakeIndexedDb());
  mockPlans = { 2292: planOf(2292), 2293: planOf(2293) };
  send.mockImplementation(async (input) => stored(input));
  online = true;
  mockScreen = undefined;
  mockTabs = null;
  jest.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => online);
  (globalThis as { indexedDB?: unknown }).indexedDB = createFakeIndexedDb();
});
afterEach(() => {
  cleanup();
  // This service's draft outlives its screen (issue 670): not into the next test.
  forgetKept();
  jest.restoreAllMocks();
});

/** The shell's page transition around the page, which a link to another path starts. */
function Shell({ children }: { children: ReactNode }) {
  const main = useRef<HTMLElement>(null);
  const { leaving, onClick } = usePageTransition('/services/2291', main);
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div onClick={onClick}>
      <main ref={main} data-leaving={leaving ? '' : undefined}>
        {children}
      </main>
    </div>
  );
}

function show(props: Partial<ConnectedWorkspaceProps> = {}) {
  return render(
    <Shell>
    <ConnectedWorkspace
      plan={planOf(SELF)}
      title="Sunday Service"
      sub="Manila"
      songs={{}}
      schedule={{ dateKey: '2026-12-20', timeZone: 'Asia/Manila', campusName: 'Manila' }}
      clock={{ dateKey: '2026-12-13', minutes: 587 }}
      draftIdentity={PERSON}
      {...props}
    />
    </Shell>,
  );
}

/** From Cards (its toggles) or from the Table (its More menu). */
async function compare(...times: string[]) {
  await dayBar();
  pressCompare(times.length > 0 ? times : ['11AM']);
  await waitFor(() => expect(control()).not.toBeNull());
}
/** The 11AM time of MC2, by what it is called for Back: its label follows the title. */
const control = () => document.querySelector<HTMLElement>(`[data-cmp-return="at:${OTHER}:${ACT.mc2}"]`);
const timeLink = (time: string, title = 'MC2') => screen.getByRole('link', { name: new RegExp(`, open ${title} in ${time}$`) });
const tap = (time: string, title?: string) => {
  const link = timeLink(time, title);
  act(() => link.focus());
  fireEvent.click(link);
  return link;
};
const editor = () => document.querySelector<HTMLElement>('.v3-ed');
const heading = () => editor()?.querySelector('h2')?.textContent;
const titleBox = () => within(editor()!).getByRole('textbox', { name: 'Title' }) as HTMLInputElement;
const opened = async (name = 'Edit activity · 11AM') => {
  await waitFor(() => expect(heading()).toBe(name));
  await waitFor(() => expect(editor()!.querySelector('.v3-ed-b:not([inert])')).not.toBeNull());
};
const type = (value: string) => fireEvent.change(titleBox(), { target: { value } });
const press = (name: string) => fireEvent.click(within(editor()!).getByRole('button', { name }));
const saveEditor = async () => {
  press('Save');
  await waitFor(() => expect(editor()).toBeNull());
};
const leaveDialog = () => screen.queryByRole('dialog', { name: /save/i });
const settle = (ms = 60) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

// ---- this service's Table draft -------------------------------------------------------------
let online = true;
const connect = (now: boolean) =>
  act(() => {
    online = now;
    window.dispatchEvent(new Event(now ? 'online' : 'offline'));
  });
const grid = () => screen.getByRole('table', { name: 'Table grid' });
/** Compare opened from the Table, with this service's draft then holding one unsaved title. */
async function tableDraftUnderCompare(value = 'MINE') {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  await screen.findByRole('table', { name: 'Table grid' });
  await compare();
  await change(value);
}
/** A change of this service's draft as its Table makes it, with no view changed around it. */
async function change(value: string) {
  await waitFor(() => expect(mockScreen).toBeDefined());
  act(() => {
    mockScreen!.controller.apply({ kind: 'set', id: ACT.mc2, field: TITLE_FIELD_KEY, value });
  });
  await waitFor(async () => expect(await mine()).toEqual([value]));
}
/** What this service's draft holds, unsaved. */
const mine = async () => Object.values((await mockDevice.load(PERSON, SELF))?.draft.edits.cells ?? {}).map((cell) => cell.value);

describe('each service is saved to its own channel (runsheet 542)', () => {
  it("keeps this service's unsaved Table draft while the other is edited and saved, and saves it to its own channel", async () => {
    await tableDraftUnderCompare();
    tap('11AM');
    // This service's Table draft is not left, so nothing is asked.
    expect(leaveDialog()).toBeNull();
    await opened();
    expect(titleBox()).toHaveValue(titleOf(OTHER, ACT.mc2));
    type('THEIRS');
    await saveEditor();
    expect(send.mock.calls).toEqual([[retitled(OTHER, 'THEIRS')]]);
    await expect(mine()).resolves.toEqual(['MINE']);
    // The other service's device copy goes with its Save.
    await waitFor(async () => expect(await mockDevice.load(PERSON, OTHER)).toBeNull());
    fireEvent.keyDown(document.body, { key: 's', ctrlKey: true });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls[1]).toEqual([retitled(SELF, 'MINE')]);
  });

  it("sends only the edited service on Ctrl+S, though this service's Table draft listens too", async () => {
    await tableDraftUnderCompare();
    tap('11AM');
    await opened();
    type('THEIRS');
    fireEvent.keyDown(titleBox(), { key: 's', ctrlKey: true });
    await waitFor(() => expect(editor()).toBeNull());
    await settle();
    expect(send.mock.calls).toEqual([[retitled(OTHER, 'THEIRS')]]);
    await expect(mine()).resolves.toEqual(['MINE']);
  });

  it("saves this service's draft while the other holds its own, neither taking the other's", async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    await screen.findByRole('table', { name: 'Table grid' });
    await compare();
    tap('11AM');
    await opened();
    // The other holds its draft first; then this one is changed and saved.
    type('THEIRS');
    await change('MINE');
    await act(async () => void (await mockScreen!.save()));
    expect(send.mock.calls).toEqual([[retitled(SELF, 'MINE')]]);
    expect(titleBox()).toHaveValue('THEIRS');
    await expect(mockDevice.load(PERSON, OTHER)).resolves.toEqual(expect.objectContaining({ channelId: OTHER }));
    await saveEditor();
    expect(send.mock.calls[1]).toEqual([retitled(OTHER, 'THEIRS')]);
  });

  it('opens the other while a Save of this service is on its way, and neither answer lands on the other', async () => {
    let answer!: (result: SaveDraftResult) => void;
    send.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await tableDraftUnderCompare();
    fireEvent.keyDown(document.body, { key: 's', ctrlKey: true });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    tap('11AM');
    await opened();
    // The other service's values, not the ones on their way here.
    expect(titleBox()).toHaveValue(titleOf(OTHER, ACT.mc2));
    type('THEIRS');
    await saveEditor();
    await act(async () => answer(stored(send.mock.calls[0][0])));
    expect(send.mock.calls).toEqual([[retitled(SELF, 'MINE')], [retitled(OTHER, 'THEIRS')]]);
    await waitFor(async () => expect(await mine()).toEqual([]));
  });
});

describe('ways out and keys while the other editor is open (runsheet 542)', () => {
  it.each([
    ['Done', () => press('Close editor')],
    ['Escape', () => fireEvent.keyDown(titleBox(), { key: 'Escape' })],
    ['Back', () => act(() => window.history.back())],
  ])('asks about the edited service only on %s', async (_name, leave) => {
    await tableDraftUnderCompare();
    tap('11AM');
    await opened();
    type('THEIRS');
    await leave();
    await waitFor(() => expect(leaveDialog()).toBeInTheDocument());
    fireEvent.click(within(leaveDialog()!).getByRole('button', { name: /discard/i }));
    await waitFor(() => expect(editor()).toBeNull());
    await settle();
    // Not asked about this service's changes next.
    expect(leaveDialog()).toBeNull();
    expect(send).not.toHaveBeenCalled();
    await expect(mine()).resolves.toEqual(['MINE']);
  });

  it('asks about both, one after the other, when the page is left', async () => {
    await tableDraftUnderCompare();
    tap('11AM');
    await opened();
    type('THEIRS');
    const away = document.body.appendChild(Object.assign(document.createElement('a'), { href: '/roster', textContent: 'Roster' }));
    fireEvent.click(away);
    await waitFor(() => expect(leaveDialog()).toBeInTheDocument());
    fireEvent.click(within(leaveDialog()!).getByRole('button', { name: /discard/i }));
    // The second question, about this service.
    await waitFor(() => expect(leaveDialog()).toBeInTheDocument());
    expect(editor()).not.toBeNull();
    fireEvent.click(within(leaveDialog()!).getByRole('button', { name: /keep/i }));
    await expect(mine()).resolves.toEqual(['MINE']);
    away.remove();
  });

  it("never steps this service's draft on Ctrl+Z", async () => {
    show({ identity: PERSON, draftIdentity: undefined });
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    await screen.findByRole('table', { name: 'Table grid' });
    await compare();
    tap('11AM');
    await opened();
    // The connection drops: Compare leaves the screen, the editor stays over this service's Table and its keys.
    connect(false);
    await waitFor(() => expect(grid()).toBeInTheDocument());
    expect(heading()).toBe('Edit activity · 11AM');
    await change('MINE');
    // Focus outside the editor, as after a press beside it: the keys are this page's.
    act(() => (document.activeElement as HTMLElement).blur());
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await settle();
    await expect(mine()).resolves.toEqual(['MINE']);
    // The control: with the editor closed the same key takes the change back.
    press('Close editor');
    await waitFor(() => expect(editor()).toBeNull());
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await waitFor(async () => expect(await mine()).toEqual([]));
  });

  it('asks about the open editor before another time in the other column', async () => {
    show();
    await compare('11AM', '4PM');
    tap('11AM');
    await opened();
    type('THEIRS');
    tap('4PM');
    await waitFor(() => expect(leaveDialog()).toBeInTheDocument());
    expect(heading()).toBe('Edit activity · 11AM');
    fireEvent.click(within(leaveDialog()!).getByRole('button', { name: /^save/i }));
    await opened('Edit activity · 4PM');
    expect(send.mock.calls).toEqual([[retitled(OTHER, 'THEIRS')]]);
    expect(document.querySelectorAll('.v3-ed')).toHaveLength(1);
    type('FOUR');
    await saveEditor();
    expect(send.mock.calls[1]).toEqual([retitled(2293, 'FOUR')]);
  });

  it("closes the other editor for this service's own, which names its service", async () => {
    show();
    await compare();
    tap('11AM');
    await opened();
    tap('9AM');
    await opened('Edit activity · 9AM');
    expect(document.querySelectorAll('.v3-ed')).toHaveLength(1);
    expect(titleBox()).toHaveValue(titleOf(SELF, ACT.mc2));
  });
});

describe('what Compare shows, and where the person is left (runsheet 542)', () => {
  it("keeps the page on screen behind the question about this service's editor", async () => {
    show();
    await compare();
    tap('9AM');
    await opened('Edit activity · 9AM');
    type('MINE');
    tap('11AM');
    await waitFor(() => expect(leaveDialog()).toBeInTheDocument());
    expect(document.querySelector('main')).not.toHaveAttribute('data-leaving');
  });

  it("keeps the page on screen: the shell does not fade it out for the link's address", async () => {
    show();
    await compare();
    tap('11AM');
    await opened();
    expect(document.querySelector('main')).not.toHaveAttribute('data-leaving');
  });

  const columnHas = (text: string) => within(screen.getByRole('table')).queryAllByText(text, { exact: false }).length > 0;

  it.each([
    ['Save', async () => { type('THEIRS'); await saveEditor(); }],
    ['Cancel', async () => { press('Cancel'); }],
    ['Close', async () => { press('Close editor'); }],
    ['Escape', async () => { fireEvent.keyDown(titleBox(), { key: 'Escape' }); }],
    ['Back', async () => { await act(async () => window.history.back()); }],
  ])('returns to the tapped time, its table unmoved, after %s; the next Back leaves Compare', async (_name, leave) => {
    show();
    await compare();
    const box = document.querySelector<HTMLElement>('.v3-cmp-xs')!;
    box.scrollLeft = 37;
    tap('11AM');
    await opened();
    box.scrollLeft = 0;
    await leave();
    await waitFor(() => expect(editor()).toBeNull());
    await settle();
    expect(control()).toHaveFocus();
    expect(box.scrollLeft).toBe(37);
    expect(window.scrollTo).not.toHaveBeenCalled();
    expect(window.location.search).toContain('view=compare');
    await act(async () => window.history.back());
    await waitFor(() => expect(screen.getByRole('list', { name: 'Service flow' })).toBeInTheDocument());
  });

  it('shows the saved value at once with no loading state, and no older read puts the old one back', async () => {
    show();
    await compare();
    mockLoadPlan.mockClear();
    tap('11AM');
    await opened();
    type('THEIRS SAVED');
    press('Save');
    await waitFor(() => expect(columnHas('THEIRS SAVED')).toBe(true));
    expect(screen.queryByText('Reading this service')).toBeNull();
    expect(mockLoadPlan).not.toHaveBeenCalled();
    await waitFor(() => expect(editor()).toBeNull());
    // Read again, Rock's cache still holding what it held before the Save.
    pressCompare('11AM', false);
    await compare();
    await waitFor(() => expect(mockLoadPlan).toHaveBeenCalledWith(OTHER));
    await settle();
    expect(columnHas('THEIRS SAVED')).toBe(true);
  });

  it("keeps the typed words and says so when the server refuses the Save", async () => {
    send.mockResolvedValue({ status: 'failed', reason: 'unauthorized', error: 'You may not edit this runsheet.' });
    show();
    await compare();
    tap('11AM');
    await opened();
    type('THEIRS');
    press('Save');
    await waitFor(() => expect(editor()!.querySelector('[role="alert"]')).toHaveTextContent(/not saved|could not|couldn/i));
    expect(titleBox()).toHaveValue('THEIRS');
  });

  it("shows someone else's change as a conflict, is announced as editing, and never writes that service's seen marker", async () => {
    const client = jest.mocked(awarenessClient);
    const { unmount } = show();
    await compare();
    tap('11AM');
    await opened();
    await waitFor(() => expect(client.heartbeat).toHaveBeenCalledWith({ channelId: OTHER, mode: 'editing', editingItemId: ACT.mc2 }));
    await waitFor(() => expect(client.getAwareness).toHaveBeenCalledWith(OTHER));
    await settle();
    type('THEIRS');
    const other = planOf(OTHER);
    mockPlans[OTHER] = {
      ...other,
      loadedAt: '2026-12-13T00:05:00.000Z',
      activities: other.activities.map((a) => (a.id === ACT.mc2 ? { ...a, title: 'ZZSOMEONE', titleText: 'ZZSOMEONE', fields: { ...a.fields, [TITLE_FIELD_KEY]: 'ZZSOMEONE' } } : a)),
    };
    client.getChanges.mockImplementation(async (channelId: number) => ({
      success: true,
      available: true,
      currentRevision: 1,
      entries: channelId === OTHER ? [{ channelId, revision: 1, itemId: ACT.mc2, personId: 2, displayName: 'Paolo Reyes', changedAt: '2026-12-13T00:04:00.000Z', kind: 'updated', field: TITLE_FIELD_KEY } as never] : [],
    }));
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(editor()!.querySelector('.v3-conflict')).toHaveTextContent('ZZSOMEONE'));
    expect(titleBox()).toHaveValue('THEIRS');
    expect(columnHas('ZZSOMEONE')).toBe(true);
    press('Cancel');
    await waitFor(() => expect(client.leave).toHaveBeenCalledWith(OTHER));
    unmount();
    expect(client.markSeen.mock.calls.filter(([input]) => input.channelId === OTHER)).toEqual([]);
    client.getChanges.mockImplementation(async () => ({ success: true, available: true, currentRevision: 0, entries: [] }) as never);
  });

  it("goes to that service's page when its draft is waiting on the device, and touches nothing of it", async () => {
    const plan = planOf(OTHER);
    const draft = applyDraft(plan, createDraft(plan), { kind: 'set', id: ACT.mc2, field: TITLE_FIELD_KEY, value: 'WAITING' });
    await mockDevice.save(PERSON, draft, 'cards', undefined, 'another-tab');
    const before = await mockDevice.load(PERSON, OTHER);
    show();
    await compare();
    tap('11AM');
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/services\/2292\?activity=9&back=/)));
    expect(editor()).toBeNull();
    expect(send).not.toHaveBeenCalled();
    await expect(mockDevice.load(PERSON, OTHER)).resolves.toEqual(before);
  });

  it("goes to that service's page when the person may not edit it", async () => {
    mockPlans[OTHER] = { ...planOf(OTHER), canEdit: false };
    show();
    await compare();
    tap('11AM');
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/services\/2292\?activity=9&back=/)));
    expect(editor()).toBeNull();
  });

});

describe('unsaved words are asked about, whichever way the other editor is left (runsheet 542)', () => {
  const dialogButton = (name: RegExp) => fireEvent.click(within(leaveDialog()!).getByRole('button', { name }));

  it("asks before this service's own time closes the other editor", async () => {
    show();
    await compare();
    tap('11AM');
    await opened();
    type('THEIRS');
    tap('9AM');
    await waitFor(() => expect(leaveDialog()).toBeInTheDocument());
    dialogButton(/keep/i);
    await waitFor(() => expect(leaveDialog()).toBeNull());
    expect(heading()).toBe('Edit activity · 11AM');
    expect(titleBox()).toHaveValue('THEIRS');
    tap('9AM');
    await waitFor(() => expect(leaveDialog()).toBeInTheDocument());
    dialogButton(/^save/i);
    await opened('Edit activity · 9AM');
    expect(send.mock.calls).toEqual([[retitled(OTHER, 'THEIRS')]]);
    expect(document.querySelectorAll('.v3-ed')).toHaveLength(1);
  });

  it("asks before the other column's time leaves this service's dirty editor", async () => {
    show();
    await compare();
    tap('9AM');
    await opened('Edit activity · 9AM');
    type('MINE');
    tap('11AM');
    await waitFor(() => expect(leaveDialog()).toBeInTheDocument());
    expect(heading()).toBe('Edit activity · 9AM');
    dialogButton(/^save/i);
    await opened();
    expect(send.mock.calls).toEqual([[retitled(SELF, 'MINE')]]);
    expect(document.querySelectorAll('.v3-ed')).toHaveLength(1);
  });

  it('asks a person who may only view this service before a tap takes them to a third one', async () => {
    mockPlans[2293] = { ...planOf(2293), canEdit: false };
    show({ plan: { ...planOf(SELF), canEdit: false } });
    await compare('11AM', '4PM');
    tap('11AM');
    await opened();
    type('THEIRS');
    tap('4PM');
    await waitFor(() => expect(leaveDialog()).toBeInTheDocument());
    expect(mockPush).not.toHaveBeenCalled();
    expect(titleBox()).toHaveValue('THEIRS');
    dialogButton(/discard/i);
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/services\/2293\?activity=9/)));
    expect(send).not.toHaveBeenCalled();
  });

  it("holds the Runsheet tab on its day while the other service's words are unsaved", async () => {
    // The campus clock is today's, so the only new day is the one the test brings.
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
    show({ entry: 'tab', explicitSelection: true, clock: { dateKey: today, minutes: 587 } });
    await compare();
    tap('11AM');
    await opened();
    type('THEIRS');
    expect(mockReplace).not.toHaveBeenCalled();
    act(() => mockNewDay());
    await settle();
    expect(mockReplace).not.toHaveBeenCalled();
    press('Close editor');
    await waitFor(() => expect(leaveDialog()).toBeInTheDocument());
    dialogButton(/discard/i);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/runsheet'));
  });
});

describe('what stays apart, and what comes back (runsheet 542)', () => {
  const columnHas = (text: string) => within(screen.getByRole('table')).queryAllByText(text, { exact: false }).length > 0;
  const titled = (title: string, loadedAt: string): ServicePlan => {
    const other = planOf(OTHER);
    return {
      ...other,
      loadedAt,
      activities: other.activities.map((a) => (a.id === ACT.mc2 ? { ...a, title, titleText: title, fields: { ...a.fields, [TITLE_FIELD_KEY]: title } } : a)),
    };
  };

  it("keeps a Save of the other service out of this service's Apply list", async () => {
    send.mockImplementation(async (input) => ({
      ...(stored(input) as Extract<SaveDraftResult, { items: unknown }>),
      status: 'saved' as const,
      changes: input.fields.map((f) => ({ kind: 'field' as const, itemId: f.itemId, field: f.field, fieldKind: 'title' as const, before: f.baseValue ?? '', after: f.value, title: '' })),
    }));
    show();
    await compare();
    tap('11AM');
    await opened();
    type('THEIRS');
    await saveEditor();
    expect(mockApply.getSnapshot().rows).toEqual([]);
    // The control: this service's own Save is listed.
    tap('9AM');
    await opened('Edit activity · 9AM');
    type('MINE');
    await saveEditor();
    expect(mockApply.getSnapshot().rows).toHaveLength(1);
  });

  it('comes back to the tapped time and page position where the tap gave the link no focus, as on Safari', async () => {
    let y = 400;
    const own = Object.getOwnPropertyDescriptor(window, 'scrollY');
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
    show();
    await compare();
    const box = document.querySelector<HTMLElement>('.v3-cmp-xs')!;
    box.scrollLeft = 37;
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    fireEvent.click(timeLink('11AM'));
    await opened();
    box.scrollLeft = 0;
    y = 0;
    press('Close editor');
    await waitFor(() => expect(editor()).toBeNull());
    expect(control()).toHaveFocus();
    expect(box.scrollLeft).toBe(37);
    expect(window.scrollTo).toHaveBeenCalledWith(0, 400);
    if (own) Object.defineProperty(window, 'scrollY', own);
  });

  it('shows a newer read of a service after its Save, and drops a read asked before the Save', async () => {
    show();
    await compare();
    tap('11AM');
    await opened();
    // Read again while the editor is open; the answer comes after the Save, stamped later but holding old values.
    let answer!: () => void;
    mockLoadPlan.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve({ success: true, plan: titled('BEFORE THE SAVE', '2026-12-13T00:01:00.000Z') }))),
    );
    pressCompare('11AM', false);
    pressCompare('11AM');
    await waitFor(() => expect(answer).toBeDefined());
    type('THEIRS SAVED');
    await saveEditor();
    await act(async () => answer());
    expect(columnHas('THEIRS SAVED')).toBe(true);
    expect(columnHas('BEFORE THE SAVE')).toBe(false);
    // A read made afterwards is newer, and is shown.
    mockPlans[OTHER] = titled('ZZNEW', '2026-12-13T00:09:00.000Z');
    pressCompare('11AM', false);
    await compare();
    await waitFor(() => expect(columnHas('ZZNEW')).toBe(true));
  });

  it('takes nothing from a read older than what the editor holds', async () => {
    const client = jest.mocked(awarenessClient);
    show();
    await compare();
    tap('11AM');
    await opened();
    await settle();
    mockPlans[OTHER] = titled('ZZOLD', '2026-12-12T00:00:00.000Z');
    mockLoadPlan.mockClear();
    client.getChanges.mockImplementation(async (channelId: number) => ({
      success: true,
      available: true,
      currentRevision: 1,
      entries: channelId === OTHER ? [{ channelId, revision: 1, itemId: ACT.mc2, personId: 2, displayName: 'Paolo Reyes', changedAt: '2026-12-13T00:04:00.000Z', kind: 'updated', field: TITLE_FIELD_KEY } as never] : [],
    }));
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(mockLoadPlan).toHaveBeenCalledWith(OTHER));
    await settle();
    expect(titleBox()).toHaveValue(titleOf(OTHER, ACT.mc2));
    expect(columnHas('ZZOLD')).toBe(false);
    client.getChanges.mockImplementation(async () => ({ success: true, available: true, currentRevision: 0, entries: [] }) as never);
  });

  it("goes to that service's page when its draft is kept from its screen", async () => {
    const plan = planOf(OTHER);
    const controller = createDraftController({ plan, identity: null, view: 'cards', send: async (input) => stored(input), device: null });
    controller.apply({ kind: 'set', id: ACT.mc2, field: TITLE_FIELD_KEY, value: 'KEPT' });
    show();
    await compare();
    // A draft is kept while its day has other services to be on.
    rememberDay(OTHER, [{ channelId: SELF, text: '9AM' }, { channelId: OTHER, text: '11AM' }] as never);
    act(() => keep(offlineKey(PERSON, OTHER), OTHER, controller));
    tap('11AM');
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/services\/2292\?activity=9&back=/)));
    expect(editor()).toBeNull();
    expect(send).not.toHaveBeenCalled();
    expect(controller.getSnapshot().draft.edits.cells).not.toEqual({});
  });

  it('closes, asking nothing over Compare, when another tab writes a draft of that service', async () => {
    const listeners = new Set<(event: unknown) => void>();
    const channel = {
      postMessage: (data: unknown) => listeners.forEach((hear) => hear({ data })),
      addEventListener: (_type: string, hear: (event: unknown) => void) => void listeners.add(hear),
      removeEventListener: (_type: string, hear: (event: unknown) => void) => void listeners.delete(hear),
    } as unknown as TabChannel;
    mockTabs = createDraftTabs(channel, undefined, 'this-tab');
    show();
    await compare();
    tap('11AM');
    await opened();
    const plan = planOf(OTHER);
    await mockDevice.save(PERSON, applyDraft(plan, createDraft(plan), { kind: 'set', id: ACT.mc2, field: TITLE_FIELD_KEY, value: 'THERE' }), 'cards', undefined, 'other-tab');
    const before = await mockDevice.load(PERSON, OTHER);
    act(() => createDraftTabs(channel, undefined, 'other-tab').post(offlineKey(PERSON, OTHER), 'written'));
    await waitFor(() => expect(editor()).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();
    await expect(mockDevice.load(PERSON, OTHER)).resolves.toEqual(before);
  });
});

/** A phone, whose editor plays its way out: the animation never reports finished, so it closes at the cap. */
function phoneWithMotion() {
  const width = window.innerWidth;
  window.innerWidth = 390;
  const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
  Element.prototype.animate = () => ({ finished: new Promise(() => undefined), cancel: () => undefined }) as unknown as Animation;
  return () => {
    window.innerWidth = width;
    if (animate) Object.defineProperty(Element.prototype, 'animate', animate);
    else delete (Element.prototype as { animate?: unknown }).animate;
  };
}
describe('a time tapped while an editor over Compare is still closing (runsheet 542, issue 759)', () => {
  /** history.back() that lands `ms` late, as on a slow browser. */
  function lateBack(ms: number) {
    const real = window.history.back.bind(window.history);
    let done = false;
    const land = () => {
      done = true;
    };
    const spy = jest.spyOn(window.history, 'back').mockImplementation(() => {
      window.addEventListener('popstate', () => setTimeout(land, 0), { once: true });
      setTimeout(real, ms);
    });
    return { spy, settled: () => waitFor(() => expect(done).toBe(true)) };
  }
  const leaving = () => document.querySelector('.v3-ed[inert]') !== null;
  /** Longer than the way out takes at its cap. */
  const pastTheWayOut = () => settle(1_100);

  it.each([
    ["this service's editor is closing, and the other column's time opens the second editor", '9AM', 'Edit activity · 9AM', '11AM', 'Edit activity · 11AM'],
    ["the second editor is closing, and this service's time opens its own", '11AM', 'Edit activity · 11AM', '9AM', 'Edit activity · 9AM'],
    ['the second editor is closing, and the same time is tapped again', '11AM', 'Edit activity · 11AM', '11AM', 'Edit activity · 11AM'],
  ])('keeps the editor open when %s', async (_name, first, firstName, second, secondName) => {
    const restore = phoneWithMotion();
    try {
      show();
      await compare();
      tap(first);
      await opened(firstName);
      press('Close editor');
      expect(leaving()).toBe(true);
      tap(second);
      // The first load of the editor can take a while; then it must still be there after the way out would have ended.
      await waitFor(() => expect(heading()).toBe(secondName));
      await pastTheWayOut();
      expect(heading()).toBe(secondName);
      expect(leaving()).toBe(false);
      expect(document.querySelectorAll('.v3-ed')).toHaveLength(1);
    } finally {
      restore();
    }
  });

  it("opens the second editor after this one's step back has landed, on an entry of its own", async () => {
    show();
    await compare();
    // Loaded once first, so that it is ready well before the late step back below lands.
    tap('11AM');
    await opened();
    press('Close editor');
    await waitFor(() => expect(editor()).toBeNull());
    await settle(200);
    tap('9AM');
    await opened('Edit activity · 9AM');
    const mark = () => (window.history.state as Record<string, unknown> | null)?.[OVERLAY_KEY];
    const own = mark();
    const back = lateBack(700);
    press('Close editor');
    await waitFor(() => expect(back.spy).toHaveBeenCalled());
    tap('11AM');
    // Not inside act, which would hold React's own work back until the step had landed.
    await back.settled();
    await opened();
    back.spy.mockRestore();
    // Not left standing on the closed editor's entry: an entry added before the step landed would be the one left.
    expect(mark()).toBeDefined();
    expect(mark()).not.toBe(own);
    // One Back closes it and Compare stays.
    await act(async () => window.history.back());
    await waitFor(() => expect(editor()).toBeNull());
    await settle();
    expect(control()).not.toBeNull();
    expect(window.location.search).toContain('view=compare');
  });

  it("closes this service's open editor as the other column's time opens the second", async () => {
    show();
    await compare();
    tap('9AM');
    await opened('Edit activity · 9AM');
    tap('11AM');
    await opened();
    expect(document.querySelectorAll('.v3-ed')).toHaveLength(1);
  });

  it("keeps this service's editor open when it is opened during the second editor's step back", async () => {
    show();
    await compare();
    tap('11AM');
    await opened();
    const back = lateBack(300);
    press('Close editor');
    await waitFor(() => expect(back.spy).toHaveBeenCalled());
    tap('9AM');
    await back.settled();
    await opened('Edit activity · 9AM');
    await settle();
    expect(heading()).toBe('Edit activity · 9AM');
  });

  it("drops the other service's page still waiting to open when an editable time is tapped after it", async () => {
    mockPlans[2293] = { ...planOf(2293), canEdit: false };
    // The device answers after the step back has landed, as the editor's own wait must not be what drops it.
    const load = mockDevice.load.bind(mockDevice);
    jest.spyOn(mockDevice, 'load').mockImplementation(async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      return load(...args);
    });
    show();
    await compare('11AM', '4PM');
    tap('9AM');
    await opened('Edit activity · 9AM');
    const back = lateBack(250);
    press('Close editor');
    await waitFor(() => expect(back.spy).toHaveBeenCalled());
    // 4PM may not be edited here: its page waits for the step back.
    tap('4PM');
    expect(mockPush).not.toHaveBeenCalled();
    tap('11AM');
    await back.settled();
    await opened();
    await settle(300);
    expect(mockPush).not.toHaveBeenCalled();
    expect(heading()).toBe('Edit activity · 11AM');
  });
});

describe('what may not be lost or opened late (runsheet 542)', () => {
  const retitledPlan = (value: string, loadedAt: string): ServicePlan => {
    const other = planOf(OTHER);
    return { ...other, loadedAt, activities: other.activities.map((a) => (a.id === ACT.mc2 ? { ...a, title: value, titleText: value, fields: { ...a.fields, [TITLE_FIELD_KEY]: value } } : a)) };
  };
  const columnHas = (text: string) => within(screen.getByRole('table')).queryAllByText(text, { exact: false }).length > 0;

  it('asks again for a read that a Save overtook, so the values from before it never come back', async () => {
    const client = jest.mocked(awarenessClient);
    show();
    await compare();
    tap('11AM');
    await opened();
    await settle();
    type('THEIRS SAVED');
    let answer!: () => void;
    mockLoadPlan.mockClear();
    // Asked before the Save and answered after it, stamped later than what the editor holds: the old values.
    mockLoadPlan.mockImplementationOnce(() => new Promise((resolve) => (answer = () => resolve({ success: true, plan: { ...planOf(OTHER), loadedAt: '2026-12-13T00:05:00.000Z' } }))));
    mockPlans[OTHER] = retitledPlan('THEIRS SAVED', '2026-12-13T00:06:00.000Z');
    client.getChanges.mockImplementation(async (channelId: number) => ({
      success: true,
      available: true,
      currentRevision: 1,
      entries: channelId === OTHER ? [{ channelId, revision: 1, itemId: ACT.sermon, personId: 2, displayName: 'Paolo Reyes', changedAt: '2026-12-13T00:04:00.000Z', kind: 'updated', field: TITLE_FIELD_KEY } as never] : [],
    }));
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(mockLoadPlan).toHaveBeenCalledTimes(1));
    // Saved on the way to another activity of the same service, so the editor stays.
    tap('11AM', 'Sermon');
    await waitFor(() => expect(leaveDialog()).toBeInTheDocument());
    fireEvent.click(within(leaveDialog()!).getByRole('button', { name: /^save/i }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(columnHas('THEIRS SAVED')).toBe(true));
    await act(async () => answer());
    await waitFor(() => expect(mockLoadPlan).toHaveBeenCalledTimes(2));
    await settle();
    expect(columnHas('THEIRS SAVED')).toBe(true);
    client.getChanges.mockImplementation(async () => ({ success: true, available: true, currentRevision: 0, entries: [] }) as never);
  });

  it('drops an editor still loading when a time that may not be edited is tapped after it', async () => {
    mockPlans[2293] = { ...planOf(2293), canEdit: false };
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const load = mockDevice.load.bind(mockDevice);
    const spy = jest.spyOn(mockDevice, 'load').mockImplementation(async (...args) => {
      await held;
      return load(...args);
    });
    show();
    await compare('11AM', '4PM');
    tap('11AM');
    const reads = () => spy.mock.calls.filter(([, channelId]) => channelId === OTHER).length;
    await waitFor(() => expect(reads()).toBe(1));
    tap('4PM');
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/services\/2293\?activity=/)));
    await act(async () => release());
    await settle(1500);
    // Only the look for a waiting draft: an editor that went on would read the device for its own draft.
    expect(reads()).toBe(1);
    expect(editor()).toBeNull();
    expect(mockPush).toHaveBeenCalledTimes(1);
    // The next tap still opens here.
    tap('11AM');
    await opened();
  });

  it("goes to that service's page when an older version left changes of it, and keeps them", async () => {
    const key = unsavedKey(PERSON.personId, OTHER);
    saveUnsaved(window.localStorage, key, [{ itemId: ACT.mc2, field: TITLE_FIELD_KEY, value: 'LEFT OVER', base: titleOf(OTHER, ACT.mc2) }]);
    const before = loadUnsaved(window.localStorage, key);
    expect(before).toHaveLength(1);
    show();
    await compare('11AM', '4PM');
    tap('11AM');
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/services\/2292\?activity=/)));
    expect(editor()).toBeNull();
    expect(loadUnsaved(window.localStorage, key)).toEqual(before);
    // A service with nothing left over still opens here.
    tap('4PM');
    await opened('Edit activity · 4PM');
  });
});

describe("the other service's editor closes with no server action under its step back (runsheet 542, issue 759)", () => {
  const client = jest.mocked(awarenessClient);
  /** The other service's own: this one's leaves too when the page is left. */
  const left = () => client.leave.mock.calls.filter(([channelId]) => channelId !== SELF);
  /** history.back() that lands late, noting what had been sent when it was called and as it was about to land. */
  function watchedBack(ms: number, sent: () => number) {
    const real = window.history.back.bind(window.history);
    const seen: number[] = [];
    let landed = false;
    const spy = jest.spyOn(window.history, 'back').mockImplementation(() => {
      seen.push(sent());
      window.addEventListener('popstate', () => setTimeout(() => (landed = true), 0), { once: true });
      setTimeout(() => {
        seen.push(sent());
        real();
      }, ms);
    });
    return { spy, seen, settled: () => waitFor(() => expect(landed).toBe(true)) };
  }
  const announced = () => waitFor(() => expect(client.heartbeat).toHaveBeenCalledWith({ channelId: OTHER, mode: 'editing', editingItemId: ACT.mc2 }));
  async function openOther(...times: string[]) {
    show();
    await compare(...times);
    tap('11AM');
    await opened();
    await announced();
    await settle();
    // The last test's editor, torn down with its page, may only now have sent its own.
    client.leave.mockClear();
  }

  it.each([
    ['Close', async () => { press('Close editor'); }],
    ['Cancel', async () => { press('Cancel'); }],
    ['Escape', async () => { fireEvent.keyDown(titleBox(), { key: 'Escape' }); }],
    ['Save', async () => { type('THEIRS'); await saveEditor(); }],
  ])('sends leave only after the step back of %s has landed', async (_name, leave) => {
    await openOther();
    const back = watchedBack(200, () => left().length);
    await leave();
    await waitFor(() => expect(back.spy).toHaveBeenCalled());
    await back.settled();
    await settle();
    expect(back.seen).toEqual([0, 0]);
    expect(left()).toEqual([[OTHER]]);
  });

  it('opens the editor of a time tapped in the other column while closing, and still sends leave', async () => {
    await openOther('11AM', '4PM');
    const back = watchedBack(300, () => left().length);
    press('Close editor');
    await waitFor(() => expect(back.spy).toHaveBeenCalled());
    tap('4PM');
    await back.settled();
    await opened('Edit activity · 4PM');
    await settle();
    expect(back.seen).toEqual([0, 0]);
    expect(left()).toEqual([[OTHER]]);
  });

  it('sends leave at once when the page is left, also while a step back is still on its way', async () => {
    await openOther();
    const back = watchedBack(500, () => left().length);
    press('Close editor');
    await waitFor(() => expect(back.spy).toHaveBeenCalled());
    expect(left()).toEqual([]);
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(left()).toEqual([[OTHER]]);
    await back.settled();
    await settle();
    expect(left()).toEqual([[OTHER]]);
  });

  /** A Save on its way, and someone else's change read about meanwhile: the read of the plan waits on the Save. */
  async function savingOverAChange() {
    let answer!: (result: SaveDraftResult) => void;
    send.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await openOther();
    mockLoadPlan.mockClear();
    type('THEIRS');
    fireEvent.click(within(editor()!).getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    const quiet = client.getChanges.getMockImplementation()!;
    let told = false;
    client.getChanges.mockImplementation(async (channelId: number) => {
      told ||= channelId === OTHER;
      return {
        success: true,
        available: true,
        currentRevision: 1,
        entries: channelId === OTHER ? [{ channelId, revision: 1, itemId: ACT.mc1, personId: 2, displayName: 'Paolo Reyes', changedAt: '2026-12-13T00:04:00.000Z', kind: 'updated', field: TITLE_FIELD_KEY } as never] : [],
      };
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(told).toBe(true));
    client.getChanges.mockImplementation(quiet);
    return () => act(async () => answer(stored(send.mock.calls[0][0])));
  }
  const reads = () => mockLoadPlan.mock.calls.filter(([channelId]) => channelId === OTHER).length;

  it("does not read the service again for someone else's change once a Save has closed the editor", async () => {
    const saved = await savingOverAChange();
    await saved();
    await waitFor(() => expect(editor()).toBeNull());
    await settle(300);
    expect(reads()).toBe(0);
  });

  it("does not read the service again for someone else's change while the saved editor plays its way out", async () => {
    const restore = phoneWithMotion();
    try {
      const saved = await savingOverAChange();
      const back = watchedBack(200, reads);
      await saved();
      expect(document.querySelector('.v3-ed[inert]')).not.toBeNull();
      // Longer than the read's wait on the Save, shorter than the way out.
      await settle(400);
      expect(reads()).toBe(0);
      await waitFor(() => expect(back.spy).toHaveBeenCalled(), { timeout: 5000 });
      await back.settled();
      expect(back.seen).toEqual([0, 0]);
    } finally {
      restore();
    }
  });
});

describe("the other service's editor closes while a server action of its own is still unanswered (runsheet 542, issue 759)", () => {
  const client = jest.mocked(awarenessClient);
  const ok = { success: true, available: true } as const;
  const left = () => client.leave.mock.calls.filter(([channelId]) => channelId !== SELF);
  /** The answers still owed, so that none is left hanging for the next test. */
  const owed: (() => void)[] = [];
  /** An answer that comes only when the test sends it. */
  const unanswered = <T,>(value: T) => () => new Promise<T>((resolve) => owed.push(() => resolve(value)));
  const answerAll = () => act(async () => owed.splice(0).forEach((send) => send()));
  /** Unanswered for the other service only: this service's own presence polls beside it. */
  const holdBack = <T,>(mock: unknown, value: T) =>
    (mock as jest.Mock).mockImplementation((input: number | { channelId: number }) =>
      (typeof input === 'number' ? input : input.channelId) === SELF ? Promise.resolve(value) : unanswered(value)(),
    );
  const answers = {
    heartbeat: { ...ok, entry: { personId: 7 }, activeUsers: [] },
    getAwareness: { ...ok, awareness: { currentRevision: 0, seenMarker: null } },
    getChanges: { ...ok, currentRevision: 0, entries: [] },
  };
  const usual = { heartbeat: client.heartbeat.getMockImplementation(), getAwareness: client.getAwareness.getMockImplementation(), getChanges: client.getChanges.getMockImplementation() };
  afterEach(async () => {
    await answerAll();
    for (const name of ['heartbeat', 'getAwareness', 'getChanges'] as const) (client[name] as jest.Mock).mockImplementation(usual[name]!);
  });

  /** history.back(), counted and passed on. */
  const backs = () => {
    const real = window.history.back.bind(window.history);
    return jest.spyOn(window.history, 'back').mockImplementation(() => real());
  };
  /** The editor of 11AM open, its presence under way; answers every other read at once. */
  async function openOther(...times: string[]) {
    show();
    await compare(...times);
    await openTapped();
  }
  const table = () => document.querySelector<HTMLElement>('.v3-cmp-xs')!;
  async function openTapped() {
    table().scrollLeft = 37;
    tap('11AM');
    await opened();
    await settle();
    client.leave.mockClear();
  }
  /** The next poll's read stays unanswered: the editor is open with it in flight. */
  async function openWithAPollOut(...times: string[]) {
    await openOther(...times);
    holdBack(client.getChanges, answers.getChanges);
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(owed).toHaveLength(1));
  }
  const closes: [string, () => Promise<void>][] = [
    ['Close', async () => { press('Close editor'); }],
    ['Cancel', async () => { press('Cancel'); }],
    ['Escape', async () => { fireEvent.keyDown(titleBox(), { key: 'Escape' }); }],
    ['Save', async () => { type('THEIRS'); await saveEditor(); }],
  ];
  /** Closed at once on screen, focus back, and no step back until the answer has come. */
  async function closedAndHeld(close: () => Promise<void>, back: jest.SpyInstance) {
    await close();
    await waitFor(() => expect(editor()).toBeNull());
    expect(control()).toHaveFocus();
    // Longer than the 1 s the waits for a step give up at.
    await settle(1_200);
    expect(back).not.toHaveBeenCalled();
    expect(left()).toEqual([]);
    await answerAll();
    await waitFor(() => expect(back).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(left()).toEqual([[OTHER]]));
    await settle();
    expect(window.location.search).toContain('view=compare');
    expect(back).toHaveBeenCalledTimes(1);
  }

  it.each(closes)('holds only the step back of %s for a delayed heartbeat, and starts nothing further', async (_name, close) => {
    holdBack(client.heartbeat, answers.heartbeat);
    await openOther();
    const back = backs();
    client.getAwareness.mockClear();
    await closedAndHeld(close, back);
    // The chain's next call, which the answer would have made.
    expect(client.getAwareness.mock.calls.filter(([channelId]) => channelId === OTHER)).toEqual([]);
  });

  it.each(closes)('holds only the step back of %s for a delayed poll', async (_name, close) => {
    await openWithAPollOut();
    await closedAndHeld(close, backs());
  });

  async function openWithASongReadOut(...times: string[]) {
    // MC2 made a song, whose details are read as its editor opens.
    const other = planOf(OTHER);
    mockPlans[OTHER] = { ...other, activities: other.activities.map((a) => (a.id === ACT.mc2 ? { ...a, songItemId: 555 } : a)) };
    show();
    await compare(...times);
    // Compare has named its songs: the next read is the editor's own.
    await settle();
    mockLoadSong.mockImplementationOnce(unanswered({ success: false as const, song: null }));
    await openTapped();
    expect(owed).toHaveLength(1);
  }

  it.each(closes)('holds only the step back of %s for a delayed song read', async (_name, close) => {
    await openWithASongReadOut();
    await closedAndHeld(close, backs());
  });

  /** The route's client makes one request a tick, `poll`: the editor open with that one unanswered. */
  async function openWithOneRequestOut() {
    const tick = { presence: answers.heartbeat, changes: answers.getChanges };
    const poll = jest.fn(async (input: { channelId: number }) => (input.channelId === SELF ? tick : tick));
    (client as { poll?: unknown }).poll = poll;
    await openOther();
    holdBack(poll, tick);
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(owed).toHaveLength(1));
    return poll;
  }
  afterEach(() => void delete (client as { poll?: unknown }).poll);

  it.each(closes)("holds only the step back of %s for a delayed tick of the route's own poll", async (_name, close) => {
    await openWithOneRequestOut();
    await closedAndHeld(close, backs());
  });

  it.each(closes)('holds only the step back of %s for a delayed awareness read', async (_name, close) => {
    holdBack(client.getAwareness, answers.getAwareness);
    await openOther();
    expect(owed).toHaveLength(1);
    await closedAndHeld(close, backs());
  });

  it('holds the step for a delayed read of the plan, made for a change by someone else', async () => {
    await openOther();
    mockLoadPlan.mockImplementationOnce(unanswered({ success: true as const, plan: planOf(OTHER) }));
    client.getChanges.mockImplementation((async (channelId: number) => ({
      ...answers.getChanges,
      currentRevision: 1,
      entries: channelId === OTHER ? [{ channelId, revision: 1, itemId: ACT.mc1, personId: 2, displayName: 'Paolo Reyes', changedAt: '2026-12-13T00:04:00.000Z', kind: 'updated', field: TITLE_FIELD_KEY }] : [],
    })) as never);
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(owed).toHaveLength(1));
    await closedAndHeld(async () => { press('Close editor'); }, backs());
  });

  it('holds the step for a delayed people search', async () => {
    mockSearchPeople.mockImplementationOnce(unanswered([] as never[]));
    await openOther();
    fireEvent.click(within(editor()!).getAllByRole('button', { name: 'Add person' })[0]);
    fireEvent.change(screen.getByPlaceholderText('Search by name'), { target: { value: 'Pa' } });
    await waitFor(() => expect(owed).toHaveLength(1));
    await closedAndHeld(async () => { press('Close editor'); }, backs());
  });

  it('holds a later step for a leave still unanswered', async () => {
    client.leave.mockImplementationOnce(unanswered({ ...ok, entry: null }) as never);
    await openOther();
      const back = backs();
    press('Close editor');
    await waitFor(() => expect(owed).toHaveLength(1));
    await settle();
    tap('11AM');
    await opened();
    await settle();
    back.mockClear();
    press('Close editor');
    await waitFor(() => expect(editor()).toBeNull());
    await settle(300);
    expect(back).not.toHaveBeenCalled();
    await answerAll();
    await waitFor(() => expect(back).toHaveBeenCalledTimes(1));
  });

  it('makes no further call once an answer comes on the way out, or once the editor has closed', async () => {
    const width = window.innerWidth;
    const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
    let finish!: () => void;
    window.innerWidth = 390;
    try {
      holdBack(client.heartbeat, answers.heartbeat);
      await openOther();
      const finished = new Promise<void>((resolve) => (finish = resolve));
      Element.prototype.animate = () => ({ finished, cancel: () => undefined }) as unknown as Animation;
      client.getAwareness.mockClear();
      press('Close editor');
      expect(document.querySelector('.v3-ed[inert]')).not.toBeNull();
      // The answer comes while the editor is still on its way out: the chain's next call waits.
      await answerAll();
      await settle(200);
      expect(client.getAwareness.mock.calls.filter(([channelId]) => channelId === OTHER)).toEqual([]);
      await act(async () => finish());
      await waitFor(() => expect(editor()).toBeNull());
      await settle(300);
      expect(client.getAwareness.mock.calls.filter(([channelId]) => channelId === OTHER)).toEqual([]);
    } finally {
      window.innerWidth = width;
      if (animate) Object.defineProperty(Element.prototype, 'animate', animate);
      else delete (Element.prototype as { animate?: unknown }).animate;
    }
  });

  it('starts no tick of the poll while the editor plays its way out', async () => {
    const restore = phoneWithMotion();
    try {
      await openOther();
      client.getChanges.mockClear();
      press('Close editor');
      expect(document.querySelector('.v3-ed[inert]')).not.toBeNull();
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
      await settle(300);
      expect(client.getChanges.mock.calls.filter(([channelId]) => channelId === OTHER)).toEqual([]);
      expect(client.heartbeat.mock.calls.filter(([input]) => input.channelId === OTHER)).toHaveLength(1);
    } finally {
      restore();
    }
  });

  const mark = () => (window.history.state as Record<string, unknown> | null)?.[OVERLAY_KEY];

  it.each([
    ['the other column', '4PM', 'Edit activity · 4PM'],
    ["this service's column", '9AM', 'Edit activity · 9AM'],
  ])('opens the editor of a time tapped in %s while the step is held, once, and keeps it', async (_name, time, name) => {
    await openWithAPollOut('11AM', '4PM');
    press('Close editor');
    await waitFor(() => expect(editor()).toBeNull());
    await settle();
    tap(time);
    await settle(1_200);
    await answerAll();
    await opened(name);
    await settle(1_200);
    expect(heading()).toBe(name);
    expect(document.querySelectorAll('.v3-ed')).toHaveLength(1);
    expect(mark()).toBeDefined();
    // One Back closes it and Compare stays.
    await act(async () => window.history.back());
    await waitFor(() => expect(editor()).toBeNull());
    await settle(200);
    expect(window.location.search).toContain('view=compare');
    expect(control()).not.toBeNull();
    // No entry of the first editor is left behind: the next Back leaves Compare.
    await act(async () => window.history.back());
    await waitFor(() => expect(window.location.search).toBe('?view=compare&with=2292'));
  });

  it("makes no second step back after the person's own Back while the step is held, and the router does not hear it", async () => {
    await openWithAPollOut();
    press('Close editor');
    await waitFor(() => expect(editor()).toBeNull());
    await settle();
    const back = backs();
    const router = jest.fn();
    window.addEventListener('popstate', router);
    const real = window.history.go.bind(window.history);
    await act(async () => real(-1));
    await settle(200);
    window.removeEventListener('popstate', router);
    back.mockClear();
    await answerAll();
    await settle(200);
    expect(back).not.toHaveBeenCalled();
    expect(router).not.toHaveBeenCalled();
    expect(window.location.search).toContain('view=compare');
    await waitFor(() => expect(left()).toEqual([[OTHER]]));
    // The next Back leaves Compare.
    await act(async () => real(-1));
    await waitFor(() => expect(screen.getByRole('list', { name: 'Service flow' })).toBeInTheDocument());
  });

  /** 11AM's editor open with one call of the kind out. */
  const late: [string, (...times: string[]) => Promise<void>][] = [
    ['a heartbeat', async (...times) => { holdBack(client.heartbeat, answers.heartbeat); await openOther(...times); }],
    ['a poll', openWithAPollOut],
    ['a song read', openWithASongReadOut],
  ];
  /** The answers come 6 s after the close: the cap has passed by then. */
  async function answerAt6s(closedAt: number) {
    await settle(closedAt + 6_000 - Date.now());
    for (const name of ['heartbeat', 'getAwareness', 'getChanges'] as const) (client[name] as jest.Mock).mockImplementation(usual[name]!);
    await answerAll();
    await settle(300);
  }

  it.each(late)('gives the step back up at the cap for %s answered after 6 s: never made, and Compare stays put', async (_name, openWithOneOut) => {
    await openWithOneOut();
    const box = table();
    box.scrollLeft = 0;
    const search = window.location.search;
    const back = backs();
    const closedAt = Date.now();
    press('Close editor');
    await waitFor(() => expect(editor()).toBeNull());
    // What waits for the step runs as it is given up.
    await waitFor(() => expect(left()).toEqual([[OTHER]]), { timeout: 7_000 });
    expect(Date.now() - closedAt).toBeGreaterThanOrEqual(4_900);
    expect(back).not.toHaveBeenCalled();
    expect(mark()).toBeUndefined();
    await answerAt6s(closedAt);
    expect(back).not.toHaveBeenCalled();
    expect(editor()).toBeNull();
    expect(window.location.search).toBe(search);
    expect(control()).toHaveFocus();
    expect(box.scrollLeft).toBe(37);
    expect(window.scrollTo).not.toHaveBeenCalled();
  }, 20_000);

  it.each(late)('opens a time tapped while held once, at the cap, for %s; closing it once answered steps over its own entry only', async (_name, openWithOneOut) => {
    await openWithOneOut('11AM', '4PM');
    const search = window.location.search;
    const back = backs();
    const closedAt = Date.now();
    press('Close editor');
    await waitFor(() => expect(editor()).toBeNull());
    await settle();
    tap('4PM');
    await settle(4_000);
    expect(editor()).toBeNull();
    await waitFor(() => expect(heading()).toBe('Edit activity · 4PM'), { timeout: 3_000 });
    await answerAt6s(closedAt);
    await opened('Edit activity · 4PM');
    expect(document.querySelectorAll('.v3-ed')).toHaveLength(1);
    expect(back).not.toHaveBeenCalled();
    press('Close editor');
    await waitFor(() => expect(back).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(editor()).toBeNull());
    await settle(300);
    expect(back).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe(search);
    // The accepted cost: one more Back lands on the same Compare, and the one after it leaves.
    await act(async () => window.history.go(-1));
    await settle(200);
    expect(window.location.search).toBe(search);
    await act(async () => window.history.go(-1));
    await waitFor(() => expect(window.location.search).not.toBe(search));
  }, 20_000);
});
