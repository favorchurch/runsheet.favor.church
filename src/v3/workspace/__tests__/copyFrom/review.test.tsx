/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { screen, waitFor } from '@testing-library/react';
import { copyFromServer, fromPlan, PERSON_KEY } from '@/v3/actions/fixtures/copyFromServer';
import { chooseSource, contents, pressButton, renderCopy, settle, tick, toastUndo } from '@/v3/actions/fixtures/copyFromHarness';
import { barText, draftSend, pressSave } from '@/v3/bulk/__fixtures__/harness';
import { ACT } from '@/v3/workspace/fixtures/data';
import { gridBox, press, setupHistoryTests, titles, toBulk, toTimeline } from '@/v3/workspace/__fixtures__/sharedHistory';

/* Issue 543 M8: the cases where what Rock stores is not what the runsheet shows, or a call gets no answer. */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
setupHistoryTests();

const ADDED = ['Baptism Video', 'Prayer for Families'];
const added = () => titles().filter((title) => ADDED.includes(title!));

/** 6 December with a song on the Baptism Video, so a new row arrives with a length, a song and a person. */
const withSong = (channelId: number) => {
  const plan = fromPlan(channelId);
  return { ...plan, activities: plan.activities.map((row) => (row.id === 900 ? { ...row, songItemId: 7, fields: { ...row.fields, SONGITEMID: '7' } } : row)) };
};

async function copyRows(rows: readonly string[], { people = false } = {}) {
  await chooseSource();
  for (const row of rows) await tick(new RegExp(`#\\d+ ${row}`));
  if (people) await tick(/Include people/);
  await pressButton('Preview copy');
  await pressButton('Copy rows');
  await settle();
}

describe('Redo in the Table after the message took the copy back (R1)', () => {
  async function redone() {
    const send = draftSend();
    const server = copyFromServer({ from: withSong });
    renderCopy({ server, send });
    const before = contents(server);
    await copyRows(ADDED, { people: true });
    // Rock keeps a person's key in the cell, which the runsheet shows as the name.
    server.elsewhere(server.plan().activities.find((row) => row.titleText === 'Baptism Video')!.id, { PLATFORM: PERSON_KEY });
    await toastUndo('2 added at the end.');
    await waitFor(() => expect(contents(server)).toEqual(before));
    toBulk();
    await press('Redo');
    await settle();
    await waitFor(() => expect(barText()).toBe('2 changes not saved'));
    return { send, server };
  }

  it('brings the rows back with their length, song and people, as the runsheet shows them', async () => {
    const { send } = await redone();
    expect(gridBox('Duration, Baptism Video')).toHaveValue('4');
    await pressSave();
    expect(send.mock.calls[0][0].newRows[0]).toMatchObject({ title: 'Baptism Video', durationMinutes: 4, songItemId: 7, attributeValues: { PLATFORM: 'Liza Ramos' } });
  });

  it('lets a further Undo take them out again', async () => {
    await redone();
    await press('Undo');
    await settle();
    await waitFor(() => expect(barText()).not.toMatch(/not saved/));
    await press('Undo');
    await settle();
    expect(barText()).not.toMatch(/not saved/);
    await press('Redo');
    await settle();
    await waitFor(() => expect(barText()).toBe('2 changes not saved'));
    await press('Undo');
    await settle();
    toTimeline();
    expect(added()).toEqual([]);
  });
});

describe('an added row is measured against what the copy was to write (R2)', () => {
  it('is taken back although the read after the copy gets no answer', async () => {
    const server = copyFromServer();
    renderCopy({ server });
    const before = contents(server);
    await chooseSource();
    for (const row of ADDED) await tick(new RegExp(`#\\d+ ${row}`));
    await pressButton('Preview copy');
    server.fail('read');
    await pressButton('Copy rows');
    await settle();
    await toastUndo('2 added at the end.');
    await waitFor(() => expect(contents(server)).toEqual(before));
    expect(screen.queryByText(/changed since/)).not.toBeInTheDocument();
  });

  it('stays when someone changed it before the copy had answered', async () => {
    const server = copyFromServer();
    const apply = server.api.applyCopyFrom;
    server.api.applyCopyFrom = async (input) => {
      const result = await apply(input);
      // Another planner reaches the first new row while the rest are still being written.
      server.elsewhere(result.addedItemIds[0], { DESCRIPTION: '<p>Changed by Paolo</p>' });
      return result;
    };
    renderCopy({ server });
    await copyRows(ADDED);
    await toastUndo('2 added at the end.');
    await waitFor(() => expect(screen.getByText('Left as it is, changed since: Baptism Video.')).toBeInTheDocument());
    expect(added()).toEqual(['Baptism Video']);
  });
});

describe('a Redo that stopped part way (R3)', () => {
  it('leaves every row it put back for the next Undo to take', async () => {
    const server = copyFromServer();
    renderCopy({ server });
    const before = contents(server);
    await copyRows(ADDED);
    const after = contents(server);
    await press('Undo');
    await settle();
    await waitFor(() => expect(contents(server)).toEqual(before));
    server.fail('restore', 1);
    await press('Redo');
    await settle();
    expect(added()).toHaveLength(1);
    await press('Redo');
    await settle();
    await waitFor(() => expect(contents(server)).toEqual(after));
    await press('Undo');
    await settle();
    await waitFor(() => expect(contents(server)).toEqual(before));
    expect(screen.queryByText(/changed since/)).not.toBeInTheDocument();
  });
});

/** Each case: what this runsheet stores in one cell, the row copied over it, and what the cell then reads. */
const OVER = [
  { name: 'a length where none is stored', id: ACT.sermon, key: 'DURATION', stored: '', row: 'Sermon', replace: 'Duration', shown: '0', copied: '42', draft: '0' },
  { name: 'a song over music with none picked', id: ACT.slowSongs, key: 'SONGITEMID', stored: '0', row: 'Slow Songs', replace: null, shown: '', copied: '12', draft: '0' },
  { name: "a length in the classic editor's form", id: 7, key: 'DURATION', stored: '3.283333333333333', row: 'MC1', replace: 'Duration', shown: '3.283333', copied: '3', draft: '3.283333' },
  { name: "a person stored as that person's key", id: 7, key: 'PLATFORM', stored: PERSON_KEY, row: 'MC1', replace: 'People', shown: 'Liza Ramos', copied: 'Migs Fernandez', draft: 'Liza Ramos' },
] as const;

describe.each(OVER)('Undo and Redo of $name (R4)', ({ id, key, stored, row, replace, shown, copied, draft }) => {
  async function copiedOver(send = draftSend()) {
    const server = copyFromServer({ stored: { [id]: { [key]: stored } } });
    renderCopy({ server, send });
    const cell = () => server.plan().activities.find((one) => one.id === id)!.fields[key];
    expect(cell()).toBe(shown);
    await chooseSource();
    await tick(new RegExp(`#\\d+ ${row}`));
    if (replace === 'People') await tick(/Include people/);
    await pressButton('Preview copy');
    if (replace) await tick(new RegExp(`Replace ${replace}`));
    await pressButton('Copy rows');
    await settle();
    expect(cell()).toBe(copied);
    return { server, cell, send };
  }

  it('takes it back and puts it again, stored as it was', async () => {
    const { server, cell } = await copiedOver();
    await press('Undo');
    await settle();
    await waitFor(() => expect(cell()).toBe(shown));
    expect(server.held(id, key)).toBe(stored === '' ? '0' : stored);
    await press('Redo');
    await settle();
    await waitFor(() => expect(cell()).toBe(copied));
    expect(screen.queryByText(/changed since/)).not.toBeInTheDocument();
  });

  it('takes it back in the Table as a value Save takes', async () => {
    const { send } = await copiedOver();
    toBulk();
    await press('Undo');
    await settle();
    await waitFor(() => expect(barText()).toBe('1 change not saved'));
    await pressSave();
    expect(send.mock.calls[0][0].fields).toEqual([expect.objectContaining({ itemId: id, field: key, value: draft })]);
  });
});

describe('rows are read again between removals (R6)', () => {
  /** The server, with something done as soon as the first row has been removed. */
  function afterTheFirstRemoval(then: (server: ReturnType<typeof copyFromServer>) => void) {
    const server = copyFromServer();
    const remove = server.client.remove;
    let removals = 0;
    server.client.remove = async (id, baseFields) => {
      const result = await remove(id, baseFields);
      if (++removals === 1) then(server);
      return result;
    };
    renderCopy({ server });
    return server;
  }

  it('keeps a row someone edited while another was being removed', async () => {
    afterTheFirstRemoval(({ plan, elsewhere }) => elsewhere(plan().activities.find((row) => row.titleText === 'Baptism Video')!.id, { DESCRIPTION: '<p>Changed by Paolo</p>' }));
    await copyRows(ADDED);
    await toastUndo('2 added at the end.');
    await waitFor(() => expect(screen.getByText('Left as it is, changed since: Baptism Video.')).toBeInTheDocument());
    expect(added()).toEqual(['Baptism Video']);
  });

  it('stops and can be asked again when that read gets no answer', async () => {
    const server = afterTheFirstRemoval(({ fail }) => fail('read'));
    const before = contents(server);
    await copyRows(ADDED);
    await toastUndo('2 added at the end.');
    expect(added()).toEqual(['Baptism Video']);
    await toastUndo('Could not undo the copy. Could not read this service.');
    await waitFor(() => expect(contents(server)).toEqual(before));
  });
});
