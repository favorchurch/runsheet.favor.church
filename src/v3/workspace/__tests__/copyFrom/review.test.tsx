/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { screen, waitFor } from '@testing-library/react';
import { copyFromServer, fromPlan, PERSON_KEY } from '@/v3/actions/fixtures/copyFromServer';
import { chooseSource, contents, pressButton, renderCopy, settle, tick, toastUndo } from '@/v3/actions/fixtures/copyFromHarness';
import { barText, draftSend, pressSave } from '@/v3/bulk/__fixtures__/harness';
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
