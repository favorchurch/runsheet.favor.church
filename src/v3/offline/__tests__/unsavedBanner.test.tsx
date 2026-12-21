/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SaveFieldResult } from '@/lib/v3/plan/types';
import { ACT, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { saveUnsaved, unsavedKey } from '@/v3/sync/unsavedStore';
import { OfflineWorkspace, type OfflineServer } from '../OfflineWorkspace';
import { OfflineStore, createMemoryArea } from '../store';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('../styles', () => ({}));

const MARA = { personId: 4021, campus: 'MNL' };
const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
const KEY = unsavedKey(MARA.personId, 2291);

function mount(saveField: OfflineServer['saveField'], editingId?: number) {
  const plan = fixturePlan({ canEdit: true });
  const srv = { saveField, actions: { ...fixtureActions(plan), refresh: jest.fn() }, applyBatch: jest.fn(), loadPlan: jest.fn(async () => plan) } as unknown as OfflineServer;
  return render(
    <OfflineWorkspace plan={plan} title="Sunday Service" time="9:00 AM" sub="Sun" identity={MARA} server={srv} store={new OfflineStore(createMemoryArea())} debounceMs={5} initialEditingId={editingId} offline={false} />,
  );
}
const ok = jest.fn(async (r: { itemId: number; field: string; value: string }): Promise<SaveFieldResult> => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY }));

beforeEach(() => {
  window.localStorage.clear();
  ok.mockClear();
});

describe('not saved banner', () => {
  it('stays visible with Retry while a save has failed, and goes when it saves', async () => {
    let fail = true;
    const save = jest.fn(async (r: { itemId: number; field: string; value: string }): Promise<SaveFieldResult> =>
      fail ? { status: 'failed', reason: 'rock-error', error: 'refused' } : { status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY });
    mount(save, ACT.sermon);
    fireEvent.change(within(screen.getByRole('region', { name: 'Edit activity' })).getByLabelText('Title'), { target: { value: 'Sermon part 3' } });
    const banner = await screen.findByText(/not saved yet\. Stay on this page until it says Saved/);
    expect(banner).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText(/not saved yet/)).toBeNull());
  });
});

describe('restore unsaved changes', () => {
  it('shows a failed save over an unanswered offer, and the offer again once it saves', async () => {
    let fail = true;
    const save = jest.fn(async (r: { itemId: number; field: string; value: string }): Promise<SaveFieldResult> =>
      fail ? { status: 'failed', reason: 'rock-error', error: 'refused' } : { status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY });
    saveUnsaved(window.localStorage, KEY, [{ itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Older offer', base: 'Sermon' }]);
    mount(save, ACT.sermon);
    await screen.findByText(/did not finish saving/);
    fireEvent.change(within(screen.getByRole('region', { name: 'Edit activity' })).getByLabelText('Duration'), { target: { value: '30' } });
    expect(await screen.findByText(/not saved yet\. Stay on this page until it says Saved/)).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/did not finish saving/)).toBeInTheDocument();
  });

  it('offers edits left unconfirmed last time, and sends them against the current value on Restore', async () => {
    saveUnsaved(window.localStorage, KEY, [{ itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Sermon part 3', base: 'Sermon' }]);
    mount(ok);
    expect(await screen.findByText(/1 change you made here earlier did not finish saving/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restore unsaved changes' }));
    await waitFor(() => expect(ok).toHaveBeenCalledWith(expect.objectContaining({ itemId: ACT.sermon, field: 'ACTIVITYTITLE', baseValue: 'Sermon', value: 'Sermon part 3' })));
    await waitFor(() => expect(screen.queryByText(/did not finish saving/)).toBeNull());
  });

  it('forgets them on Discard', async () => {
    saveUnsaved(window.localStorage, KEY, [{ itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Sermon part 3', base: 'Sermon' }]);
    mount(ok);
    const discard = await screen.findByRole('button', { name: 'Discard' });
    expect(discard).toHaveClass('v3-off-strip-act');
    expect(screen.getByRole('button', { name: 'Restore unsaved changes' })).toHaveClass('v3-off-strip-act');
    fireEvent.click(discard);
    await waitFor(() => expect(screen.queryByText(/did not finish saving/)).toBeNull());
    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect(ok).not.toHaveBeenCalled();
  });

  it('says nothing when what was kept is already what the service holds', async () => {
    saveUnsaved(window.localStorage, KEY, [{ itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Sermon', base: 'Sermon' }]);
    mount(ok);
    await waitFor(() => expect(window.localStorage.getItem(KEY)).toBeNull());
    expect(screen.queryByText(/did not finish saving/)).toBeNull();
  });

  it('sends Restore against the value it was typed from, so a change made since asks instead of being overwritten', async () => {
    saveUnsaved(window.localStorage, KEY, [{ itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Sermon part 3', base: 'Sermon yesterday' }]);
    mount(ok);
    fireEvent.click(await screen.findByRole('button', { name: 'Restore unsaved changes' }));
    await waitFor(() => expect(ok).toHaveBeenCalledWith(expect.objectContaining({ baseValue: 'Sermon yesterday', value: 'Sermon part 3' })));
  });

  it('keeps showing the restored value after Keep mine when someone changed it since', async () => {
    let conflictOnce = true;
    const save = jest.fn(async (r: { itemId: number; field: string; value: string }): Promise<SaveFieldResult> => {
      if (conflictOnce) {
        conflictOnce = false;
        return { status: 'conflict', itemId: r.itemId, field: r.field, theirs: 'Sermon', by: null };
      }
      return { status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY };
    });
    saveUnsaved(window.localStorage, KEY, [{ itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Sermon part 3', base: 'Sermon yesterday' }]);
    mount(save, ACT.sermon);
    fireEvent.click(await screen.findByRole('button', { name: 'Restore unsaved changes' }));
    fireEvent.click(await screen.findByRole('button', { name: /Keep mine/ }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Edit activity' })).getByLabelText('Title')).toHaveValue('Sermon part 3'));
  });

  it('does not replace what was typed this visit with the older offer', async () => {
    saveUnsaved(window.localStorage, KEY, [{ itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Older offer', base: 'Sermon' }]);
    mount(ok, ACT.sermon);
    await screen.findByText(/did not finish saving/);
    fireEvent.change(within(screen.getByRole('region', { name: 'Edit activity' })).getByLabelText('Title'), { target: { value: 'Typed now' } });
    fireEvent.click(screen.getByRole('button', { name: 'Restore unsaved changes' }));
    await waitFor(() => expect(ok).toHaveBeenCalledWith(expect.objectContaining({ value: 'Typed now' })));
    expect(ok).not.toHaveBeenCalledWith(expect.objectContaining({ value: 'Older offer' }));
  });

  it('keeps an unanswered offer stored, and keeps storing new unsaved edits beside it', async () => {
    const stuck = jest.fn(() => new Promise<SaveFieldResult>(() => undefined));
    saveUnsaved(window.localStorage, KEY, [{ itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Older offer', base: 'Sermon' }]);
    mount(stuck, ACT.sermon);
    await screen.findByText(/did not finish saving/);
    expect(JSON.parse(window.localStorage.getItem(KEY)!)).toHaveLength(1);
    fireEvent.change(within(screen.getByRole('region', { name: 'Edit activity' })).getByLabelText('Duration'), { target: { value: '30' } });
    await waitFor(() => {
      const stored = JSON.parse(window.localStorage.getItem(KEY)!);
      expect(stored.map((e: { field: string }) => e.field).sort()).toEqual(['ACTIVITYTITLE', 'DURATION']);
    });
  });
});
