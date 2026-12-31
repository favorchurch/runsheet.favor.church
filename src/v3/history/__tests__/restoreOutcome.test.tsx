/**
 * @jest-environment jsdom
 */
/** What a restore does after a save is refused or unanswered, and how the sheet words it. */
import '@testing-library/jest-dom';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { APPLY_POINT_FIELD_KEY } from '@/lib/v3/apply/types';
import type { PlanFailureReason, SaveFieldInput, SaveFieldResult } from '@/lib/v3/plan/types';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import type { HistoryClient, RestoreAppliedDeletesResult } from '../types';
import { VersionHistory } from '../VersionHistory';

configure({ asyncUtilTimeout: 5000 });

const plan = fixturePlan({ canEdit: true });
const GONE = 9001;

function entry(revision: number, itemId: number | null, fieldKey: string, beforeValue: string | null = null, afterValue: string | null = null): V3ChangeLogEntry {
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
    summary: `Change ${revision}`,
  };
}

const titled = plan.activities.filter((a) => a.titleText).slice(0, 7);
const durationOn = (id: number) => `Duration on “${plan.activities.find((a) => a.id === id)!.titleText}”`;

/** An apply point, the offering it deleted, then one duration change on each of `count` activities. */
function log(count: number, deleted = true): V3ChangeLogEntry[] {
  return [
    ...(deleted ? [entry(1, null, APPLY_POINT_FIELD_KEY), entry(2, GONE, 'activity', 'Offering', null)] : [entry(1, null, 'order')]),
    ...titled.slice(0, count).map((a, i) => entry(3 + i, a.id, 'DURATION', '1', String(a.durationMinutes))),
  ];
}

type Answer = 'saved' | 'changed' | 'no-answer' | PlanFailureReason;

function answering(answers: Answer[]) {
  let call = 0;
  return async (input: SaveFieldInput): Promise<SaveFieldResult> => {
    const answer = answers[call++] ?? 'saved';
    if (answer === 'no-answer') throw new Error('offline');
    if (answer === 'saved') return { status: 'saved', itemId: input.itemId, field: input.field, value: input.value, history: { recorded: true } };
    if (answer === 'changed') return { status: 'conflict', itemId: input.itemId, field: input.field, theirs: 'SECRET', by: null };
    return { status: 'failed', reason: answer, error: 'SECRET' };
  };
}

async function restore({
  count,
  answers,
  came = async () => ({ success: true, restored: 1, came: ['Offering'], failed: [] }),
  deleted = true,
}: {
  deleted?: boolean;
  count: number;
  answers: Answer[];
  came?: () => Promise<RestoreAppliedDeletesResult>;
}) {
  const client = {
    listChanges: jest.fn(async () => ({ success: true, available: true, entries: log(count, deleted) })),
    saveField: jest.fn(answering(answers)),
    previewAppliedDeletes: jest.fn(async () => ({ success: true as const, comingBack: [GONE], back: {} })),
    restoreAppliedDeletes: jest.fn(came),
  } satisfies HistoryClient;
  const onRestored = jest.fn();
  render(<VersionHistory open onClose={jest.fn()} plan={plan} client={client} onRestored={onRestored} />);
  const rows = within(await screen.findByRole('list', { name: 'Versions' })).getAllByRole('listitem');
  fireEvent.click(within(rows[rows.length - 1]).getByRole('button'));
  const dialog = screen.getByRole('dialog', { name: 'Restore this version?' });
  const button = within(dialog).getByRole('button', { name: 'Restore version' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Restore this version?' })).not.toBeInTheDocument());
  const result = screen.getByRole('status', { name: 'Restore result' });
  const list = (title: string) => within(result).queryByRole('list', { name: title });
  const items = (title: string) => within(list(title)!).getAllByRole('listitem').map((li) => li.textContent);
  return { client, onRestored, result, list, items };
}

describe('a refused value', () => {
  it.each([
    ['rejected', 'the old value cannot be saved'],
    ['invalid', 'this field cannot be edited'],
    ['not-found', 'not found on this runsheet'],
    ['rock-error', 'Rock returned an error'],
    ['conflict', 'it changed again'],
  ] satisfies Array<[PlanFailureReason, string]>)(
    'with reason %s is noted and the restore goes on to the next field and the activities',
    async (reason, phrase) => {
      const { client, onRestored, result, items } = await restore({ count: 3, answers: [reason] });

      expect(client.saveField).toHaveBeenCalledTimes(3);
      expect(client.restoreAppliedDeletes).toHaveBeenCalledTimes(1);
      expect(onRestored).toHaveBeenCalled();
      expect(result).toHaveTextContent('2 of 3 fields were restored.');
      expect(items('Not restored')).toEqual([`${durationOn(titled[0].id)}: ${phrase}`]);
      expect(items('Came back')).toEqual(['“Offering”']);
      expect(result).not.toHaveTextContent('SECRET');
    },
  );

  it('names a field someone else changed as left as it is, and goes on', async () => {
    const { client, result, items } = await restore({ count: 3, answers: ['changed', 'changed'] });

    expect(client.saveField).toHaveBeenCalledTimes(3);
    expect(client.restoreAppliedDeletes).toHaveBeenCalledTimes(1);
    expect(items('Changed again while restoring and left as they are')).toEqual([durationOn(titled[0].id), durationOn(titled[1].id)]);
    expect(result).not.toHaveTextContent('SECRET');
  });

  it('reloads nothing when every field was refused and there is nothing to bring back', async () => {
    const { client, onRestored } = await restore({ count: 2, answers: ['rejected', 'rejected'], deleted: false });

    expect(client.restoreAppliedDeletes).not.toHaveBeenCalled();
    expect(onRestored).not.toHaveBeenCalled();
    expect(client.listChanges).toHaveBeenCalledTimes(1);
  });

  it('shows five of a longer list and how many more', async () => {
    const { result, items } = await restore({ count: 7, answers: Array(7).fill('rejected') });

    expect(result).toHaveTextContent('0 of 7 fields were restored.');
    expect(items('Not restored')).toHaveLength(6);
    expect(items('Not restored')[5]).toBe('and 2 more');
  });
});

describe('stopping early', () => {
  it('stops when edit access is gone, and names what was not tried', async () => {
    const { client, onRestored, result, items } = await restore({ count: 3, answers: ['unauthorized'] });

    expect(client.saveField).toHaveBeenCalledTimes(1);
    expect(client.restoreAppliedDeletes).not.toHaveBeenCalled();
    expect(onRestored).not.toHaveBeenCalled();
    expect(result).toHaveTextContent('Restore stopped: You no longer have edit access. 0 of 3 fields were restored.');
    expect(items('Not tried')).toEqual([durationOn(titled[1].id), durationOn(titled[2].id)]);
    expect(items('Deleted activities not tried')).toEqual(['“Offering”']);
  });

  it('stops at a save with no answer, reloads, and does not say that one failed', async () => {
    const { client, onRestored, result, list, items } = await restore({ count: 3, answers: ['no-answer'] });

    expect(client.saveField).toHaveBeenCalledTimes(1);
    expect(client.restoreAppliedDeletes).not.toHaveBeenCalled();
    expect(onRestored).toHaveBeenCalled();
    expect(client.listChanges).toHaveBeenCalledTimes(2);
    expect(result).toHaveTextContent('Restore stopped: Rock did not answer. 0 of 3 fields were confirmed restored.');
    expect(list('Not restored')).not.toBeInTheDocument();
    expect(items('No answer, so it may have been saved')).toEqual([durationOn(titled[0].id)]);
    expect(items('Not tried')).toHaveLength(2);
  });

  it('stops after three Rock errors in a row', async () => {
    const { client, onRestored, result, items } = await restore({ count: 5, answers: ['rock-error', 'rock-error', 'rock-error'] });

    // Nothing is confirmed saved, but a Rock error can leave part of a write behind.
    expect(onRestored).toHaveBeenCalled();
    expect(client.listChanges).toHaveBeenCalledTimes(2);

    expect(client.saveField).toHaveBeenCalledTimes(3);
    expect(client.restoreAppliedDeletes).not.toHaveBeenCalled();
    expect(result).toHaveTextContent('Restore stopped: Rock returned three errors in a row.');
    expect(items('Not restored')).toHaveLength(3);
    expect(items('Not tried')).toHaveLength(2);
    expect(items('Deleted activities not tried')).toEqual(['“Offering”']);
  });

  it.each(['saved', 'changed', 'rejected'] as Answer[])('counts Rock errors only in a row: a %s between starts again', async (between) => {
    const { client } = await restore({ count: 6, answers: ['rock-error', 'rock-error', between, 'rock-error', 'rock-error'] });

    expect(client.saveField).toHaveBeenCalledTimes(6);
    expect(client.restoreAppliedDeletes).toHaveBeenCalledTimes(1);
  });
});

describe('the deleted activities', () => {
  it('names the ones that did not come back', async () => {
    const { items } = await restore({
      count: 1,
      answers: [],
      came: async () => ({ success: true, restored: 0, came: [], failed: [{ title: 'Offering', error: 'Rock could not be reached.' }] }),
    });

    expect(items('Did not come back')).toEqual(['“Offering”: Rock could not be reached.']);
  });

  it('does not claim a restore with no answer failed, and reloads', async () => {
    const { onRestored, list, items } = await restore({ count: 1, answers: ['rejected'], came: () => Promise.reject(new Error('offline')) });

    expect(list('Did not come back')).not.toBeInTheDocument();
    expect(items('May not have come back. Restore this version again to check: no second copy is made')).toEqual(['“Offering”']);
    expect(onRestored).toHaveBeenCalled();
  });

  it('are named in the usual sentence when everything is restored', async () => {
    const { result } = await restore({ count: 1, answers: [] });

    expect(result.textContent).toMatch(/^Restored the version from .+\. 1 deleted activity came back: “Offering”\. It is saved as a new version on top\.$/);
  });
});

describe('the announcement', () => {
  it('is one region that is there before the result is', async () => {
    const client = { listChanges: jest.fn(async () => ({ success: true, available: true, entries: log(1) })), saveField: jest.fn(answering([])) } satisfies HistoryClient;
    render(<VersionHistory open onClose={jest.fn()} plan={plan} client={client} />);

    expect(screen.getByRole('status', { name: 'Restore result' })).toBeEmptyDOMElement();
  });
});

it('says the prep start stays, not that the version already matches, when only prep changed since', async () => {
  const entries = [entry(1, null, 'order'), entry(2, null, 'prep-start', null, '7:30:00 AM')];
  const client = {
    listChanges: jest.fn(async () => ({ success: true, available: true, entries })),
    saveField: jest.fn(answering([])),
  } satisfies HistoryClient;
  render(<VersionHistory open onClose={jest.fn()} plan={plan} client={client} />);
  const rows = within(await screen.findByRole('list', { name: 'Versions' })).getAllByRole('listitem');
  fireEvent.click(within(rows[rows.length - 1]).getByRole('button'));
  expect(await screen.findByText('The prep start stays as it is now.')).toBeInTheDocument();
  expect(screen.queryByText(/already matches/)).not.toBeInTheDocument();
  expect(screen.queryByText(/moved or deleted activities/)).not.toBeInTheDocument();
});
