/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SaveFieldInput, SaveFieldResult } from '@/lib/v3/plan/types';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { HISTORY_ENTRIES, HISTORY_NOW, HISTORY_TIME_ZONE } from '../fixtures/data';
import type { HistoryClient } from '../types';
import { VersionHistory, type VersionHistoryProps } from '../VersionHistory';

// Async waits get headroom for a loaded machine; the default 1s flaked under heavy parallel load.
configure({ asyncUtilTimeout: 5000 });

const plan = fixturePlan({ canEdit: true });

function client(over: Partial<HistoryClient> = {}) {
  return {
    listChanges: jest.fn(async () => ({ success: true, available: true, currentRevision: 5, entries: HISTORY_ENTRIES })),
    saveField: jest.fn(
      async (input: SaveFieldInput): Promise<SaveFieldResult> => ({
        status: 'saved',
        itemId: input.itemId,
        field: input.field,
        value: input.value,
        history: { recorded: true, revision: 6 },
      }),
    ),
    ...over,
  };
}

function setup(props: Partial<VersionHistoryProps> = {}) {
  const c = props.client ?? client();
  const onRestored = jest.fn();
  const onClose = jest.fn();
  render(
    <VersionHistory
      open
      onClose={onClose}
      plan={plan}
      client={c}
      onRestored={onRestored}
      now={HISTORY_NOW}
      timeZone={HISTORY_TIME_ZONE}
      {...props}
    />,
  );
  return { client: c as unknown as ReturnType<typeof client>, onRestored, onClose };
}

const versions = () => within(screen.getByRole('list', { name: 'Versions' })).getAllByRole('listitem');

describe('the list', () => {
  it('lists every saved version with time, person and summary; the newest is Current', async () => {
    setup();
    await waitFor(() => expect(versions()).toHaveLength(5));
    const [current, second, , , first] = versions();
    expect(current).toHaveTextContent('Today 7:48 AM · Paolo Reyes');
    expect(current).toHaveTextContent('Sermon: duration 42 to 45 min. Later activities moved 3 min later.');
    expect(current).toHaveTextContent('Current');
    expect(within(current).queryByRole('button')).not.toBeInTheDocument();
    expect(second).toHaveTextContent('Today 7:31 AM · Mara Santos');
    expect(within(second).getByRole('button', { name: 'Restore the version from Today 7:31 AM' })).toBeInTheDocument();
    expect(first).toHaveTextContent('Thu 10 Dec 6:40 PM · Mara Santos');
    expect(screen.getByText(/Restoring adds a new version on top. Nothing is erased./)).toBeInTheDocument();
  });

  it('shows the versions as one card from the panel tokens, rows edge to edge', async () => {
    setup();
    await waitFor(() => expect(versions()).toHaveLength(5));
    const list = screen.getByRole('list', { name: 'Versions' });
    expect(list).toHaveClass('v3-rows', 'v3-panel');
    expect(list).toHaveStyle({ padding: '0px', overflow: 'hidden' });
    expect(list.getAttribute('style') ?? '').not.toMatch(/\dpx solid|#[0-9a-f]{3}/i);
  });

  it('gives viewers the list without Restore', async () => {
    setup({ plan: fixturePlan({ canEdit: false }) });
    await waitFor(() => expect(versions()).toHaveLength(5));
    expect(screen.queryByRole('button', { name: /^Restore/ })).not.toBeInTheDocument();
  });

  it('says history needs a connection when offline, without loading', () => {
    const { client: c } = setup({ offline: true });
    expect(screen.getByText(/Version history needs a connection/)).toBeInTheDocument();
    expect(c.listChanges).not.toHaveBeenCalled();
  });

  it('says when the store is not configured', async () => {
    setup({ client: client({ listChanges: jest.fn(async () => ({ success: true, available: false })) }) });
    expect(await screen.findByText(/not available for this runsheet yet/)).toBeInTheDocument();
  });

  it('keeps the latest read when an older, slower read finishes after it', async () => {
    let finishStale: (value: unknown) => void = () => undefined;
    const stale = new Promise((resolve) => {
      finishStale = resolve;
    });
    const listChanges = jest
      .fn()
      .mockReturnValueOnce(stale)
      .mockResolvedValueOnce({ success: true, available: true, entries: HISTORY_ENTRIES });
    const props = { onClose: jest.fn(), plan, client: client({ listChanges }), now: HISTORY_NOW, timeZone: HISTORY_TIME_ZONE };
    const view = render(<VersionHistory open {...props} />);
    view.rerender(<VersionHistory open={false} {...props} />);
    view.rerender(<VersionHistory open {...props} />);
    await waitFor(() => expect(versions()).toHaveLength(5));
    await act(async () => {
      finishStale({ success: true, available: true, entries: HISTORY_ENTRIES.slice(0, 2) });
      await stale;
    });
    expect(versions()).toHaveLength(5);
  });

  it('offers Try again when loading fails', async () => {
    const listChanges = jest
      .fn()
      .mockResolvedValueOnce({ success: false, available: true, error: 'x' })
      .mockResolvedValueOnce({ success: true, available: true, entries: HISTORY_ENTRIES });
    setup({ client: client({ listChanges }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(versions()).toHaveLength(5));
  });
});

describe('Restore', () => {
  it('asks first, then saves the older values as a new version on top', async () => {
    const { client: c, onRestored } = setup();
    await waitFor(() => expect(versions()).toHaveLength(5));
    fireEvent.click(screen.getByRole('button', { name: 'Restore the version from Sat 12 Dec 9:14 PM' }));

    const confirm = screen.getByRole('dialog', { name: 'Restore this version?' });
    expect(confirm).toHaveTextContent('Sat 12 Dec 9:14 PM · Hannah Lim');
    expect(confirm).toHaveTextContent('2 fields go back to how they were.');
    expect(c.saveField).not.toHaveBeenCalled();

    fireEvent.click(within(confirm).getByRole('button', { name: 'Restore version' }));
    await screen.findByText('Restored the version from Sat 12 Dec 9:14 PM. It is saved as a new version on top.');
    expect(jest.mocked(c.saveField).mock.calls.map(([input]) => input)).toEqual([
      { channelId: plan.channelId, itemId: ACT.mc2, field: 'DESCRIPTION', baseValue: HISTORY_ENTRIES[1].afterValue, value: HISTORY_ENTRIES[1].beforeValue },
      { channelId: plan.channelId, itemId: ACT.sermon, field: 'DURATION', baseValue: '45', value: '42' },
    ]);
    expect(onRestored).toHaveBeenCalledTimes(1);
    expect(c.listChanges).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog', { name: 'Restore this version?' })).not.toBeInTheDocument();
  });

  it('Cancel writes nothing', async () => {
    const { client: c } = setup();
    await waitFor(() => expect(versions()).toHaveLength(5));
    fireEvent.click(screen.getByRole('button', { name: 'Restore the version from Today 7:31 AM' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Restore this version?' })).getByRole('button', { name: 'Cancel' }));
    expect(c.saveField).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Restore this version?' })).not.toBeInTheDocument();
  });

  it('says what it leaves alone, and that there is nothing to restore when only structure changed', async () => {
    setup();
    await waitFor(() => expect(versions()).toHaveLength(5));
    fireEvent.click(screen.getByRole('button', { name: 'Restore the version from Thu 10 Dec 6:40 PM' }));
    const confirm = screen.getByRole('dialog', { name: 'Restore this version?' });
    expect(confirm).toHaveTextContent('Added, moved or deleted activities stay as they are now.');
    expect(confirm).toHaveTextContent('3 fields go back');
  });

  it('offers nothing to restore when the runsheet already matches the version', async () => {
    const list = [
      { ...HISTORY_ENTRIES[0], id: 901, revision: 2, itemId: ACT.sermon, fieldKey: 'DURATION', beforeValue: '42', afterValue: '45', changedAt: '2026-12-12T22:00:00.000Z' },
      { ...HISTORY_ENTRIES[0], id: 902, revision: 3, itemId: ACT.sermon, fieldKey: 'DURATION', beforeValue: '45', afterValue: '42', changedAt: '2026-12-12T23:00:00.000Z' },
      { ...HISTORY_ENTRIES[0], id: 903, revision: 1, itemId: ACT.sermon, fieldKey: 'DURATION', beforeValue: null, afterValue: '42', changedAt: '2026-12-12T21:00:00.000Z' },
    ];
    const c = client({ listChanges: jest.fn(async () => ({ success: true, available: true, currentRevision: 3, entries: list })) });
    setup({ client: c });
    await waitFor(() => expect(versions()).toHaveLength(3));
    fireEvent.click(within(versions()[2]).getByRole('button'));
    const confirm = screen.getByRole('dialog', { name: 'Restore this version?' });
    expect(confirm).toHaveTextContent('The runsheet already matches this version. There is nothing to restore.');
    expect(within(confirm).getByRole('button', { name: 'Restore version' })).toBeDisabled();
    expect(c.saveField).not.toHaveBeenCalled();
  });

  it('reports a field someone changed meanwhile instead of overwriting it', async () => {
    const saveField = jest
      .fn()
      .mockResolvedValueOnce({ status: 'conflict', itemId: ACT.mc2, field: 'DESCRIPTION', theirs: 'x', by: null })
      .mockResolvedValueOnce({ status: 'saved', itemId: ACT.sermon, field: 'DURATION', value: '42', history: { recorded: true } });
    const { onRestored } = setup({ client: client({ saveField }) });
    await waitFor(() => expect(versions()).toHaveLength(5));
    fireEvent.click(screen.getByRole('button', { name: 'Restore the version from Sat 12 Dec 9:14 PM' }));
    fireEvent.click(screen.getByRole('button', { name: 'Restore version' }));
    await screen.findByText('1 of 2 fields were restored.');
    expect(screen.getByRole('list', { name: 'Changed again while restoring and left as it is' })).toHaveTextContent('Detail on “MC2”');
    expect(onRestored).toHaveBeenCalled();
  });

  it('after a partial failure still reloads what was restored', async () => {
    const saveField = jest
      .fn()
      .mockResolvedValueOnce({ status: 'saved', itemId: ACT.mc2, field: 'DESCRIPTION', value: 'x', history: { recorded: true } })
      .mockResolvedValueOnce({ status: 'failed', reason: 'rock-error', error: 'Rock did not save it.' });
    const c = client({ saveField });
    const { onRestored } = setup({ client: c });
    await waitFor(() => expect(versions()).toHaveLength(5));
    fireEvent.click(screen.getByRole('button', { name: 'Restore the version from Sat 12 Dec 9:14 PM' }));
    fireEvent.click(screen.getByRole('button', { name: 'Restore version' }));
    await screen.findByText('1 of 2 fields were restored.');
    expect(screen.getByRole('list', { name: 'Not restored' })).toHaveTextContent('Duration on “Sermon”: Rock returned an error');
    expect(onRestored).toHaveBeenCalledTimes(1);
    expect(c.listChanges).toHaveBeenCalledTimes(2);
  });

  it('stops when edit access is gone and reloads nothing', async () => {
    const saveField = jest.fn().mockResolvedValue({ status: 'failed', reason: 'unauthorized', error: 'You no longer have edit access.' });
    const { onRestored } = setup({ client: client({ saveField }) });
    await waitFor(() => expect(versions()).toHaveLength(5));
    fireEvent.click(screen.getByRole('button', { name: 'Restore the version from Sat 12 Dec 9:14 PM' }));
    fireEvent.click(screen.getByRole('button', { name: 'Restore version' }));
    await screen.findByText('Restore stopped: You no longer have edit access. 0 of 2 fields were restored.');
    expect(saveField).toHaveBeenCalledTimes(1);
    expect(onRestored).not.toHaveBeenCalled();
  });
});
