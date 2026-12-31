/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { openDraftDevice, type DraftDevice, type DraftRecord } from '@/v3/draft/device/store';
import { askToLeave } from '@/v3/draft/leave/guard';
import { applyDraft, createDraft, type DraftOp } from '@/v3/draft/model';
import type { TabChannel } from '@/v3/draft/tabs';
import { createDraftController } from '@/v3/draft/useRunsheetDraft';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { editor, openEditorOn, PERSON, Screen, type, world, type World } from '../__fixtures__/cardsDraft';
import { ACT } from '../fixtures/data';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

/* Runsheet 542: leaving with Discard, coming back to a draft, two tabs, and Review in both views. */

// Loaded when called: with the change's source taken away, a test then fails as a test, not as a file that cannot load.
const createDraftTabs = (...args: Parameters<typeof import('@/v3/draft/tabs').createDraftTabs>) => jest.requireActual<typeof import('@/v3/draft/tabs')>('@/v3/draft/tabs').createDraftTabs(...args);

const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)));
const found = () => screen.findByRole('dialog', { name: 'Pick up your unsaved changes?' });

beforeEach(() => window.history.replaceState(null, '', '/'));

const newDevice = () => openDraftDevice(createFakeIndexedDb());

/** The plan as a later read of the server holds it: `change` applied to its rows. */
function later(w: World, change: (rows: World['plan']['activities']) => World['plan']['activities']) {
  return { ...w.plan, loadedAt: '2026-12-13T02:30:00.000Z', activities: change(w.plan.activities) };
}

/** Sign out: the way out runs only once the draft is gone from the device. */
it('Discard on the way out waits until the device no longer holds the draft', async () => {
  const device = await newDevice();
  const w = world({ identity: true, device });
  render(<Screen world={w} />);
  await tick();
  openEditorOn('MC2');
  type('Title', 'MC2 and offering');
  await waitFor(async () => expect(await device.load(PERSON, w.plan.channelId)).not.toBeNull());
  // A slow device: the way out must not run ahead of it.
  const remove = device.remove.bind(device);
  jest.spyOn(device, 'remove').mockImplementation(async (...args) => {
    await new Promise((resolve) => setTimeout(resolve, 60));
    return remove(...args);
  });

  let atExit: Promise<DraftRecord | null> | undefined;
  act(() =>
    askToLeave(() => {
      atExit = device.load(PERSON, w.plan.channelId);
    }),
  );
  fireEvent.click(within(await screen.findByRole('dialog', { name: /^Save changes/ })).getByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(atExit).toBeDefined());
  expect(await atExit).toBeNull();
  expect(w.requests()).toBe(0);
});

/** Leaves one unsaved duration of MC2 on the device, made in the given view. */
async function leftBehind(device: DraftDevice, view: 'Cards' | 'Table') {
  const w = world({ identity: true, device });
  render(<Screen world={w} />);
  await tick();
  if (view === 'Table') {
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    const box = within(screen.getByRole('table', { name: 'Table grid' })).getByRole('textbox', { name: 'Duration, MC2' });
    const cell = box.closest<HTMLElement>('td, th')!;
    act(() => cell.focus());
    fireEvent.keyDown(cell, { key: 'F2' });
    fireEvent.change(box, { target: { value: '7' } });
    fireEvent.keyDown(box, { key: 'Enter' });
  } else {
    openEditorOn('MC2');
    type('Duration', '7');
  }
  await waitFor(async () => expect(await device.load(PERSON, w.plan.channelId)).not.toBeNull());
  cleanup();
  window.history.replaceState(null, '', '/');
  return w;
}

it.each(['Cards', 'Table'] as const)('a found draft from %s over a cell someone saved since goes to Review, not over it', async (view) => {
  const device = await newDevice();
  const w = await leftBehind(device, view);
  const plan = later(w, (rows) => rows.map((row) => (row.id === ACT.mc2 ? { ...row, durationMinutes: 6 } : row)));
  render(<Screen world={w} plan={plan} />);
  fireEvent.click(within(await found()).getByRole('button', { name: 'Continue' }));
  await tick();
  expect(document.body.textContent).toContain('to review');
  if (view === 'Table') {
    const bar = document.querySelector<HTMLElement>('.v3-dbar')!;
    expect(within(bar).queryByRole('button', { name: 'Save' })).toBeNull();
    fireEvent.click(within(bar).getByRole('button', { name: 'Review' }));
    expect(await screen.findByRole('dialog', { name: '1 change to review' })).toHaveTextContent('MC2');
  } else {
    // In Cards the one row opens in the editor, with both values under the field.
    expect(within(editor()!).getByRole('button', { name: 'Keep mine' })).toBeInTheDocument();
  }
  // Ctrl+S where each view hears it.
  const heard = view === 'Table' ? document.body : within(editor()!).getByRole('textbox', { name: 'Title' });
  await act(async () => void fireEvent.keyDown(heard, { key: 's', ctrlKey: true }));
  expect(w.send).not.toHaveBeenCalled();
});

describe.each(['Cards', 'Table'] as const)('Review in %s', (view) => {
  it('asks about a cell, a row they deleted, a row deleted here that they changed, and a row moved two ways', async () => {
    const device = await newDevice();
    const w = world({ identity: true, device });
    // Made over the plan as it was: the four kinds of change.
    const ops: DraftOp[] = [
      { kind: 'set', id: ACT.mc1, field: 'DURATION', value: '4' },
      { kind: 'set', id: ACT.justAMinute, field: 'DURATION', value: '2' },
      { kind: 'delete', id: ACT.sermon },
      { kind: 'move', id: ACT.mc2, after: ACT.mc1 },
    ];
    const draft = ops.reduce((now, op) => applyDraft(w.plan, now, op), createDraft(w.plan));
    await device.save(PERSON, draft, view === 'Table' ? 'table' : 'cards');
    const plan = later(w, (rows) => {
      const moved = rows.find((row) => row.id === ACT.mc2)!;
      const rest = rows
        .filter((row) => row.id !== ACT.justAMinute && row.id !== ACT.mc2)
        .map((row) => (row.id === ACT.mc1 ? { ...row, durationMinutes: 8 } : row.id === ACT.sermon ? { ...row, durationMinutes: 50 } : row));
      return [moved, ...rest];
    });

    render(<Screen world={w} plan={plan} />);
    fireEvent.click(within(await found()).getByRole('button', { name: 'Continue' }));
    await tick();
    if (view === 'Table') fireEvent.click(within(document.querySelector<HTMLElement>('.v3-dbar')!).getByRole('button', { name: 'Review' }));
    else fireEvent.click(screen.getAllByRole('button', { name: /to review/ })[0]);
    const review = await screen.findByRole('dialog', { name: '4 changes to review' });
    expect(within(review).getAllByRole('radiogroup')).toHaveLength(4);
    expect(within(review).getByRole('button', { name: /^Save/ })).toBeDisabled();
    expect(w.send).not.toHaveBeenCalled();
  });
});

/** Two tabs of one browser: what one posts the other hears. */
function browser() {
  const pages: Array<Set<(event: Event) => void>> = [];
  return (id: string) => {
    const own = new Set<(event: Event) => void>();
    pages.push(own);
    const channel = {
      postMessage: (data: unknown) => {
        for (const other of pages) if (other !== own) for (const hear of other) setTimeout(() => hear({ data } as unknown as Event), 0);
      },
      addEventListener: (_type: string, hear: (event: Event) => void) => void own.add(hear),
      removeEventListener: (_type: string, hear: (event: Event) => void) => void own.delete(hear),
    };
    return createDraftTabs(channel as unknown as TabChannel, undefined, id);
  };
}

// The other tab is a controller, not a second screen: two screens in one jsdom window would share one history,
// which two tabs never do, and one's Back steps would close the other's dialog.
it('the first tab says its draft moved, closes the editor and adds nothing', async () => {
  const device = await newDevice();
  const tab = browser();
  const one = world({ identity: true, device });
  const two = world({ identity: true, device });
  one.host.tabs = tab('a');
  const first = render(<Screen world={one} />);
  await tick();
  openEditorOn('MC2');
  type('Title', 'MC2 and offering');
  await tick();

  const second = createDraftController({ plan: two.plan, identity: PERSON, view: 'cards', send: two.send, device: async () => device, tabs: tab('b') });
  second.listen();
  await second.load();
  expect(second.getSnapshot().found).not.toBeNull();
  await act(async () => void (await second.continueFound()));
  await tick();

  const notice = within(first.container).getByRole('dialog', { name: 'Your unsaved changes moved to another tab' });
  expect(notice).toHaveTextContent('Editing is off here until they are saved or discarded there. If that tab is closed, reload this page to pick them up.');
  expect(first.container.querySelector('.v3-ed')).toBeNull();
  fireEvent.click(within(notice).getByRole('button', { name: 'OK' }));
  expect(within(first.container).getByRole('button', { name: 'Open in another tab' })).toBeInTheDocument();
  const rows = () => first.container.querySelectorAll('.v3-ws-item').length;
  const before = rows();
  fireEvent.click(within(first.container).getAllByRole('button', { name: 'Add activity' })[0]);
  expect(rows()).toBe(before);
  expect(within(first.container).getByRole('dialog', { name: 'Your unsaved changes moved to another tab' })).toBeInTheDocument();
  expect(one.requests()).toBe(0);

  // Undo changes nothing here either, and says so again (issue 559).
  fireEvent.click(within(first.container).getByRole('button', { name: 'OK' }));
  fireEvent.click(within(first.container).getByRole('button', { name: 'Table' }));
  await tick();
  fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
  await tick();
  expect(within(first.container).getByRole('dialog', { name: 'Your unsaved changes moved to another tab' })).toBeInTheDocument();
  expect(one.requests()).toBe(0);
  fireEvent.click(within(first.container).getByRole('button', { name: 'OK' }));

  // The other tab saves it, once, and this one may edit again.
  await act(async () => void (await second.save()));
  await tick();
  expect(two.send).toHaveBeenCalledTimes(1);
  expect(within(first.container).queryByRole('button', { name: 'Open in another tab' })).toBeNull();
  expect(one.requests()).toBe(0);
});
