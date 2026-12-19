/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ApplyOfflineBatchResult, OfflineOp, SaveFieldResult } from '@/lib/v3/plan/types';
import { ACT, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { OfflineWorkspace, type OfflineServer } from '../OfflineWorkspace';
import { OfflineStore, createMemoryArea } from '../store';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('../styles', () => ({}));

const MARA = { personId: 4021, campus: 'MNL' };
const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
const editor = () => screen.getByRole('region', { name: 'Edit activity' });

/** What Rock holds, as far as these tests care: the title of the Sermon activity. */
function setup(saveField: OfflineServer['saveField']) {
  const plan = fixturePlan({ canEdit: true });
  const applied: OfflineOp[] = [];
  const srv: OfflineServer = {
    saveField,
    actions: { ...fixtureActions(plan), refresh: jest.fn() },
    applyBatch: jest.fn(async (ops: OfflineOp[]): Promise<ApplyOfflineBatchResult> => {
      applied.push(...ops);
      const results = ops.map((op) => ({
        opId: op.opId,
        result: { status: 'saved' as const, itemId: 1, field: op.kind === 'saveField' ? op.field : '', value: op.kind === 'saveField' ? op.value : '', history: HISTORY },
      }));
      return { success: true, results };
    }),
    loadPlan: jest.fn(async () => plan),
  } as OfflineServer;
  const props = { plan, title: 'Sunday Service', time: '9:00 AM', sub: 'Sun', identity: MARA, server: srv, store: new OfflineStore(createMemoryArea()), debounceMs: 5, initialEditingId: ACT.sermon };
  const view = render(<OfflineWorkspace {...props} offline={false} />);
  return { applied, srv, goOffline: () => view.rerender(<OfflineWorkspace {...props} offline={true} />), goOnline: () => view.rerender(<OfflineWorkspace {...props} offline={false} />) };
}

const reached = (srv: OfflineServer & { saveField: jest.Mock }, applied: OfflineOp[], value: string) =>
  srv.saveField.mock.calls.some(([r]: [{ value: string }]) => r.value === value) || applied.some((op) => op.kind === 'saveField' && op.value === value);

describe('a phone that loses the network while typing', () => {
  it('still gets the value to the server after reconnecting (network drops mid-request)', async () => {
    let call = 0;
    const saveField = jest.fn(async (r: { itemId: number; field: string; value: string }): Promise<SaveFieldResult> => {
      call += 1;
      if (call === 1) throw new Error('Failed to fetch');
      return { status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY };
    });
    const { srv, applied, goOffline, goOnline } = setup(saveField);
    fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: 'Sermon part 3' } });
    await waitFor(() => expect(saveField).toHaveBeenCalledTimes(1));
    act(() => goOffline());
    act(() => goOnline());
    await waitFor(() => expect(reached(srv as never, applied, 'Sermon part 3')).toBe(true));
    await waitFor(() => expect(screen.queryByText(/not saved|waiting|On this device only/i)).toBeNull());
    expect(saveField.mock.calls.length + applied.length).toBeGreaterThanOrEqual(2);
  });

  it('still gets the value to the server when the network drops before the pause ends', async () => {
    const saveField = jest.fn(async (r: { itemId: number; field: string; value: string }): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY }));
    const { srv, applied, goOffline, goOnline } = setup(saveField);
    fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: 'Sermon part 4' } });
    act(() => goOffline());
    act(() => goOnline());
    await waitFor(() => expect(reached(srv as never, applied, 'Sermon part 4')).toBe(true));
    await waitFor(() => expect(screen.queryByText(/not saved|waiting|On this device only/i)).toBeNull());
  });
});

describe('leaving the service inside the typing pause', () => {
  it('sends the edit before the workspace goes away (in-app navigation, back button)', async () => {
    const saveField = jest.fn(async (r: { itemId: number; field: string; value: string }): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY }));
    const plan = fixturePlan({ canEdit: true });
    const srv = { saveField, actions: { ...fixtureActions(plan), refresh: jest.fn() }, applyBatch: jest.fn(), loadPlan: jest.fn(async () => plan) } as unknown as OfflineServer;
    const view = render(
      <OfflineWorkspace plan={plan} title="Sunday Service" time="9:00 AM" sub="Sun" identity={MARA} server={srv} store={new OfflineStore(createMemoryArea())} debounceMs={600} initialEditingId={ACT.sermon} offline={false} />,
    );
    fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: 'Typed then left' } });
    view.unmount(); // the person tapped Home or Roster 100 ms after typing
    await new Promise((r) => setTimeout(r, 900));
    expect(saveField).toHaveBeenCalledWith(expect.objectContaining({ value: 'Typed then left' }));
  });
});

describe('the page going to the background inside the typing pause', () => {
  it.each([
    ['pagehide', () => window.dispatchEvent(new Event('pagehide'))],
    ['the tab becoming hidden', () => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    }],
  ])('sends the edit on %s', async (_label, leave) => {
    const saveField = jest.fn(async (r: { itemId: number; field: string; value: string }): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY }));
    const plan = fixturePlan({ canEdit: true });
    const srv = { saveField, actions: { ...fixtureActions(plan), refresh: jest.fn() }, applyBatch: jest.fn(), loadPlan: jest.fn(async () => plan) } as unknown as OfflineServer;
    render(<OfflineWorkspace plan={plan} title="Sunday Service" time="9:00 AM" sub="Sun" identity={MARA} server={srv} store={new OfflineStore(createMemoryArea())} debounceMs={5000} initialEditingId={ACT.sermon} offline={false} />);
    fireEvent.change(within(editor()).getByLabelText('Title'), { target: { value: 'Backgrounded' } });
    act(() => leave());
    expect(saveField).toHaveBeenCalledWith(expect.objectContaining({ value: 'Backgrounded' }));
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  });
});
