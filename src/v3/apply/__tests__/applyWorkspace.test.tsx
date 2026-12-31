/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import type { ApplyToTargetInput, ReadApplyTargetInput } from '@/lib/v3/apply/types';
import { applyToTarget } from '@/server-actions/v3/apply/applyToTarget';
import { listApplyTargets } from '@/server-actions/v3/apply/listApplyTargets';
import { readApplyTarget } from '@/server-actions/v3/apply/readApplyTarget';
import { saveDraft } from '@/server-actions/v3/plan/saveDraft';
import { saveField } from '@/server-actions/v3/plan/saveField';
import { historyClient } from '@/v3/history/client';
import type { HistoryClient } from '@/v3/history/types';
import { ConnectedWorkspace, type ConnectedWorkspaceProps } from '@/v3/workspace/ConnectedWorkspace';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';

/* Issue 308: the line and the sheet over the real route's workspace, its save actions and the apply actions. */

configure({ asyncUtilTimeout: 4000 });
// A save through the whole workspace takes seconds in jsdom, more on a loaded runner.
jest.setTimeout(120_000);

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/apply/styles', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
// The draft's Save: everything it carries is stored, and listed as the server lists what changed.
jest.mock('@/server-actions/v3/plan/saveDraft', () => ({
  saveDraft: jest.fn(async (input) => jest.requireActual('@/v3/bulk/__fixtures__/harness').storedChanges(input)),
}));
jest.mock('@/server-actions/v3/plan/saveField', () => ({ saveField: jest.fn() }));
jest.mock('@/server-actions/v3/plan/activities', () => ({
  addActivity: jest.fn(),
  moveActivity: jest.fn(),
  duplicateActivity: jest.fn(),
  deleteActivity: jest.fn(),
  restoreActivity: jest.fn(),
}));
jest.mock('@/server-actions/v3/apply/listApplyTargets', () => ({ listApplyTargets: jest.fn() }));
jest.mock('@/server-actions/v3/apply/readApplyTarget', () => ({
  readApplyTarget: jest.fn(async ({ targetChannelId, changes }: ReadApplyTargetInput) => ({
    success: true,
    fits: changes.map((change) => ({
      id: change.id,
      targetItemId: change.itemId,
      seen: change.kind === 'field' ? change.before : change.title,
      ...(targetChannelId === 2293 ? { fit: 'replace', current: 'Offering talk' } : { fit: 'ready' }),
    })),
  })),
}));
jest.mock('@/server-actions/v3/apply/applyToTarget', () => ({ applyToTarget: jest.fn() }));
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: jest.fn(async () => ({ success: false, error: 'no' })) }));
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
// Version history's own server client, and the client the workspace hands it.
jest.mock('@/v3/history/client', () => ({ historyClient: { listChanges: jest.fn(), saveField: jest.fn() } }));
let mockHistory: HistoryClient;
jest.mock('@/v3/history', () => ({
  VersionHistory: ({ client }: { client: HistoryClient }) => {
    mockHistory = client;
    return null;
  },
}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: jest.fn(), refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/services/2291',
}));
jest.mock('@/v3/awareness/client', () => {
  const ok = { success: true, available: true } as const;
  return {
    awarenessClient: {
      heartbeat: jest.fn(async () => ({ ...ok, entry: null, activeUsers: [] })),
      getAwareness: jest.fn(async () => ({
        ...ok,
        awareness: { channelId: 2291, currentRevision: 0, activeUsers: [], seenMarker: null, seenMarkers: [], hasUnseenChanges: false },
      })),
      getChanges: jest.fn(async () => ({ ...ok, currentRevision: 0, entries: [] })),
      markSeen: jest.fn(async () => ({ ...ok, seenMarker: null })),
      leave: jest.fn(async () => ({ ...ok, entry: null })),
    },
  };
});

const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
const TARGETS = [
  { channelId: 2292, name: 'S // 11AM', time: '11AM' },
  { channelId: 2293, name: 'S // 4PM', time: '4PM' },
];

beforeEach(() => {
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  jest.mocked(listApplyTargets).mockReset().mockResolvedValue({ success: true, targets: TARGETS });
  jest.mocked(saveDraft).mockClear();
  jest.mocked(saveField)
    .mockReset()
    .mockImplementation(async (r) => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY }));
  jest.mocked(applyToTarget)
    .mockReset()
    .mockImplementation(async ({ selected }: ApplyToTargetInput) => ({ success: true, outcomes: selected.map(({ id }) => ({ id, status: 'saved' as const })) }));
});

const PROPS: ConnectedWorkspaceProps = {
  plan: fixturePlan({ canEdit: true }),
  title: 'Sunday Service',
  sub: 'Manila',
  songs: {},
  // Far enough ahead that the real campus clock, which the workspace reads, is never on it.
  schedule: { dateKey: '2027-03-07', timeZone: 'Asia/Manila', campusName: 'Manila' },
  clock: { dateKey: '2026-12-13', minutes: 587 },
};
const workspace = (over: Partial<ConnectedWorkspaceProps> = {}) => <ConnectedWorkspace {...PROPS} {...over} />;

// Plain DOM queries: getByRole over the whole workspace takes seconds a call.
const line = () => document.querySelector<HTMLElement>('.v3-ap-line');
const sheet = () =>
  [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((dialog) => dialog.textContent!.includes('Apply to other services')) ?? null;
/** The button with these words, as text or label. */
function button(name: string | RegExp, scope: ParentNode = document.body): HTMLButtonElement {
  const found = queryButton(name, scope);
  if (!found) throw new Error(`no button ${name}`);
  return found;
}
function queryButton(name: string | RegExp, scope: ParentNode = document.body) {
  return [...scope.querySelectorAll('button')].find((one) => {
    const said = (one.getAttribute('aria-label') ?? one.textContent ?? '').trim();
    return typeof name === 'string' ? said === name : name.test(said);
  });
}
const boxes = () => [...sheet()!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
const box = (service: string) => boxes().find((one) => one.closest('label')!.textContent!.trim() === service)!;
const flow = () => document.querySelector<HTMLElement>('[aria-label="Service flow"]')!;
const sent = () => jest.mocked(saveField).mock.calls.map(([input]) => input.value);
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

const saves = () => jest.mocked(saveDraft).mock.calls.length;

/** Renames the activity in the editor, presses Save and waits for its answer. `closes`: false for a Save that stores nothing. */
async function rename(itemId: number, to: string, { closes = true } = {}) {
  const before = saves();
  const row = document.querySelector<HTMLElement>(`[data-flip="a${itemId}"]`)!;
  fireEvent.click(row.querySelector('button[aria-expanded]')!);
  fireEvent.click(button('Edit', row));
  const title = screen.getByLabelText('Title');
  act(() => title.focus());
  fireEvent.change(title, { target: { value: to } });
  await act(async () => {
    fireEvent.click(button('Save', document.querySelector('.v3-ed')!));
  });
  await waitFor(() => expect(saves()).toBe(before + 1));
  if (closes) await waitFor(() => expect(document.querySelector('.v3-ed')).toBeNull());
  await settle();
}

async function review() {
  fireEvent.click(button('Review'));
  await waitFor(() => expect(queryButton(/^Apply 1 change/)).toBeDefined());
}

it('offers nothing on open, and after a confirmed save one line for the other services', async () => {
  render(workspace());
  await settle();
  expect(listApplyTargets).not.toHaveBeenCalled();
  expect(line()).toBeNull();

  await rename(ACT.sermon, 'Sermon part 3');
  await waitFor(() => expect(line()).toHaveTextContent('Apply this change to the 2 other services on Mar 7?'));
  await rename(ACT.mc2, 'Offering');
  expect(line()).toHaveTextContent('Apply these changes to the 2 other services on Mar 7?');
  expect(listApplyTargets).toHaveBeenCalledTimes(1);
});

it('says today on the service’s own date', async () => {
  const now = readCampusClock(new Date(), 'Asia/Manila');
  render(workspace({ schedule: { dateKey: now.dateKey, timeZone: 'Asia/Manila', campusName: 'Manila' }, clock: now, explicitSelection: true }));
  await rename(ACT.sermon, 'Sermon part 3');
  await waitFor(() => expect(line()).toHaveTextContent('to the 2 other services today?'));
});

it.each<[string, () => void]>([
  ['fails', () => jest.mocked(saveDraft).mockResolvedValueOnce({ status: 'failed', reason: 'rock-error', error: 'no' })],
  [
    'is in conflict',
    () =>
      jest.mocked(saveDraft).mockResolvedValueOnce({
        status: 'review',
        items: [],
        conflicts: [{ target: { kind: 'field', itemId: ACT.sermon, field: 'ACTIVITYTITLE' }, itemId: ACT.sermon, kind: 'value', field: 'ACTIVITYTITLE', yours: 'Sermon part 3', theirs: 'Theirs', by: null }],
        newIds: {},
        changes: [],
        history: { recorded: false, reason: 'unchanged' },
      }),
  ],
])('shows no line for a Save that %s', async (_name, arrange) => {
  arrange();
  render(workspace());
  await rename(ACT.sermon, 'Sermon part 3', { closes: false });
  expect(line()).toBeNull();
  expect(listApplyTargets).not.toHaveBeenCalled();
});

it('takes the line away when the value is put back by Undo', async () => {
  render(workspace());
  await rename(ACT.sermon, 'Sermon part 3');
  await waitFor(() => expect(line()).not.toBeNull());
  await act(async () => {
    fireEvent.click(button('Undo'));
  });
  await waitFor(() => expect(line()).toBeNull());
});

it('is not shown while offline, and is there again once back', async () => {
  render(workspace());
  await rename(ACT.sermon, 'Sermon part 3');
  await waitFor(() => expect(line()).not.toBeNull());
  const online = jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
  act(() => void window.dispatchEvent(new Event('offline')));
  expect(line()).toBeNull();
  online.mockReturnValue(true);
  act(() => void window.dispatchEvent(new Event('online')));
  expect(line()).not.toBeNull();
  online.mockRestore();
});

it('is not shown to someone who can no longer edit, or on a template', async () => {
  const view = render(workspace());
  await rename(ACT.sermon, 'Sermon part 3');
  await waitFor(() => expect(line()).not.toBeNull());
  view.rerender(workspace({ plan: fixturePlan({ canEdit: false }) }));
  expect(line()).toBeNull();
  view.unmount();

  jest.mocked(listApplyTargets).mockClear();
  render(workspace({ schedule: { dateKey: null, timeZone: 'Asia/Manila', campusName: 'Manila', template: true } }));
  await rename(ACT.sermon, 'Sermon part 4');
  await waitFor(() => expect(listApplyTargets).toHaveBeenCalled());
  await settle();
  expect(line()).toBeNull();
});

it('is not shown while the order is being rearranged', async () => {
  render(workspace());
  await rename(ACT.sermon, 'Sermon part 3');
  await waitFor(() => expect(line()).not.toBeNull());
  fireEvent.click(button('More actions'));
  fireEvent.click(screen.getByText('Reorder activities'));
  expect(line()).toBeNull();
  fireEvent.click(button('Cancel'));
  expect(line()).not.toBeNull();
});

it('starts empty on another service', async () => {
  const view = render(workspace());
  await rename(ACT.sermon, 'Sermon part 3');
  await waitFor(() => expect(line()).not.toBeNull());
  view.rerender(workspace({ plan: fixturePlan({ canEdit: true, channelId: 2292 }) }));
  await settle();
  expect(line()).toBeNull();
});

it('gives the service an apply was made to no line of its own when its new values arrive', async () => {
  // The second tab: the 11AM service, open while the 9AM one applies to it.
  const eleven = fixturePlan({ canEdit: true, channelId: 2292 });
  const view = render(workspace({ plan: eleven }));
  await settle();
  const applied = {
    ...eleven,
    activities: eleven.activities.map((activity) => (activity.id === 11 ? { ...activity, title: 'Sermon part 3', titleText: 'Sermon part 3' } : activity)),
    loadedAt: '2026-12-13T02:00:00.000Z',
  };
  view.rerender(workspace({ plan: applied }));
  await settle();
  expect(flow()).toHaveTextContent('Sermon part 3');
  expect(line()).toBeNull();
  expect(listApplyTargets).not.toHaveBeenCalled();
  expect(saveField).not.toHaveBeenCalled();
});

it('reviews with everything ticked, warns before replacing, and Escape gives focus back to Review', async () => {
  render(workspace());
  await rename(ACT.sermon, 'Sermon part 3');
  await waitFor(() => expect(line()).not.toBeNull());
  await review();
  const dialog = sheet()!;
  expect(boxes().map((one) => one.checked)).toEqual([true, true, true]);
  expect(dialog).toHaveTextContent('Rename Sermon to Sermon part 3');
  expect(dialog).toHaveTextContent('4PM has “Offering talk”. It will be replaced.');
  expect(applyToTarget).not.toHaveBeenCalled();

  // Unticking a service takes its note with it.
  fireEvent.click(box('4PM'));
  expect(dialog).not.toHaveTextContent('It will be replaced');
  expect(button('Apply 1 change to 1 service', dialog)).toBeEnabled();
  fireEvent.click(box('11AM'));
  expect(button('Apply', dialog)).toBeDisabled();

  fireEvent.keyDown(dialog, { key: 'Escape' });
  await waitFor(() => expect(sheet()).toBeNull());
  expect(line()).not.toBeNull();
  expect(button('Review')).toHaveFocus();
});

it('leaves the Undo keys alone while the sheet is open, and the history as it was after an apply', async () => {
  render(workspace());
  await rename(ACT.sermon, 'Sermon part 3');
  await waitFor(() => expect(line()).not.toBeNull());
  await review();
  await act(async () => {
    fireEvent.keyDown(sheet()!, { key: 'z', ctrlKey: true });
    fireEvent.keyDown(sheet()!, { key: 'z', metaKey: true });
  });
  await settle();
  expect(sent()).toEqual([]);

  await act(async () => {
    fireEvent.click(button('Apply 1 change to 2 services', sheet()!));
  });
  await waitFor(() => expect(screen.getByText('Applied to 11AM and 4PM.')).toBeInTheDocument());
  expect(line()).toBeNull();
  expect(sheet()).toBeNull();
  // The one step the source had is still there, and still only the source's.
  await act(async () => {
    fireEvent.click(button('Undo'));
  });
  await waitFor(() => expect(sent()).toEqual(['Sermon']));
});

it('offers only the next save after a dismiss', async () => {
  render(workspace());
  await rename(ACT.sermon, 'Sermon part 3');
  await waitFor(() => expect(line()).not.toBeNull());
  fireEvent.click(button('Dismiss'));
  expect(line()).toBeNull();
  await rename(ACT.mc2, 'Offering');
  expect(line()).toHaveTextContent('Apply this change');
  await review();
  expect(sheet()).toHaveTextContent('Rename MC2 to Offering');
  expect(sheet()).not.toHaveTextContent('Sermon');
});

it('stays open while applying: no X, Escape or Back', async () => {
  jest.mocked(applyToTarget).mockImplementation(() => new Promise(() => undefined));
  render(workspace());
  await rename(ACT.sermon, 'Sermon part 3');
  await waitFor(() => expect(line()).not.toBeNull());
  await review();
  const path = window.location.pathname;
  await act(async () => {
    fireEvent.click(button('Apply 1 change to 2 services', sheet()!));
  });
  expect(button('Close', sheet()!)).toBeDisabled();
  expect(boxes()).toHaveLength(3);
  // Disabled by their fieldset.
  for (const one of boxes()) expect(one).toBeDisabled();
  fireEvent.keyDown(sheet()!, { key: 'Escape' });
  // Twice: a Back that is refused must keep the sheet's entry, or the next one leaves the page.
  for (let turn = 0; turn < 2; turn += 1) {
    await act(async () => {
      window.history.back();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect((window.history.state as Record<string, unknown> | null)?.__runsheetOverlay).toEqual(expect.any(String));
  }
  await settle();
  expect(sheet()).not.toBeNull();
  expect(window.location.pathname).toBe(path);
});

it('shows what was left and why, and keeps the line when closed', async () => {
  jest.mocked(applyToTarget).mockImplementation(async ({ targetChannelId, selected }) => ({
    success: true,
    outcomes: selected.map(({ id }) =>
      targetChannelId === 2293 ? { id, status: 'left', reason: 'Paolo Reyes is editing this in 4PM. Not applied.' } : { id, status: 'saved' },
    ),
  }));
  render(workspace());
  await rename(ACT.sermon, 'Sermon part 3');
  await waitFor(() => expect(line()).not.toBeNull());
  await review();
  await act(async () => {
    fireEvent.click(button('Apply 1 change to 2 services', sheet()!));
  });
  await waitFor(() => expect(queryButton('Try again')).toBeDefined());
  const dialog = sheet()!;
  expect(dialog).toHaveTextContent('Everything else was applied. 1 change is left.');
  expect(dialog).toHaveTextContent('Paolo Reyes is editing this in 4PM. Not applied.');
  expect(box('11AM')).toBeUndefined();
  fireEvent.click(button('Close', dialog));
  await waitFor(() => expect(sheet()).toBeNull());
  expect(line()).toHaveTextContent('Apply this change to the 4PM service');
});

describe('Restore in Version history', () => {
  const planned = PROPS.plan.activities.find((activity) => activity.id === ACT.sermon)!.title;
  const restore = (value: string, baseValue: string) =>
    act(async () => {
      await mockHistory.saveField({ channelId: 2291, itemId: ACT.sermon, field: 'ACTIVITYTITLE', baseValue, value });
    });

  beforeEach(() => {
    jest.mocked(historyClient.saveField)
      .mockReset()
      .mockImplementation(async (r) => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY }));
  });

  it('updates a listed field to the value it now holds, and drops it once back at the first one', async () => {
    render(workspace());
    await settle();
    await rename(ACT.sermon, 'Sermon part 3');
    await waitFor(() => expect(line()).toHaveTextContent('Apply this change'));

    await restore('Sermon part 2', 'Sermon part 3');
    expect(historyClient.saveField).toHaveBeenCalledTimes(1);
    await review();
    expect(sheet()).toHaveTextContent(`Rename ${planned} to Sermon part 2`);
    fireEvent.click(button('Close', sheet()!));

    await restore(planned, 'Sermon part 2');
    expect(line()).toBeNull();
  });

  it('never raises an offer by restoring a field that is not on the list', async () => {
    render(workspace());
    await settle();
    await restore('Sermon part 2', planned);
    await settle();
    expect(listApplyTargets).not.toHaveBeenCalled();
    expect(line()).toBeNull();

    // A later listed change does not bring the restored field with it.
    await rename(ACT.wrapUp, 'Send off');
    await waitFor(() => expect(line()).toHaveTextContent('Apply this change'));
  });

  // The other services still know the activity by its first name: losing the rename would stop them matching it.
  it('keeps the last confirmed value, and the rename to match by, when a later restore gets no answer', async () => {
    render(workspace());
    await settle();
    await rename(ACT.sermon, 'Sermon part 3');
    await waitFor(() => expect(line()).toHaveTextContent('Apply this change'));
    await restore('Sermon part 2', 'Sermon part 3');

    jest.mocked(historyClient.saveField).mockRejectedValueOnce(new Error('offline'));
    await expect(restore(planned, 'Sermon part 2')).rejects.toThrow('offline');

    jest.mocked(readApplyTarget).mockClear();
    await review();
    expect(sheet()).toHaveTextContent(`Rename ${planned} to Sermon part 2`);
    expect(jest.mocked(readApplyTarget).mock.calls[0][0].changes).toEqual([
      expect.objectContaining({ field: 'ACTIVITYTITLE', before: planned, after: 'Sermon part 2' }),
    ]);
  });

});
