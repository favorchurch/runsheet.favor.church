/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { noteReceived } from '@/lib/v3/plan/rosterAge';
import { toCachedServicePlan } from '@/v3/offline/store';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { rememberDay } from '@/v3/service-day/day';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { forgetLoadedAheadForTests, noteLoadedAhead, wasLoadedAhead } from '@/v3/workspace/loadedAhead';

/* Issue 644: names over 30 seconds old when a runsheet the browser held is opened are read once more, and marked meanwhile. */
const mockRefresh = jest.fn();
const mockPrefetch = jest.fn();
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: jest.fn() }));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/server-actions/v3/plan/activities', () => ({}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh, prefetch: mockPrefetch, push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/services/2291',
}));
jest.mock('@/v3/awareness/client', () => {
  const none = async () => ({ success: true, available: false });
  return { awarenessClient: { heartbeat: none, getAwareness: none, getChanges: none, markSeen: none, leave: none } };
});

const NOW = new Date('2026-12-13T02:00:00.000Z');
const plan = (name: string, age = 0): ServicePlan => {
  const base = fixturePlan({ canEdit: true });
  return { ...base, rosterAgeMs: age, keyRoles: base.keyRoles.map((role, i) => (i === 0 ? { ...role, state: 'linked', value: name, people: undefined } : role)) };
};
const element = (shown: ServicePlan) => (
  <ConnectedWorkspace
    plan={shown}
    title="Sunday Service"
    sub="Manila"
    songs={{}}
    schedule={{ dateKey: '2026-12-20', timeZone: 'Asia/Manila', campusName: 'Manila' }}
    clock={{ dateKey: '2026-12-13', minutes: 600 }}
  />
);
const settle = () => act(async () => {
  for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
});
const read = jest.mocked(getServicePlan);
const marks = (text: RegExp) => screen.queryAllByText(text).length;
const pickers = () => screen.queryAllByRole('button', { name: /\. Change$/ }).length;

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  read.mockReset();
  forgetLoadedAheadForTests();
  mockRefresh.mockReset();
  window.scrollTo = jest.fn();
});
afterEach(() => jest.useRealTimers());

/** A plan that was asked for this many seconds before it is opened. */
function heldFor(seconds: number, age = 0): ServicePlan {
  const held = plan('Old Name', age);
  noteReceived(held, Date.now() - seconds * 1000);
  return held;
}

it('shows the runsheet at once with the old names marked, reads once, and then shows the new ones', async () => {
  let answer!: (result: Awaited<ReturnType<typeof getServicePlan>>) => void;
  read.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  const view = render(element(heldFor(25, 10_000)));
  // In the first paint, before any effect of the read.
  expect(marks(/Getting the latest\.$/)).toBeGreaterThan(0);
  expect(screen.getByRole('list', { name: 'Service flow' })).toBeInTheDocument();
  expect(screen.queryAllByText(/8 of 10|9 of 10/)).toHaveLength(0);
  expect(pickers()).toBe(0);
  await settle();
  expect(read.mock.calls).toEqual([[2291]]);

  await act(async () => answer({ success: true, plan: plan('New Name', 45_000) }));
  await settle();
  expect(marks(/New Name/)).toBeGreaterThan(0);
  expect(marks(/Old Name/)).toBe(0);
  expect(marks(/Getting the latest\.$/)).toBe(0);
  expect(pickers()).toBeGreaterThan(0);
  // The answer was itself slow: it is still not read again.
  view.rerender(element(heldFor(0)));
  await settle();
  expect(read).toHaveBeenCalledTimes(1);
});

it.each([['opened normally', 0, 29_000], ['held for less than 30 seconds in all', 20, 9_000]])('reads nothing again for a runsheet %s, however long it stays open', async (_how, seconds, age) => {
  const shown = heldFor(seconds, age);
  const view = render(element(shown));
  await settle();
  jest.setSystemTime(Date.now() + 600_000);
  view.rerender(element(shown));
  await settle();
  expect(read).not.toHaveBeenCalled();
  expect(marks(/Getting the latest\.$/)).toBe(0);

  // Back to it from the browser's memory: the same plan, and now old.
  view.unmount();
  read.mockResolvedValue({ success: true, plan: plan('New Name') });
  render(element(shown));
  await settle();
  expect(read).toHaveBeenCalledTimes(1);
  expect(marks(/New Name/)).toBeGreaterThan(0);
});

it('says that the names are still the old ones when they cannot be read, and asks no further', async () => {
  read.mockRejectedValue(new Error('offline'));
  render(element(heldFor(60)));
  await settle();
  expect(marks(/^From .* Could not get the latest\.$/)).toBeGreaterThan(0);
  expect(marks(/Old Name/)).toBeGreaterThan(0);
  expect(read).toHaveBeenCalledTimes(1);
  expect(mockRefresh).not.toHaveBeenCalled();
});

it('has the page read again when the person may not see the runsheet any more', async () => {
  read.mockResolvedValue({ success: false, error: 'gone', notFound: true });
  render(element(heldFor(60)));
  await settle();
  expect(read).toHaveBeenCalledTimes(1);
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  expect(screen.getByText('You do not have access to this runsheet.')).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Service flow' })).not.toBeInTheDocument();
});

/** What only someone who may edit sees. */
const NOTE = 'Restricted outline.pdf';
const withNote = (shown: ServicePlan): ServicePlan => ({ ...shown, preacherNotes: [{ name: NOTE, path: 'x/outline.pdf', size: 10, uploadedAt: NOW.toISOString() }] });
const heldWithNote = () => {
  const held = withNote(plan('Old Name'));
  noteReceived(held, Date.now() - 60_000);
  return held;
};
const notes = () => screen.queryAllByText(new RegExp(NOTE)).length;
const editControls = () => screen.queryAllByRole('button', { name: /\. Change$|^Add activity/ }).length;

it.each(['Unauthorized: Authentication required.', 'You do not have access to runsheets.'])('takes the notes and the edit controls away and has the page read again on a refusal that does not say "not found": %s', async (error) => {
  read.mockResolvedValue({ success: false, error });
  const view = render(element(heldWithNote()));
  expect(notes()).toBeGreaterThan(0);
  expect(editControls()).toBeGreaterThan(0);
  await settle();
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  expect(notes()).toBe(0);
  expect(editControls()).toBe(0);
  expect(marks(/Could not get the latest\.$/)).toBe(0);

  // The page came back after all, freshly read: nothing is asked again.
  view.rerender(element(withNote(plan('New Name', 29_000))));
  await settle();
  expect(notes()).toBeGreaterThan(0);
  expect(read).toHaveBeenCalledTimes(1);
  expect(mockRefresh).toHaveBeenCalledTimes(1);
});

it('keeps the runsheet as it is when the access could not be checked', async () => {
  read.mockResolvedValue({ success: false, error: 'Could not verify your access to this runsheet right now. Please try again.' });
  render(element(heldWithNote()));
  await settle();
  expect(mockRefresh).not.toHaveBeenCalled();
  expect(notes()).toBeGreaterThan(0);
  expect(marks(/Could not get the latest\.$/)).toBeGreaterThan(0);
});

it('takes the notes and the edit controls from someone who may only view now, and has the page read again once', async () => {
  const viewer = (age: number): ServicePlan => ({ ...plan('New Name', age), canEdit: false, preacherNotes: undefined });
  read.mockResolvedValue({ success: true, plan: viewer(0) });
  const view = render(element(heldWithNote()));
  expect(notes()).toBeGreaterThan(0);
  expect(editControls()).toBeGreaterThan(0);
  await settle();
  expect(marks(/New Name/)).toBeGreaterThan(0);
  expect(notes()).toBe(0);
  expect(editControls()).toBe(0);
  expect(mockRefresh).toHaveBeenCalledTimes(1);

  view.rerender(element(viewer(29_000)));
  await settle();
  expect(read).toHaveBeenCalledTimes(1);
  expect(mockRefresh).toHaveBeenCalledTimes(1);
});

it('has the page read again for someone who may edit now, and only then lets them', async () => {
  const held = { ...plan('Old Name'), canEdit: false, preacherNotes: undefined };
  noteReceived(held, Date.now() - 60_000);
  read.mockResolvedValue({ success: true, plan: plan('New Name') });
  render(element(held));
  await settle();
  expect(marks(/New Name/)).toBeGreaterThan(0);
  expect(editControls()).toBe(0);
  expect(mockRefresh).toHaveBeenCalledTimes(1);
});

describe.each(['/services/2291?from=home', '/runsheet?service=2291'])('a runsheet loaded ahead under 30 seconds ago, from %s', (address) => {
  const heldNew = () => {
    const held = withNote(plan('Old Name'));
    noteReceived(held, Date.now() - 5_000);
    return held;
  };
  beforeEach(() => noteLoadedAhead(address));

  it('opens at once without a mark, and is checked once in silence', async () => {
    read.mockResolvedValue({ success: true, plan: plan('New Name') });
    const view = render(element(heldNew()));
    expect(screen.getByRole('list', { name: 'Service flow' })).toBeInTheDocument();
    expect(marks(/Getting the latest\.$/)).toBe(0);
    expect(pickers()).toBeGreaterThan(0);
    await settle();
    expect(read.mock.calls).toEqual([[2291]]);
    expect(marks(/Old Name/)).toBeGreaterThan(0);
    expect(mockRefresh).not.toHaveBeenCalled();
    // A page the server sent later, after a save say, was read just then.
    view.rerender(element(plan('Later Name')));
    await settle();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('closes when the person may not see it any more, and stays closed when opened again', async () => {
    read.mockResolvedValue({ success: false, error: 'gone', notFound: true });
    const held = heldNew();
    const view = render(element(held));
    await settle();
    expect(screen.getByText('You do not have access to this runsheet.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Service flow' })).not.toBeInTheDocument();
    expect(notes()).toBe(0);
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    view.unmount();
    render(element(held));
    expect(screen.queryByRole('list', { name: 'Service flow' })).not.toBeInTheDocument();
  });

  it('takes the notes and the edit controls from someone who may only view now', async () => {
    read.mockResolvedValue({ success: true, plan: { ...plan('New Name'), canEdit: false, preacherNotes: undefined } });
    render(element(heldNew()));
    expect(notes()).toBeGreaterThan(0);
    await settle();
    expect(notes()).toBe(0);
    expect(editControls()).toBe(0);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('says nothing and stays open when the check could not be made', async () => {
    read.mockRejectedValue(new Error('offline'));
    render(element(heldNew()));
    await settle();
    expect(read).toHaveBeenCalledTimes(1);
    expect(marks(/Could not get the latest\.$/)).toBe(0);
    expect(notes()).toBeGreaterThan(0);
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});

it('counts a service whose page a tab of the day read ahead as loaded ahead', async () => {
  rememberDay(2291, [{ channelId: 2291, text: '10AM' }, { channelId: 2292, text: '4PM' }]);
  render(element(heldFor(0)));
  expect(wasLoadedAhead(2292)).toBe(false);
  // The tabs of the day are in the Table alone, and their addresses open the Table.
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  fireEvent.focus(screen.getByRole('link', { name: '4PM' }));
  expect(mockPrefetch).toHaveBeenCalledWith('/services/2292?view=bulk', expect.anything());
  expect(wasLoadedAhead(2292)).toBe(true);
  expect(wasLoadedAhead(2291)).toBe(false);
  await settle();
  rememberDay(2291, []);
});

it('keeps neither the age nor the incomplete mark on the device', () => {
  const kept = toCachedServicePlan({ ...plan('A', 5), readIncomplete: true });
  expect(kept).not.toHaveProperty('rosterAgeMs');
  expect(kept).not.toHaveProperty('readIncomplete');
});
