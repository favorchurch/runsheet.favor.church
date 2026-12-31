/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { loadStyles } from '@/v3/editor/useStyledLayout';
import { useMemo, type ComponentProps } from 'react';
import { FIXTURE_NOW, fixtureServiceApi, sourcePlan } from '@/v3/actions/fixtures/data';
import { useCompareSet } from '@/v3/actions/useCompareSet';
import { barText, clearMedia, keepingDevice, mockMedia, saveBar, sentCells } from '@/v3/bulk/__fixtures__/harness';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { stored } from '@/v3/workspace/__fixtures__/cardsDraft';
import { fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { OfflineWorkspace, type OfflineServer } from '../OfflineWorkspace';
import { OfflineStore, createMemoryArea } from '../store';

/*
 * Issue 520 (S1) said a slow save in a notice strip over the table. Since runsheet 542 nothing is sent without a
 * press: the Table's bar, which stays on screen, says the Save is on its way, and there is no strip.
 */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('../styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const MARA = { personId: 4021, campus: 'MNL' };
const HISTORY = { recorded: false, reason: 'unconfigured' } as const;

type Send = (input: SaveDraftInput) => Promise<SaveDraftResult>;
const storedAtOnce: Send = async (input) => stored(input);
/** A Save that answers after `ms`. */
const after =
  (ms: number): Send =>
  (input) =>
    new Promise((resolve) => window.setTimeout(() => resolve(stored(input)), ms));
const never: Send = () => new Promise(() => undefined);

/** The workspace with the same-day compare set the real route hands it. */
function Compared(props: ComponentProps<typeof OfflineWorkspace>) {
  const api = useMemo(() => fixtureServiceApi(), []);
  const compare = useCompareSet({ plan: props.plan as ReturnType<typeof fixturePlan>, api, now: FIXTURE_NOW, offline: false });
  return <OfflineWorkspace {...props} compare={compare} />;
}

function setup({ send = never, offline = false, compared = false, canEdit = true }: { send?: Send; offline?: boolean; compared?: boolean; canEdit?: boolean } = {}) {
  const plan = compared ? sourcePlan(true) : fixturePlan({ canEdit });
  const Workspace = compared ? Compared : OfflineWorkspace;
  const server: OfflineServer = {
    saveField: jest.fn(async (r) => ({ status: 'saved' as const, itemId: r.itemId, field: r.field, value: r.value, history: HISTORY })),
    actions: { ...fixtureActions(plan), refresh: jest.fn() },
    applyBatch: jest.fn(async () => ({ success: true, results: [] })),
    loadPlan: jest.fn(async () => plan),
  };
  const sent = jest.fn(send);
  const props = {
    plan,
    title: 'Sunday Service',
    sub: 'Sun 13 Dec · Manila',
    identity: MARA,
    server,
    store: new OfflineStore(createMemoryArea()),
    draft: offline ? { identity: MARA, device: keepingDevice(), tabs: null, send: sent } : { identity: null, tabs: null, send: sent },
    debounceMs: 5,
  };
  const view = render(<Workspace {...props} offline={offline} />);
  return { server, send: sent, goOnline: () => view.rerender(<Workspace {...props} offline={false} />) };
}

const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const choose = (name: 'Cards' | 'Table') => fireEvent.click(screen.getByRole('button', { name }));
function type(row: string, value: string) {
  const box = within(screen.getByRole('table', { name: 'Table grid' })).getByRole('textbox', { name: 'Duration, ' + row });
  act(() => box.focus());
  fireEvent.change(box, { target: { value } });
}
const press = (name: string) => fireEvent.click(within(saveBar()).getByRole('button', { name }));
const strips = () => Array.from(document.querySelectorAll<HTMLElement>('.v3-off-strip'));

// As after a moment on the page: the Table then shows at the press (issue 545).
beforeAll(() => loadStyles());

beforeEach(() => {
  jest.useFakeTimers();
  mockMedia({});
  window.localStorage.clear();
  // The view is kept in the address: every test starts on Cards.
  window.history.replaceState(null, '', '/');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  clearMedia();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('a slow Save in the Table view', () => {
  it('is said by the bar from the press until the answer, however long, with no strip', async () => {
    const { send } = setup();
    choose('Table');
    type('MC2', '7');
    await wait(10_000);
    // Nothing is on its way before the press.
    expect(send).not.toHaveBeenCalled();
    expect(barText()).toBe('1 change not saved');
    press('Save');
    await wait(10_000);
    expect(barText()).toBe('Saving 1 change');
    expect(strips()).toHaveLength(0);
    expect(screen.queryByText(/Stay on this page/)).toBeNull();
  });

  it('gives way to Saved when the answer comes', async () => {
    setup({ send: after(5000) });
    choose('Table');
    type('MC2', '7');
    press('Save');
    await wait(3000);
    expect(barText()).toBe('Saving 1 change');
    await wait(2100);
    expect(barText()).toBe('Saved');
    expect(strips()).toHaveLength(0);
  });

  it('gives the count for more than one', async () => {
    const { send } = setup();
    choose('Table');
    type('MC2', '7');
    type('MC1', '8');
    expect(barText()).toBe('2 changes not saved');
    press('Save');
    await wait(3000);
    expect(barText()).toBe('Saving 2 changes');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('sends nothing while typing goes on, however long', async () => {
    const { send, server } = setup({ send: storedAtOnce });
    choose('Table');
    for (let i = 0; i < 40; i++) {
      type('MC2', String((i % 9) + 1));
      await wait(200);
      expect(strips()).toHaveLength(0);
    }
    expect(send).not.toHaveBeenCalled();
    expect(server.saveField).not.toHaveBeenCalled();
  });

  it('says a Save that got no answer, with Try again', async () => {
    const { send } = setup({ send: () => new Promise((_, reject) => window.setTimeout(() => reject(new Error('gone')), 4000)) });
    choose('Table');
    type('MC2', '7');
    press('Save');
    await wait(4100);
    expect(barText()).toMatch(/^Could not save/);
    expect(within(saveBar()).getByRole('button', { name: 'Try again' })).toBeEnabled();
    press('Try again');
    await wait(4100);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('offers no restore strip over the table', async () => {
    setup();
    choose('Table');
    await wait(1);
    type('MC2', '7');
    await wait(5000);
    expect(screen.queryByRole('button', { name: 'Restore unsaved changes' })).not.toBeInTheDocument();
    expect(strips()).toHaveLength(0);
  });

  it('asks before a look at Cards, keeps the draft on Keep editing, and draws no strip in either view', async () => {
    const { send } = setup();
    const answer = async (button: string) => {
      choose('Cards');
      await wait(100);
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Save 1 change?' })).getByRole('button', { name: button }));
      await wait(4000);
    };
    choose('Table');
    type('MC2', '7');
    await answer('Keep editing');
    expect(barText()).toBe('1 change not saved');
    expect(strips()).toHaveLength(0);
    await answer('Discard');
    expect(screen.getByRole('list', { name: 'Service flow' })).toBeInTheDocument();
    expect(strips()).toHaveLength(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('asks before a compare takes the place of a draft, and keeps the draft', async () => {
    const { send } = setup({ compared: true });
    choose('Table');
    type('MC2', '7');
    await wait(1);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Compare' }));
    await wait(100);
    fireEvent.click(within(screen.getByRole('dialog', { name: /^Save / })).getByRole('button', { name: 'Keep editing' }));
    await wait(100);
    expect(document.querySelector('.v3-bk-wrap')).not.toBeNull();
    expect(barText()).toBe('1 change not saved');
    expect(send).not.toHaveBeenCalled();
  });

  it('sends nothing on reconnecting, and offers Save then', async () => {
    const { send, server, goOnline } = setup({ offline: true });
    // Nothing is typed before the device copy has been read.
    await wait(0);
    choose('Table');
    type('MC2', '7');
    await wait(100);
    expect(barText()).toBe('1 change · offline, kept on this device');
    expect(strips()).toHaveLength(0);
    goOnline();
    await wait(5000);
    expect(send).not.toHaveBeenCalled();
    expect(server.applyBatch).not.toHaveBeenCalled();
    expect(barText()).toBe('1 change not saved');
    press('Save');
    await wait(100);
    expect(sentCells(send)).toEqual([expect.objectContaining({ field: 'DURATION', value: '7' })]);
  });

  it('keeps a viewer\'s offline strip over the table and inside the header in Cards, one only', async () => {
    setup({ offline: true, canEdit: false });
    await wait(1);
    expect(strips()).toHaveLength(1);
    expect(strips()[0].closest('.v3-ws-top')).not.toBeNull();
    choose('Table');
    await wait(1);
    expect(strips()).toHaveLength(1);
    expect(strips()[0].closest('.v3-bk-strip')).not.toBeNull();
    choose('Cards');
    await wait(1);
    expect(strips()).toHaveLength(1);
    expect(strips()[0].closest('.v3-ws-top')).not.toBeNull();
  });
});
