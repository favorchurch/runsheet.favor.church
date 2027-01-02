/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { openDraftDevice } from '@/v3/draft/device/store';
import { stored } from '@/v3/workspace/__fixtures__/cardsDraft';
import { ACT, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { createFakeIndexedDb } from '../__fixtures__/fakeIndexedDb';
import { OfflineWorkspace, type OfflineServer } from '../OfflineWorkspace';
import { OfflineStore, createMemoryArea } from '../store';

/* Since runsheet 542 a dropped network, leaving and backgrounding send nothing: the draft is kept, and Save sends it. */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('../styles', () => ({}));

const MARA = { personId: 4021, campus: 'MNL' };
const editor = () => screen.getByRole('region', { name: 'Edit activity' });
const title = () => within(editor()).getByLabelText('Title');
const fields = () => title().closest('.v3-ed-b')!;
const save = () => within(editor()).getByRole('button', { name: 'Save' });
const pause = (ms = 40) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

async function setup(readMs = 0) {
  const plan = fixturePlan({ canEdit: true });
  const srv = { saveField: jest.fn(), actions: { ...fixtureActions(plan), refresh: jest.fn() }, applyBatch: jest.fn(), loadPlan: jest.fn(async () => plan) };
  const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => stored(input));
  const device = await openDraftDevice(createFakeIndexedDb());
  const load = device.load.bind(device);
  const read = jest.spyOn(device, 'load');
  if (readMs > 0) read.mockImplementationOnce(async (...args) => {
    await new Promise((resolve) => setTimeout(resolve, readMs));
    return load(...args);
  });
  const props = {
    plan,
    title: 'Sunday Service',
    time: '9:00 AM',
    sub: 'Sun',
    identity: MARA,
    server: srv as unknown as OfflineServer,
    store: new OfflineStore(createMemoryArea()),
    draft: { identity: MARA, device, send },
    debounceMs: 5,
    initialEditingId: ACT.sermon,
  };
  const view = render(<OfflineWorkspace {...props} offline={false} />);
  await waitFor(() => expect(read).toHaveBeenCalled());
  // The fields take nothing until the kept draft has been read. jsdom types into an inert field all the same.
  const whileReading = fields().hasAttribute('inert');
  await act(async () => void (await read.mock.results[0].value));
  await pause();
  const nothingSent = () => {
    expect(send).not.toHaveBeenCalled();
    expect(srv.saveField).not.toHaveBeenCalled();
    expect(srv.applyBatch).not.toHaveBeenCalled();
  };
  const kept = async () => Object.values((await device.load(MARA, 2291))?.draft.edits.cells ?? {}).map((cell) => cell.value);
  return {
    view,
    send,
    whileReading,
    nothingSent,
    kept,
    goOffline: () => view.rerender(<OfflineWorkspace {...props} offline />),
    goOnline: () => view.rerender(<OfflineWorkspace {...props} offline={false} />),
  };
}

beforeEach(() => window.localStorage.clear());

describe('a phone that loses the network while typing', () => {
  it('keeps the value over a drop and a return, and sends it once at Save', async () => {
    const w = await setup();
    fireEvent.change(title(), { target: { value: 'Sermon part 3' } });
    act(() => w.goOffline());
    expect(save()).toBeDisabled();
    act(() => w.goOnline());
    await pause();
    w.nothingSent();
    expect(title()).toHaveValue('Sermon part 3');
    fireEvent.click(save());
    await waitFor(() => expect(w.send).toHaveBeenCalledTimes(1));
    expect(w.send.mock.calls[0][0].fields).toEqual([expect.objectContaining({ value: 'Sermon part 3' })]);
  });

  it('keeps the value when the network drops right after it was typed, however long it stays away', async () => {
    const w = await setup();
    fireEvent.change(title(), { target: { value: 'Sermon part 4' } });
    act(() => w.goOffline());
    await waitFor(async () => expect(await w.kept()).toEqual(['Sermon part 4']));
    act(() => w.goOnline());
    await pause(100);
    w.nothingSent();
  });
});

describe('a phone that reads the kept draft slowly', () => {
  it('takes no typing until it is read, and keeps what is typed then', async () => {
    const w = await setup(150);
    expect(w.whileReading).toBe(true);
    expect(fields()).not.toHaveAttribute('inert');
    fireEvent.change(title(), { target: { value: 'Typed after the read' } });
    await waitFor(async () => expect(await w.kept()).toEqual(['Typed after the read']));
    expect(save()).toBeEnabled();
    w.nothingSent();
  });
});

describe('leaving the service right after typing', () => {
  it('keeps the change on this device and sends nothing (in-app navigation, back button)', async () => {
    const w = await setup();
    fireEvent.change(title(), { target: { value: 'Typed then left' } });
    w.view.unmount();
    await pause(100);
    expect(await w.kept()).toEqual(['Typed then left']);
    w.nothingSent();
  });
});

describe('the page going to the background right after typing', () => {
  it.each([
    ['pagehide', () => window.dispatchEvent(new Event('pagehide'))],
    ['the tab becoming hidden', () => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    }],
  ])('keeps the change and sends nothing on %s', async (_label, leave) => {
    const w = await setup();
    fireEvent.change(title(), { target: { value: 'Backgrounded' } });
    act(() => void leave());
    await pause(100);
    expect(await w.kept()).toEqual(['Backgrounded']);
    w.nothingSent();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  });
});
