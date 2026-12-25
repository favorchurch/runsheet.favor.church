/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { APPLY_POINT_FIELD_KEY } from '@/lib/v3/apply/types';
import type { SaveFieldInput, SaveFieldResult } from '@/lib/v3/plan/types';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import type { HistoryClient, PreviewAppliedDeletesResult, RestoreAppliedDeletesResult } from '../types';
import { VersionHistory } from '../VersionHistory';

configure({ asyncUtilTimeout: 5000 });

const plan = fixturePlan({ canEdit: true });
const GONE = 9001;

function entry(revision: number, itemId: number | null, fieldKey: string, summary: string, beforeValue: string | null = null, afterValue: string | null = null): V3ChangeLogEntry {
  return {
    id: revision,
    channelId: plan.channelId,
    revision,
    entryIndex: 0,
    actorPersonId: 5,
    actorDisplayName: 'Paolo Reyes',
    changedAt: `2026-12-12T23:${String(revision).padStart(2, '0')}:00.000Z`,
    itemId,
    fieldKey,
    beforeValue,
    afterValue,
    summary,
  };
}

const POINT = entry(1, null, APPLY_POINT_FIELD_KEY, 'Before changes from 9AM');
const DELETED = entry(2, GONE, 'activity', 'Deleted activity "Offering"', 'Offering', null);
const CHANGED = entry(3, ACT.sermon, 'DURATION', 'Sermon: duration 42 to 45 min.', '42', '45');
const ONE: PreviewAppliedDeletesResult = { success: true, comingBack: [GONE], back: {} };

function setup({
  entries = [CHANGED, DELETED, POINT],
  preview = async () => ONE,
  restore = async () => ({ success: true, restored: 1, came: ['Offering'], failed: [] }),
  saveField = async (input: SaveFieldInput): Promise<SaveFieldResult> => ({
    status: 'saved',
    itemId: input.itemId,
    field: input.field,
    value: input.value,
    history: { recorded: true },
  }),
}: {
  entries?: V3ChangeLogEntry[];
  preview?: () => Promise<PreviewAppliedDeletesResult>;
  restore?: () => Promise<RestoreAppliedDeletesResult>;
  saveField?: (input: SaveFieldInput) => Promise<SaveFieldResult>;
} = {}) {
  const client = {
    listChanges: jest.fn(async () => ({ success: true, available: true, entries })),
    saveField: jest.fn(saveField),
    previewAppliedDeletes: jest.fn(preview),
    restoreAppliedDeletes: jest.fn(restore),
  } satisfies HistoryClient;
  const onRestored = jest.fn();
  render(<VersionHistory open onClose={jest.fn()} plan={plan} client={client} onRestored={onRestored} />);
  return { client, onRestored };
}

/** Opens the confirm dialog for the version `fromOldest` places above the oldest one. */
async function openConfirm(fromOldest = 0) {
  const rows = within(await screen.findByRole('list', { name: 'Versions' })).getAllByRole('listitem');
  fireEvent.click(within(rows[rows.length - 1 - fromOldest]).getByRole('button'));
  return screen.getByRole('dialog', { name: 'Restore this version?' });
}
const restoreButton = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: 'Restore version' });
const counted = (dialog: HTMLElement, text: string) => waitFor(() => expect(dialog).toHaveTextContent(text));
const press = async () => {
  const dialog = await openConfirm();
  await waitFor(() => expect(restoreButton(dialog)).toBeEnabled());
  fireEvent.click(restoreButton(dialog));
};

describe('the confirm dialog', () => {
  it('counts the fields and the activities, with no note about activities left alone', async () => {
    const { client } = setup();
    const dialog = await openConfirm();
    await counted(dialog, '1 field goes back to how they were. 1 deleted activity comes back. This is saved as a new version on top.');
    expect(dialog).not.toHaveTextContent('moved or deleted activities');
    expect(dialog).not.toHaveTextContent('undo it from here');
    expect(client.previewAppliedDeletes).toHaveBeenCalledWith(plan.channelId, 1);
  });

  it('asks about a version saved between two deletes of one apply', async () => {
    const { client } = setup({ entries: [entry(3, 9002, 'activity', 'Deleted activity "Sermon"', 'Sermon', null), DELETED, POINT] });
    await counted(await openConfirm(1), '1 deleted activity comes back.');
    expect(client.previewAppliedDeletes).toHaveBeenCalledWith(plan.channelId, 2);
  });

  it('offers a restore that only brings activities back', async () => {
    setup({ entries: [DELETED, POINT], preview: async () => ({ success: true, comingBack: [GONE, 9002], back: {} }) });
    const dialog = await openConfirm();
    await counted(dialog, '2 deleted activities come back.');
    expect(dialog).not.toHaveTextContent('go back');
    expect(restoreButton(dialog)).toBeEnabled();
  });

  it('waits for the count, and says so when it cannot be read', async () => {
    const preview = jest
      .fn(async (): Promise<PreviewAppliedDeletesResult> => ONE)
      .mockResolvedValueOnce({ success: false, error: 'x' })
      .mockRejectedValueOnce(new Error('offline'));
    setup({ preview });
    const dialog = await openConfirm();
    expect(restoreButton(dialog)).toBeDisabled();
    for (let attempt = 0; attempt < 2; attempt++) {
      await counted(dialog, 'Could not check for deleted activities.');
      expect(restoreButton(dialog)).toBeDisabled();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    }
    await counted(dialog, '1 deleted activity comes back.');
    expect(restoreButton(dialog)).toBeEnabled();
  });

  it('ignores the late answer for a version no longer being confirmed', async () => {
    let answerFirst: (value: PreviewAppliedDeletesResult) => void = () => undefined;
    const preview = jest
      .fn(async (): Promise<PreviewAppliedDeletesResult> => ONE)
      .mockReturnValueOnce(new Promise<PreviewAppliedDeletesResult>((resolve) => (answerFirst = resolve)));
    setup({ preview });
    fireEvent.click(within(await openConfirm()).getByRole('button', { name: 'Cancel' }));
    const dialog = await openConfirm();
    await counted(dialog, '1 deleted activity comes back.');
    await act(async () => answerFirst({ success: true, comingBack: [1, 2, 3], back: {} }));
    expect(dialog).not.toHaveTextContent('3 deleted');
  });

  it.each([
    ['there is no apply-point', [CHANGED, entry(2, ACT.mc2, 'DESCRIPTION', 'Detail', 'a', 'b')]],
    ['the version is newer than every apply', [entry(4, ACT.mc2, 'DESCRIPTION', 'Detail', 'a', 'b'), CHANGED, DELETED, POINT]],
  ])('does not ask the server when %s', async (label, entries) => {
    const { client } = setup({ entries });
    const dialog = await openConfirm(label.startsWith('the version') ? 2 : 0);
    expect(dialog).toHaveTextContent('field');
    expect(client.previewAppliedDeletes).not.toHaveBeenCalled();
  });
});

describe('restoring with deleted activities', () => {
  it('writes the fields, then recreates, and says both', async () => {
    const { client, onRestored } = setup();
    await press();
    expect(await screen.findByText(/1 deleted activity came back: “Offering”. It is saved as a new version on top./)).toBeInTheDocument();
    expect(client.saveField).toHaveBeenCalledTimes(1);
    expect(client.restoreAppliedDeletes).toHaveBeenCalledWith(plan.channelId, 1);
    expect(onRestored).toHaveBeenCalled();
  });

  const result = () => screen.getByRole('status', { name: 'Restore result' });
  const listed = (title: string) => within(within(result()).getByRole('list', { name: title })).getAllByRole('listitem').map((li) => li.textContent);

  it('says what came back and what did not', async () => {
    const { onRestored } = setup({
      preview: async () => ({ success: true, comingBack: [GONE, 9002], back: {} }),
      restore: async () => ({ success: true, restored: 1, came: ['Offering'], failed: [{ title: 'Sermon', error: 'Rock could not be reached.' }] }),
    });
    await press();
    expect(await screen.findByText('1 of 1 field was restored.')).toBeInTheDocument();
    expect(listed('Came back')).toEqual(['“Offering”']);
    expect(listed('Did not come back')).toEqual(['“Sermon”: Rock could not be reached.']);
    expect(onRestored).toHaveBeenCalled();
  });

  it.each([
    ['no answer', async (): Promise<RestoreAppliedDeletesResult> => Promise.reject(new Error('offline')), 'May not have come back. Restore this version again to check: no second copy is made', '“Offering”', 'Rock did not answer.'],
    ['a refusal', async (): Promise<RestoreAppliedDeletesResult> => ({ success: false, error: 'No access.' }), 'Did not come back', '“Offering”: No access.', 'Not everything was restored.'],
  ])('reports %s and reloads', async (_label, restore, title, item, headline) => {
    const { onRestored } = setup({ entries: [DELETED, POINT], restore });
    await press();
    await waitFor(() => expect(listed(title)).toEqual([item]));
    expect(screen.getByText(headline)).toBeInTheDocument();
    expect(onRestored).toHaveBeenCalled();
  });

  const conflict = async (): Promise<SaveFieldResult> => ({ status: 'conflict', itemId: ACT.sermon, field: 'DURATION', theirs: '50', by: null });
  const CHANGED_AGAIN = 'Changed again while restoring and left as it is';

  it('still recreates when a field changed again, and says both', async () => {
    const { client } = setup({ saveField: conflict });
    await press();
    expect(await screen.findByText('0 of 1 field was restored.')).toBeInTheDocument();
    expect(listed(CHANGED_AGAIN)).toEqual(['Duration on “Sermon”']);
    expect(listed('Came back')).toEqual(['“Offering”']);
    expect(client.restoreAppliedDeletes).toHaveBeenCalledWith(plan.channelId, 1);
  });

  it('says a field changed again and an activity did not come back', async () => {
    setup({ saveField: conflict, restore: async () => ({ success: true, restored: 0, came: [], failed: [{ title: 'Offering', error: 'Rock could not be reached.' }] }) });
    await press();
    await waitFor(() => expect(listed('Did not come back')).toEqual(['“Offering”: Rock could not be reached.']));
    expect(listed(CHANGED_AGAIN)).toEqual(['Duration on “Sermon”']);
  });

  it('does not try the activities after edit access is gone, and names them', async () => {
    const { client } = setup({ saveField: async () => ({ status: 'failed', reason: 'unauthorized', error: 'No access.' }) });
    await press();
    expect(await screen.findByText('Restore stopped: You no longer have edit access. 0 of 1 field was restored.')).toBeInTheDocument();
    expect(listed('Deleted activities not tried')).toEqual(['“Offering”']);
    expect(client.restoreAppliedDeletes).not.toHaveBeenCalled();
  });
});
