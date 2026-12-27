/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Harness, barText } from '@/v3/bulk/__fixtures__/harness';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { setupHistoryTests, row, editor, field, expand, openEditor, barButton, press, timeline, toBulk, setCell, gridBox, retype, key, wide, Running, saveEditor } from '../__fixtures__/sharedHistory';

/* Issue 307, through the rendered workspace: the undo and redo keys in the Timeline. */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
setupHistoryTests();

describe('the keys in the Timeline', () => {
  const retitled = async (props: Parameters<typeof timeline>[0] = {}) => {
    const harness = timeline(props);
    openEditor('Sermon');
    retype('Title', 'Message');
    await saveEditor();
    expect(harness.send).toHaveBeenCalledTimes(1);
    return harness;
  };

  it('walk the history from the page, a row and a button, on any layout', async () => {
    await retitled();
    expect(await key(document.body)).toBe(false);
    expect(row('Sermon')).toBeInTheDocument();
    expect(await key(row('Sermon'), { shiftKey: true })).toBe(false);
    expect(row('Message')).toBeInTheDocument();
    expect(await key(barButton('Undo'), { key: 'я' })).toBe(false);
    expect(row('Sermon')).toBeInTheDocument();
    expect(await key(document.body, { key: 'y', code: 'KeyY' })).toBe(false);
    expect(row('Message')).toBeInTheDocument();
  });

  it('stay with a text field, a dialog, a menu and the editor shown as a sheet', async () => {
    await retitled();
    openEditor('MC1');
    // Under 1180 the editor is a sheet over the page.
    expect(await key(document.body)).toBe(true);
    expect(await key(field('Title'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));
    expand('MC1');
    fireEvent.click(screen.getByRole('button', { name: 'More actions for MC1' }));
    expect(await key(screen.getByRole('menu'))).toBe(true);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(await key(screen.getByRole('dialog'))).toBe(true);
    expect(row('Message')).toBeInTheDocument();
  });

  it('work again once a reload has taken the activity of an editor shown as a sheet', async () => {
    const plan = fixturePlan({ canEdit: true });
    const view = render(<Harness initial={{ layout: 'timeline' }} plan={plan} />);
    openEditor('Sermon');
    retype('Title', 'Message');
    await saveEditor();
    openEditor('MC1');
    view.rerender(<Harness initial={{ layout: 'timeline' }} plan={{ ...plan, activities: plan.activities.filter((a) => a.titleText !== 'MC1') }} />);
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Edit activity' })).toBeNull());
    expect(await key()).toBe(false);
    expect(row('Sermon')).toBeInTheDocument();
  });

  it('leave a draft editor beside the page alone from 1180, and work again once it is closed', async () => {
    wide();
    await retitled({ services: { searchPeople: async () => [], searchSongs: async () => [] } });
    openEditor('MC1');
    expect(await key(field('Title'))).toBe(true);
    expect(await key(field('Detail'))).toBe(true);
    fireEvent.click(within(editor()).getByRole('button', { name: 'Add song' }));
    const search = within(editor()).getByRole('searchbox', { name: 'Search the song library' });
    expect(await key(search)).toBe(true);
    // While the search popover is open the keys are not for the history, wherever they land.
    expect(await key(within(editor()).getByRole('heading', { name: 'Edit activity' }))).toBe(true);
    expect(row('Message')).toBeInTheDocument();
    fireEvent.keyDown(search, { key: 'Escape' });
    // With the focus inside a draft editor the keys undo typing only (D2).
    expect(await key(within(editor()).getByRole('heading', { name: 'Edit activity' }))).toBe(true);
    expect(row('Message')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));
    expect(await key(document.body)).toBe(false);
    expect(row('Sermon')).toBeInTheDocument();
  });

  it('take one step per press while Bulk edit is open: the cell, then the saved title as a draft change', async () => {
    const { send, sent } = await retitled();
    toBulk();
    await setCell('Duration, MC1', '9');
    await key(document.body);
    await waitFor(() => expect(gridBox('Duration, MC1')).toHaveValue('3'));
    expect(barText()).toBe('');
    await key(document.body);
    await act(() => new Promise((resolve) => setTimeout(resolve, 40)));
    // Undo of a saved step is a draft change in the Table: nothing is sent.
    expect(barText()).toBe('1 change not saved');
    expect(sent()).toEqual([]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('are off, with the buttons gone, while reading; editing again keeps the history', async () => {
    render(<Running />);
    await screen.findByRole('list', { name: 'Service flow' });
    openEditor('Sermon');
    retype('Title', 'Message');
    await saveEditor();
    fireEvent.click(screen.getByRole('button', { name: 'finish' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull());
    expect(await key()).toBe(true);
    expect(row('Message')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'resume' }));
    await press('Undo');
    expect(row('Sermon')).toBeInTheDocument();
  });

  it('are off, with no buttons, for a view-only person', async () => {
    render(<Harness initial={{ layout: 'timeline' }} plan={fixturePlan({ canEdit: false })} />);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(await key()).toBe(true);
  });
});
