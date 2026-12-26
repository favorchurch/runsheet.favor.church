/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { barText, pressSave, sentCells } from '@/v3/bulk/__fixtures__/harness';
import { openDraftDevice, type DraftDevice } from '@/v3/draft/device/store';
import { saveUnsaved, unsavedKey } from '@/v3/sync/unsavedStore';
import { editor, field, openEditorOn, press, stored, type } from '@/v3/workspace/__fixtures__/cardsDraft';
import { ACT, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { createFakeIndexedDb } from '../__fixtures__/fakeIndexedDb';
import { OfflineWorkspace, type OfflineServer } from '../OfflineWorkspace';
import { OfflineStore, createMemoryArea } from '../store';

/*
 * What the version before Save and Cancel kept in this browser (texts a save had not confirmed), and what took
 * the place of the "not saved" banner: the draft, offered in the found dialog and sent only by Save.
 */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('../styles', () => ({}));

const MARA = { personId: 4021, campus: 'MNL' };
const KEY = unsavedKey(MARA.personId, 2291);
const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)));
const older = (value: string, base = 'Sermon') => saveUnsaved(window.localStorage, KEY, [{ itemId: ACT.sermon, field: 'ACTIVITYTITLE', value, base }]);
const dialog = () => screen.findByRole('dialog', { name: 'Pick up your unsaved changes?' });
const answer = async (name: 'Continue' | 'Discard') => {
  fireEvent.click(within(await dialog()).getByRole('button', { name }));
  await tick();
};
const keptCells = async (device: DraftDevice) => Object.values((await device.load(MARA, 2291))?.draft.edits.cells ?? {});

async function mount(given?: DraftDevice) {
  const device = given ?? (await openDraftDevice(createFakeIndexedDb()));
  const plan = fixturePlan({ canEdit: true });
  const saveField = jest.fn();
  const srv = { saveField, actions: { ...fixtureActions(plan), refresh: jest.fn() }, applyBatch: jest.fn(), loadPlan: jest.fn(async () => plan) } as unknown as OfflineServer;
  const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => stored(input));
  const view = render(
    <OfflineWorkspace
      plan={plan}
      title="Sunday Service"
      time="9:00 AM"
      sub="Sun"
      identity={MARA}
      server={srv}
      store={new OfflineStore(createMemoryArea())}
      draft={{ identity: MARA, device, send }}
      debounceMs={5}
      offline={false}
    />,
  );
  await tick();
  return { device, send, saveField, view };
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('a Save that failed', () => {
  it('is said in the editor with Try again, with no banner, and nothing is said once it is stored', async () => {
    const w = await mount();
    w.send.mockResolvedValueOnce({ status: 'failed', reason: 'rock-error', error: 'refused' });
    openEditorOn('Sermon');
    type('Title', 'Sermon part 3');
    press('Save');
    await waitFor(() => expect(within(editor()!).getByRole('alert')).toHaveTextContent('Could not save. Your changes are still here.'));
    expect(screen.queryByText(/not saved yet\. Stay on this page/)).toBeNull();
    press('Try again');
    await waitFor(() => expect(editor()).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(w.send).toHaveBeenCalledTimes(2);
  });
});

describe('texts an earlier visit did not finish saving', () => {
  it('are offered first, and what is typed after Continue is saved with them in one request', async () => {
    older('Older offer');
    const w = await mount();
    await answer('Continue');
    const grid = () => screen.getByRole('table', { name: 'Table grid' });
    const min = within(grid()).getByRole('textbox', { name: 'Duration, MC2' });
    act(() => min.focus());
    fireEvent.change(min, { target: { value: '7' } });
    expect(w.send).not.toHaveBeenCalled();
    await pressSave();
    expect(w.send).toHaveBeenCalledTimes(1);
    expect(sentCells(w.send).map((c) => [c.itemId, c.field, c.value]).sort()).toEqual(
      [
        [ACT.sermon, 'ACTIVITYTITLE', 'Older offer'],
        [ACT.mc2, 'DURATION', '7'],
      ].sort(),
    );
    expect(w.saveField).not.toHaveBeenCalled();
  });

  it('are sent only by Save, against the current value', async () => {
    older('Sermon part 3');
    const w = await mount();
    expect(await dialog()).toHaveTextContent('1 change to this runsheet');
    await answer('Continue');
    expect(w.send).not.toHaveBeenCalled();
    expect(w.saveField).not.toHaveBeenCalled();
    await pressSave();
    expect(sentCells(w.send)).toEqual([expect.objectContaining({ itemId: ACT.sermon, field: 'ACTIVITYTITLE', baseValue: 'Sermon', value: 'Sermon part 3' })]);
  });

  it('are forgotten on Discard', async () => {
    older('Sermon part 3');
    const w = await mount();
    await answer('Discard');
    expect(window.localStorage.getItem(KEY)).toBeNull();
    await waitFor(async () => expect(await w.device.load(MARA, 2291)).toBeNull());
    expect(w.send).not.toHaveBeenCalled();
    expect(w.saveField).not.toHaveBeenCalled();
  });

  it('are not offered when what was kept is already what the service holds', async () => {
    older('Sermon');
    await mount();
    await waitFor(() => expect(window.localStorage.getItem(KEY)).toBeNull());
    expect(screen.queryByRole('dialog', { name: 'Pick up your unsaved changes?' })).toBeNull();
  });

  it('typed from a value changed since, ask before theirs is written over, and keep my text after Keep mine', async () => {
    older('Sermon part 3', 'Sermon yesterday');
    const w = await mount();
    await answer('Continue');
    expect(barText()).toMatch(/1 to review/);
    expect(w.send).not.toHaveBeenCalled();
    expect(w.saveField).not.toHaveBeenCalled();

    fireEvent.click(within(document.querySelector<HTMLElement>('.v3-dbar')!).getByRole('button', { name: 'Review' }));
    const review = screen.getByRole('dialog');
    fireEvent.click(within(review).getByRole('radio', { name: /Sermon part 3/ }));
    await act(async () => {
      fireEvent.click(within(review).getByRole('button', { name: /^Save/ }));
    });
    expect(sentCells(w.send)).toEqual([expect.objectContaining({ baseValue: 'Sermon', value: 'Sermon part 3' })]);
  });

  it('do not replace what the draft on this device already holds for that field', async () => {
    const first = await mount();
    // The test before leaves the Table open, and its history step can put that back into the address.
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
    openEditorOn('Sermon');
    type('Title', 'Typed now');
    await waitFor(async () => expect(await keptCells(first.device)).toHaveLength(1));
    first.view.unmount();

    older('Older offer');
    const w = await mount(first.device);
    await answer('Continue');
    expect(field('Title')).toHaveValue('Typed now');
    press('Save');
    await waitFor(() => expect(w.send).toHaveBeenCalledTimes(1));
    expect(sentCells(w.send).map((c) => c.value)).toEqual(['Typed now']);
  });

  it('stay offered until answered, move to the device draft, and new changes are kept beside them', async () => {
    older('Older offer');
    const first = await mount();
    await dialog();
    await waitFor(async () => expect((await keptCells(first.device)).map((c) => c.value)).toEqual(['Older offer']));
    first.view.unmount();

    const w = await mount(first.device);
    await answer('Continue');
    const min = within(screen.getByRole('table', { name: 'Table grid' })).getByRole('textbox', { name: 'Duration, Older offer' });
    act(() => min.focus());
    fireEvent.change(min, { target: { value: '30' } });
    await waitFor(async () => expect((await keptCells(w.device)).map((c) => c.field).sort()).toEqual(['ACTIVITYTITLE', 'DURATION']));
    expect(w.send).not.toHaveBeenCalled();
  });
});
