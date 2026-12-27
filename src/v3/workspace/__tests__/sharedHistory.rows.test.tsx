/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { setupHistoryTests, row, rowItem, expand, openEditor, barButton, press, timeline, menuDelete, toastUndo, titles, retype, key, spyActions, menu, commit, saveEditor } from '../__fixtures__/sharedHistory';

/* Issue 307, through the rendered workspace: the Timeline row changes and the delete toast. */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
setupHistoryTests();

describe('Timeline row changes', () => {
  it.each([
    ['Add activity at the end', () => fireEvent.click(screen.getByRole('button', { name: 'Add activity' }))],
    ['Add below', () => {
      expand('Sermon');
      fireEvent.click(within(rowItem('Sermon')).getByRole('button', { name: 'Add below' }));
    }],
    ['Add above', () => menu('Sermon', 'Add above')],
    ['Duplicate', () => menu('Sermon', 'Duplicate')],
    ['Duplicate by the swipe action', () => fireEvent.click(document.querySelector('[aria-label="Duplicate Sermon"]') as HTMLElement)],
    ['Delete', () => menuDelete('Sermon')],
    ['Move up', () => menu('Sermon', 'Move up')],
    ['Move down', () => menu('Sermon', 'Move down')],
  ])('takes back and puts back %s once it is stored', async (name, change) => {
    const actions = spyActions();
    timeline({ actions });
    const before = titles();
    change();
    await waitFor(() => expect(titles()).not.toEqual(before));
    await commit();
    // The fixture Rock takes no Save: a stored move is made on it as well.
    const sermon = fixturePlan({ canEdit: true }).activities.find((a) => a.titleText === 'Sermon')!.id;
    if (name.startsWith('Move')) await actions.moveActivity({ itemId: sermon, direction: name === 'Move up' ? 'up' : 'down' });
    const after = titles();
    // The fixture Rock never saw a row the Save made: its delete answers with the place the row stands in.
    if (/Add|Duplicate/.test(name)) {
      const position = after.findIndex((title, index) => title !== before[index]);
      jest.mocked(actions.deleteActivity).mockImplementationOnce(async ({ itemId }) => ({
        status: 'saved',
        itemId,
        restore: { title: '', durationMinutes: 0, songItemId: null, attributeValues: {}, afterItemId: null, position },
        history: { recorded: false, reason: 'unconfigured' },
      }));
    }
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
    await press('Redo');
    await waitFor(() => expect(titles()).toEqual(after));
  });

  it('takes back the first activity of an empty runsheet', async () => {
    const plan = { ...fixturePlan({ canEdit: true }), activities: [] };
    timeline({ plan });
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await saveEditor();
    expect(titles()).toHaveLength(1);
    await press('Undo');
    await waitFor(() => expect(screen.getByText('No activities yet')).toBeInTheDocument());
  });
});

describe('the delete toast and the bar share one history', () => {
  it('does not remove or restore the activity again after the toast has brought it back', async () => {
    const actions = spyActions();
    timeline({ actions });
    const before = titles();
    menuDelete('MC2');
    await toastUndo('MC2');
    await waitFor(() => expect(titles()).toEqual(before));
    expect(barButton('Undo')).toBeDisabled();
    await key();
    expect(titles()).toEqual(before);
    expect(actions.restoreActivity).toHaveBeenCalledTimes(1);
    expect(actions.deleteActivity).toHaveBeenCalledTimes(1);
  });

  it('runs that delete\'s own step when another change was made in between', async () => {
    const actions = spyActions();
    timeline({ actions });
    const before = titles();
    menuDelete('MC2');
    await screen.findByText('"MC2" deleted.');
    openEditor('Sermon');
    retype('Title', 'Message');
    await saveEditor();
    await toastUndo('MC2');
    await waitFor(() => expect(titles()).toContain('MC2'));
    expect(row('Message')).toBeInTheDocument();
    await press('Undo');
    expect(titles()).toEqual(before);
    expect(barButton('Undo')).toBeDisabled();
    expect(actions.restoreActivity).toHaveBeenCalledTimes(1);
    expect(actions.deleteActivity).toHaveBeenCalledTimes(1);
  });
});

describe('steps behind a delete that was undone', () => {
  it('still takes out an added activity after its delete and its rename have been undone', async () => {
    timeline();
    const before = titles();
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await saveEditor();
    openEditor('New activity');
    retype('Title', 'Prayer');
    await saveEditor();
    menuDelete('Prayer');
    await screen.findByText('"Prayer" deleted.');

    await press('Undo');
    await waitFor(() => expect(row('Prayer')).toBeInTheDocument());
    await press('Undo');
    await waitFor(() => expect(row('New activity')).toBeInTheDocument());
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
    expect(screen.queryByText(/Skipped/)).toBeNull();
  });

  it('can redo the delete that the toast took back', async () => {
    timeline();
    const before = titles();
    menuDelete('MC2');
    await toastUndo('MC2');
    await waitFor(() => expect(titles()).toEqual(before));
    expect(barButton('Redo')).toBeEnabled();
    await press('Redo');
    await waitFor(() => expect(titles()).toEqual(before.filter((title) => title !== 'MC2')));
  });
});
