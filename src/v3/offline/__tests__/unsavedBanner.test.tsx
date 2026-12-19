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
  it('offers edits left unconfirmed last time, and sends them against the current value on Restore', async () => {
    saveUnsaved(window.localStorage, KEY, [{ itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Sermon part 3' }]);
    mount(ok);
    expect(await screen.findByText(/1 change you made here earlier did not finish saving/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restore unsaved changes' }));
    await waitFor(() => expect(ok).toHaveBeenCalledWith(expect.objectContaining({ itemId: ACT.sermon, field: 'ACTIVITYTITLE', baseValue: 'Sermon', value: 'Sermon part 3' })));
    await waitFor(() => expect(screen.queryByText(/did not finish saving/)).toBeNull());
  });

  it('forgets them on Discard', async () => {
    saveUnsaved(window.localStorage, KEY, [{ itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Sermon part 3' }]);
    mount(ok);
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByText(/did not finish saving/)).toBeNull());
    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect(ok).not.toHaveBeenCalled();
  });

  it('says nothing when what was kept is already what the service holds', async () => {
    saveUnsaved(window.localStorage, KEY, [{ itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Sermon' }]);
    mount(ok);
    await waitFor(() => expect(window.localStorage.getItem(KEY)).toBeNull());
    expect(screen.queryByText(/did not finish saving/)).toBeNull();
  });
});
