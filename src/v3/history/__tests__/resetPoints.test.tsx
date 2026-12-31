/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { RESET_MARK_FIELD_KEY, RESET_POINT_FIELD_KEY, type PutBackPreview } from '@/lib/v3/reset/types';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { groupVersions, planRestore } from '../model';
import { VersionHistory } from '../VersionHistory';

/* Issue 309: a reset in version history, and Restore on the versions before it. */

const plan = fixturePlan({ canEdit: true });
/** How the reset's controller says a put back ended (its PutBackEnd). */
type PutBackEnd =
  | { how: 'done' }
  | { how: 'differs'; activities: string[] }
  | { how: 'unchanged'; error?: string }
  | { how: 'stopped'; replaced?: true; error?: string }
  | { how: 'changed'; preview: PutBackPreview };
let id = 1;
const entry = (revision: number, fieldKey: string, summary: string, more: Partial<V3ChangeLogEntry> = {}): V3ChangeLogEntry => ({
  id: id++,
  channelId: plan.channelId,
  revision,
  entryIndex: 0,
  actorPersonId: 1,
  actorDisplayName: 'Mara Santos',
  changedAt: `2026-12-12T0${revision}:00:00.000Z`,
  itemId: null,
  fieldKey,
  beforeValue: null,
  afterValue: null,
  summary,
  ...more,
});
const point = (revision: number, summary = 'Reset to template "Sunday Service". 13 activities replaced by 18.') => entry(revision, RESET_POINT_FIELD_KEY, summary, { beforeValue: 'hash', afterValue: 'key-key-key' });
const mark = (revision: number, of: number, how: string) => entry(revision, RESET_MARK_FIELD_KEY, 'internal', { beforeValue: how, afterValue: String(of) });
const audio = (revision: number, before: string, after: string) => entry(revision, 'AUDIO', `Audio ${after}.`, { itemId: 11, beforeValue: before, afterValue: after });

const PREVIEW: PutBackPreview = { status: 'ready', back: 13, go: 18, changes: [], moved: false, editing: null, seen: 's1' };

async function open(entries: V3ChangeLogEntry[], preview: PutBackPreview | Error = PREVIEW, end: PutBackEnd = { how: 'done' }) {
  const saveField = jest.fn(async (input: { itemId: number; field: string; value: string }) => ({ status: 'saved' as const, ...input, history: { recorded: false } }));
  const putBack = {
    preview: jest.fn(async () => {
      if (preview instanceof Error) throw preview;
      return preview;
    }),
    restore: jest.fn(async () => end),
  };
  const client = { listChanges: async () => ({ success: true as const, available: true as const, currentRevision: 9, entries }), saveField };
  await act(async () => {
    render(<VersionHistory open onClose={() => undefined} plan={plan} client={client} putBack={putBack} now={new Date('2026-12-13T00:00:00Z')} timeZone="UTC" />);
  });
  const ask = async (index: number) => {
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /^Restore the version/ })[index]);
    });
  };
  const confirm = () => screen.getByRole('dialog', { name: 'Restore this version?' });
  const press = async () => {
    await act(async () => {
      fireEvent.click(within(confirm()).getByRole('button', { name: 'Restore version' }));
    });
  };
  return { putBack, saveField, ask, confirm, press };
}

it('a reset is one line, its marks are none, and one that was given up is not there', () => {
  const log = [mark(6, 5, 'done'), mark(5.5, 5, 'begun'), point(5), mark(4, 3, 'void'), point(3), audio(2, 'a', 'b')];
  expect(groupVersions(log, plan).map((version) => version.revision)).toEqual([5, 2]);
});

it('a reset never counts as something a restore leaves alone', () => {
  expect(planRestore([mark(4, 3, 'void'), point(3)], 1, plan)).toEqual({ writes: [], skipped: 0 });
});

it('Restore on the version before the reset puts the whole runsheet back', async () => {
  const { putBack, saveField, ask, confirm, press } = await open([mark(4, 3, 'done'), point(3), audio(2, 'a', 'b')]);
  await ask(0);
  expect(putBack.preview).toHaveBeenCalledWith(3);
  expect(confirm()).toHaveTextContent('All 13 activities come back as they were, with their people, songs and notes. The 18 there now go. This is saved as a new version on top, so you can undo it from here.');
  expect(confirm()).not.toHaveTextContent('again');
  await press();
  expect(putBack.restore).toHaveBeenCalledWith(3, PREVIEW);
  expect(saveField).not.toHaveBeenCalled();
  expect(screen.getByRole('status', { name: 'Restore result' })).toHaveTextContent('Restored the version from');
});

it('lists what changed since the reset before the person confirms', async () => {
  const { putBack, ask } = await open([point(3), audio(2, 'a', 'b')], { ...PREVIEW, changes: [{ kind: 'changed', activity: 'Sermon' }], moved: true });
  await ask(0);
  expect(within(screen.getByRole('list', { name: 'Changed since then' })).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Changed: Sermon', 'Activities moved']);
  expect(putBack.restore).not.toHaveBeenCalled();
});

it('a change made meanwhile is shown, and the sheet asks again', async () => {
  const { ask, confirm, press } = await open([point(3), audio(2, 'a', 'b')], PREVIEW, { how: 'changed', preview: { ...PREVIEW, changes: [{ kind: 'added', activity: 'Offering' }] } });
  await ask(0);
  await press();
  expect(confirm()).toHaveTextContent('The runsheet changed again.');
  expect(confirm()).toHaveTextContent('Added: Offering');
});

it('an older version says that it takes a second restore', async () => {
  const { ask, confirm, press } = await open([point(4), audio(3, 'b', 'c'), audio(2, 'a', 'b')]);
  await ask(1);
  expect(confirm()).toHaveTextContent('That is how it was right before the reset. Restore this version again after that');
  await press();
  expect(screen.getByRole('status', { name: 'Restore result' })).toHaveTextContent('again to take back what was changed before that');
});

it('once the runsheet is back, the second restore writes the older values and nothing from after the reset', async () => {
  const { putBack, saveField, ask, press } = await open(
    [mark(8, 7, 'done'), point(7, 'Put the runsheet back.'), audio(6, 'x', 'y'), point(4), audio(3, 'old', ''), entry(2, 'LIGHTING', 'Lighting set.', { itemId: 11, beforeValue: '', afterValue: 'on' })],
    { ...PREVIEW, go: 0 },
  );
  await ask(3);
  await press();
  expect(putBack.restore).not.toHaveBeenCalled();
  expect(saveField.mock.calls.map(([input]) => [input.itemId, input.field, input.value])).toEqual([[11, 'AUDIO', 'old']]);
}, 20_000);

it.each<[string, PutBackEnd, string]>([
  ['nothing changed', { how: 'unchanged' }, 'Could not restore. Nothing was changed. Try again.'],
  ['activities that differ', { how: 'differs', activities: ['Sermon'] }, 'not every activity is as it was'],
])('says %s', async (_case, end, words) => {
  const { ask, press } = await open([point(3), audio(2, 'a', 'b')], PREVIEW, end);
  await ask(0);
  await press();
  expect(screen.getByRole('status', { name: 'Restore result' })).toHaveTextContent(words);
  expect(screen.getByRole('status', { name: 'Restore result' })).not.toHaveTextContent('It is saved as a new version');
});

it('after a reset to an empty template the runsheet is still put back whole', async () => {
  const { putBack, ask, confirm, press } = await open([point(3), audio(2, 'a', 'b')], { ...PREVIEW, back: 14, go: 0 });
  await ask(0);
  expect(confirm()).toHaveTextContent('All 14 activities come back as they were, with their people, songs and notes. This is saved');
  await press();
  expect(putBack.restore).toHaveBeenCalledTimes(1);
});

it('cannot be closed while it puts the runsheet back', async () => {
  const { putBack, ask, confirm, press } = await open([point(3), audio(2, 'a', 'b')]);
  let done: (end: PutBackEnd) => void = () => undefined;
  putBack.restore.mockReturnValue(new Promise((resolve) => (done = resolve)));
  await ask(0);
  await press();
  for (const sheet of [confirm(), screen.getByRole('dialog', { name: 'Version history' })]) expect(within(sheet).getByRole('button', { name: 'Close' })).toBeDisabled();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(confirm()).toBeInTheDocument();
  await act(async () => done({ how: 'done' }));
  expect(within(screen.getByRole('dialog', { name: 'Version history' })).getByRole('button', { name: 'Close' })).toBeEnabled();
});

it('leaves a stopped put back to its own sheet', async () => {
  const { ask, press } = await open([point(3), audio(2, 'a', 'b')], PREVIEW, { how: 'stopped' });
  await ask(0);
  await press();
  expect(screen.getByRole('status', { name: 'Restore result' })).toBeEmptyDOMElement();
});

it('a preview that could not be read restores nothing', async () => {
  const { ask, confirm } = await open([point(3), audio(2, 'a', 'b')], new Error('gone'));
  await ask(0);
  expect(confirm()).toHaveTextContent('Could not check what comes back.');
  expect(within(confirm()).getByRole('button', { name: 'Restore version' })).toBeDisabled();
});
