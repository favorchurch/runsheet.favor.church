/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { screen, waitFor, within } from '@testing-library/react';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { isAppOutdated, resetAppUpdateForTests } from '@/v3/recovery/appUpdate';
import { copyFromServer } from '@/v3/actions/fixtures/copyFromServer';
import { COPY_FROM, contents, copyIn, inSheet, press as click, renderCopy, settle, toast, toastUndo } from '@/v3/actions/fixtures/copyFromHarness';
import { barText, draftSend, pressSave } from '@/v3/bulk/__fixtures__/harness';
import { barButton, press, setupHistoryTests, titles, toBulk, toTimeline, setCell } from '@/v3/workspace/__fixtures__/sharedHistory';
import { ACT } from '@/v3/workspace/fixtures/data';

/* Issue 543 M8: Undo of a copy into this runsheet, from its message and from the shared undo. */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
setupHistoryTests();

const ROWS = ['Fast Songs', 'Baptism Video', 'Prayer for Families', 'Sermon'];
const COPIED = '2 added at the end, 2 updated.';
const copy = () => copyIn(ROWS, ['Duration']);
const added = () => titles().filter((title) => title === 'Baptism Video' || title === 'Prayer for Families');

describe('the copy', () => {
  it('lands the rows, says what happened and offers Undo', async () => {
    const { server } = renderCopy();
    await copy();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(toast(COPIED)).getByRole('button', { name: 'Undo' })).toBeEnabled();
    expect(added()).toEqual(['Baptism Video', 'Prayer for Families']);
    expect(server.writes).toEqual(['update Fast Songs', 'update Sermon', 'add Baptism Video', 'add Prayer for Families']);
  });
});

describe("the message's Undo takes the whole copy back at once", () => {
  it('in Cards', async () => {
    const { server } = renderCopy();
    const before = contents(server);
    await copy();
    await toastUndo(COPIED);
    await waitFor(() => expect(contents(server)).toEqual(before));
    expect(added()).toEqual([]);
    expect(screen.queryByText(COPIED)).not.toBeInTheDocument();
  });

  it('in the Table, stored and not as a change waiting for Save', async () => {
    const send = draftSend();
    const { server } = renderCopy({ send });
    const before = contents(server);
    toBulk();
    await copy();
    await toastUndo(COPIED);
    await waitFor(() => expect(contents(server)).toEqual(before));
    expect(barText()).not.toMatch(/not saved/);
    expect(send).not.toHaveBeenCalled();
  });

  it('after a copy that stopped part way, exactly what was written', async () => {
    const { server } = renderCopy({ server: copyFromServer({ failOn: 'Sermon' }) });
    const before = contents(server);
    await copy();
    expect(inSheet().getByText('Not everything was copied.')).toBeInTheDocument();
    expect(inSheet().getByText(/3 rows are in\./)).toBeInTheDocument();
    expect(inSheet().getByText(/Sermon: Rock stopped answering/)).toBeInTheDocument();
    await click(inSheet().getAllByRole('button', { name: 'Close' }).at(-1)!);
    await toastUndo('2 added at the end, 1 updated.');
    await waitFor(() => expect(contents(server)).toEqual(before));
    expect(server.writes.filter((write) => write.startsWith('save'))).toEqual(['save Fast Songs SONGITEMID']);
  });

  it('leaves what someone else changed since, and says so', async () => {
    const { server } = renderCopy();
    await copy();
    const baptism = server.plan().activities.find((row) => row.titleText === 'Baptism Video')!;
    server.elsewhere(baptism.id, { DESCRIPTION: '<p>Changed by Paolo</p>' });
    server.elsewhere(ACT.fastSongs, { SONGITEMID: '4' });
    await toastUndo(COPIED);
    await waitFor(() => expect(screen.getByText('Left as it is, changed since: Baptism Video, Fast Songs (Songs).')).toBeInTheDocument());
    const now = contents(server);
    expect(now.map((row) => row.title)).toContain('Baptism Video');
    expect(now.map((row) => row.title)).not.toContain('Prayer for Families');
    expect(server.plan().activities.find((row) => row.id === ACT.fastSongs)!.songItemId).toBe(4);
    expect(server.plan().activities.find((row) => row.id === ACT.sermon)!.durationMinutes).toBe(45);
  });

  it('says nothing was taken back when all of it was changed since', async () => {
    const { server } = renderCopy();
    await copyIn(['Fast Songs']);
    server.elsewhere(ACT.fastSongs, { SONGITEMID: '4' });
    const written = server.writes.length;
    await toastUndo('1 updated.');
    await waitFor(() => expect(screen.getByText('Nothing was taken back, changed since: Fast Songs (Songs).')).toBeInTheDocument());
    expect(server.writes).toHaveLength(written);
  });

  it('takes up where it stopped when a removal gets no answer', async () => {
    const { server } = renderCopy();
    const before = contents(server);
    await copy();
    server.fail('remove', 1);
    await toastUndo(COPIED);
    expect(added()).toEqual(['Baptism Video']);
    await toastUndo('Could not undo the copy. Rock did not answer.');
    await waitFor(() => expect(contents(server)).toEqual(before));
  });

  it('asks for a reload when the tab is older than the app, and does not say it is reloading (issue 806)', async () => {
    const { server } = renderCopy();
    await copy();
    jest.spyOn(server.client, 'read').mockRejectedValueOnce(new UnrecognizedActionError('gone'));
    await toastUndo(COPIED);
    expect(await screen.findByText('Could not undo the copy. It may not have finished. Reload the page first.')).toBeInTheDocument();
    expect(isAppOutdated()).toBe(true);
    resetAppUpdateForTests();
    await toastUndo('Could not undo the copy. It may not have finished. Reload the page first.');
    await waitFor(() => expect(added()).toEqual([]));
    expect(server.writes.length).toBeGreaterThan(0);
  });

  it('waits for a connection', async () => {
    const { server, again } = renderCopy();
    await copy();
    again({ offline: true });
    const written = server.writes.length;
    await toastUndo(COPIED);
    expect(screen.getByText('Could not undo the copy. It needs a connection.')).toBeInTheDocument();
    expect(server.writes).toHaveLength(written);
    again({ offline: false });
    await toastUndo('Could not undo the copy. It needs a connection.');
    await waitFor(() => expect(added()).toEqual([]));
  });
});

describe('later the copy is one step of the shared undo', () => {
  it('in Cards it is stored at once, and Redo puts the copy back', async () => {
    const { server } = renderCopy();
    const before = contents(server);
    await copy();
    const after = contents(server);
    await press('Undo');
    await settle();
    await waitFor(() => expect(contents(server)).toEqual(before));
    expect(barButton('Undo')).toBeDisabled();
    await press('Redo');
    await settle();
    await waitFor(() => expect(contents(server)).toEqual(after));
    await press('Undo');
    await settle();
    await waitFor(() => expect(contents(server)).toEqual(before));
  });

  it('in the Table it is a change waiting for Save, and Undo there takes it back again', async () => {
    const send = draftSend();
    const { server } = renderCopy({ send });
    await copy();
    const written = server.writes.length;
    toBulk();
    await press('Undo');
    await settle();
    await waitFor(() => expect(barText()).toBe('4 changes not saved'));
    expect(server.writes).toHaveLength(written);
    expect(send).not.toHaveBeenCalled();
    // One Undo of the draft takes the whole of it back, and the step is there again.
    await press('Undo');
    await waitFor(() => expect(barText()).not.toMatch(/not saved/));
    expect(barButton('Undo')).toBeEnabled();
    await press('Undo');
    await settle();
    await waitFor(() => expect(barText()).toBe('4 changes not saved'));
    await pressSave();
    expect(send).toHaveBeenCalledTimes(1);
    const sent = send.mock.calls[0][0];
    expect(sent.deletes.map((row) => row.itemId).sort()).toEqual([5000, 5001]);
    expect(sent.fields.map((cell) => [cell.itemId, cell.field]).sort()).toEqual([
      [ACT.fastSongs, 'SONGITEMID'],
      [ACT.sermon, 'DURATION'],
    ].sort());
    expect(server.writes).toHaveLength(written);
  });

  it('with changes waiting for Save, the menu entry is off and says so', async () => {
    renderCopy();
    toBulk();
    await setCell('Duration, MC1', '9');
    await click(screen.getByRole('button', { name: 'Service menu' }));
    const entry = screen.getByRole('menuitem', { name: `${COPY_FROM} Save first` });
    expect(entry).toHaveAttribute('aria-disabled', 'true');
    await click(entry);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    toTimeline();
  });
});
