/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useMemo, type ComponentProps } from 'react';
import { FIXTURE_NOW, fixtureServiceApi, sourcePlan } from '@/v3/actions/fixtures/data';
import { useCompareSet } from '@/v3/actions/useCompareSet';
import { clearMedia, mockMedia } from '@/v3/bulk/__fixtures__/harness';
import { saveUnsaved, unsavedKey } from '@/v3/sync/unsavedStore';
import { ACT, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { OfflineWorkspace, type OfflineServer } from '../OfflineWorkspace';
import { OfflineStore, createMemoryArea } from '../store';

/*
 * Issue 520 (S1): the Table view's header scrolls away, so a save still running 3 seconds after it was sent is said in
 * the notice strip, which stays at the top of the table.
 */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('../styles', () => ({}));

const MARA = { personId: 4021, campus: 'MNL' };
const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
const SLOW_ONE = '1 change is not saved yet. Stay on this page until it says Saved.';
const DEBOUNCE = 5;

type Save = OfflineServer['saveField'];
const saved: Save = async (r) => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY });
/** A save that answers after `ms`. */
const after =
  (ms: number): Save =>
  (r) =>
    new Promise((resolve) => window.setTimeout(() => resolve(saved(r)), ms));

/** The workspace with the same-day compare set the real route hands it. */
function Compared(props: ComponentProps<typeof OfflineWorkspace>) {
  const api = useMemo(() => fixtureServiceApi(), []);
  const compare = useCompareSet({ plan: props.plan as ReturnType<typeof fixturePlan>, api, now: FIXTURE_NOW, offline: false });
  return <OfflineWorkspace {...props} compare={compare} />;
}

function setup({ save = () => new Promise(() => undefined), offline = false, applyBatch, compared = false }: { save?: Save; offline?: boolean; applyBatch?: OfflineServer['applyBatch']; compared?: boolean } = {}) {
  const plan = compared ? sourcePlan(true) : fixturePlan({ canEdit: true });
  const Workspace = compared ? Compared : OfflineWorkspace;
  const server: OfflineServer = {
    saveField: jest.fn(save),
    actions: { ...fixtureActions(plan), refresh: jest.fn() },
    applyBatch: applyBatch ?? jest.fn(async () => ({ success: true, results: [] })),
    loadPlan: jest.fn(async () => plan),
  };
  const props = { plan, title: 'Sunday Service', sub: 'Sun 13 Dec · Manila', identity: MARA, server, store: new OfflineStore(createMemoryArea()), debounceMs: DEBOUNCE };
  const view = render(<Workspace {...props} offline={offline} />);
  return { server, goOnline: () => view.rerender(<Workspace {...props} offline={false} />) };
}

const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const choose = (name: 'Cards' | 'Table') => fireEvent.click(screen.getByRole('button', { name }));
function type(row: string, value: string) {
  const box = within(screen.getByRole('table', { name: 'Table grid' })).getByRole('textbox', { name: 'Duration, ' + row });
  act(() => box.focus());
  fireEvent.change(box, { target: { value } });
}
const strips = () => Array.from(document.querySelectorAll<HTMLElement>('.v3-off-strip'));
const strip = () => strips()[0]?.textContent ?? null;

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

describe('a slow save in the Table view (issue 520, S1)', () => {
  it('says it 3 seconds after it was sent, not at 2.9, with no button, once, over the table', async () => {
    setup();
    choose('Table');
    type('MC2', '7');
    await wait(DEBOUNCE);
    await wait(2900);
    expect(strips()).toHaveLength(0);
    await wait(100);
    expect(strips()).toHaveLength(1);
    expect(strip()).toBe(SLOW_ONE);
    expect(within(strips()[0]).queryByRole('button')).not.toBeInTheDocument();
    expect(strips()[0]).toHaveAttribute('role', 'status');
    expect(strips()[0].closest('.v3-bk-strip')).not.toBeNull();
    expect(strips()[0].closest('.v3-ws-top')).toBeNull();
  });

  it('goes when the change is saved', async () => {
    setup({ save: after(5000) });
    choose('Table');
    type('MC2', '7');
    await wait(DEBOUNCE + 3000);
    expect(strip()).toBe(SLOW_ONE);
    await wait(2000);
    expect(strips()).toHaveLength(0);
  });

  it('gives the count for more than one', async () => {
    setup();
    choose('Table');
    type('MC2', '7');
    type('MC1', '8');
    await wait(DEBOUNCE + 3000);
    expect(strip()).toBe('2 changes are not saved yet. Stay on this page until it says Saved.');
  });

  it('never shows while typing goes on with saves that answer in time', async () => {
    const { server } = setup({ save: after(2500) });
    choose('Table');
    for (let i = 0; i < 40; i++) {
      type('MC2', String((i % 9) + 1));
      await wait(200);
      expect(strips()).toHaveLength(0);
    }
    expect((server.saveField as jest.Mock).mock.calls.length).toBeGreaterThan(2);
  });

  it('gives way to the failed strip when the save fails', async () => {
    const save: Save = () => new Promise((_, reject) => window.setTimeout(() => reject(new Error('gone')), 4000));
    setup({ save });
    choose('Table');
    type('MC2', '7');
    await wait(DEBOUNCE + 3000);
    expect(within(strips()[0]).queryByRole('button')).not.toBeInTheDocument();
    await wait(1000);
    expect(strips()).toHaveLength(1);
    expect(within(strips()[0]).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('outranks the offer to restore changes from an earlier visit', async () => {
    saveUnsaved(window.localStorage, unsavedKey(MARA.personId, 2291), [{ itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Older offer', base: 'Sermon' }]);
    setup();
    choose('Table');
    await wait(1);
    expect(screen.getByRole('button', { name: 'Restore unsaved changes' })).toBeInTheDocument();
    type('MC2', '7');
    await wait(DEBOUNCE + 3000);
    expect(strip()).toBe(SLOW_ONE);
    expect(screen.queryByRole('button', { name: 'Restore unsaved changes' })).not.toBeInTheDocument();
  });

  it('leaves Cards as it was', async () => {
    setup();
    choose('Table');
    type('MC2', '7');
    await wait(DEBOUNCE);
    choose('Cards');
    await wait(4000);
    expect(strips()).toHaveLength(0);
  });

  it('stays out of a compare shown in place of the table, and is there when the table is back', async () => {
    const other = 'MNL Sunday Service · 11:00 AM · today';
    setup({ compared: true });
    choose('Table');
    type('MC2', '7');
    await wait(DEBOUNCE);
    fireEvent.click(screen.getByRole('button', { name: 'Compare with ' + other }));
    await wait(4000);
    expect(document.querySelector('.v3-bk-wrap')).toBeNull();
    expect(strips()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Remove ' + other + ' from compare' }));
    await wait(1);
    expect(strips()).toHaveLength(1);
    expect(strip()).toBe(SLOW_ONE);
    expect(strips()[0].closest('.v3-bk-strip')).not.toBeNull();
    // And it goes again as compare takes the table's place.
    fireEvent.click(screen.getByRole('button', { name: 'Compare with ' + other }));
    await wait(1);
    expect(strips()).toHaveLength(0);
  });

  it('counts the sync of offline changes from reconnecting', async () => {
    const { goOnline } = setup({ offline: true, applyBatch: jest.fn(() => new Promise<never>(() => undefined)) });
    choose('Table');
    type('MC2', '7');
    await wait(100);
    // The offline strip, over the table.
    expect(strips()).toHaveLength(1);
    expect(strips()[0].closest('.v3-bk-strip')).not.toBeNull();
    expect(strip()).toContain('Offline.');
    goOnline();
    await wait(2900);
    expect(screen.queryByText(SLOW_ONE)).not.toBeInTheDocument();
    await wait(200);
    expect(strip()).toBe(SLOW_ONE);
  });

  it('keeps the strip inside the header in Cards, and one strip only', async () => {
    setup({ offline: true });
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
