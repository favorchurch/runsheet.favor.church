/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { resetAppUpdateForTests } from '@/v3/recovery/appUpdate';
import type { SaveFieldResult } from '@/lib/v3/plan/types';
import { Harness, ok } from '@/v3/bulk/__fixtures__/harness';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { setupHistoryTests, place, editor, field, openEditor, barButton, press, timeline, OCEANS, menuDelete, toastUndo, titles, retype, row, spyActions, saveEditor } from '../__fixtures__/sharedHistory';

/* Issue 307, through the rendered workspace: undoing a delete. */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
setupHistoryTests();

describe('undoing a delete', () => {
  it('brings back the whole activity, a value saved just before included, through activity actions only', async () => {
    // A real plan names a song on the activity itself: the songs list is loaded from those ids.
    const fixture = fixturePlan({ canEdit: true });
    const plan = { ...fixture, activities: fixture.activities.map((a) => (a.id === ACT.sermon ? { ...a, songItemId: 77 } : a)) };
    const actions = spyActions(plan);
    // Rock's delete answers with the song it holds on the row; the fixture's snapshot is blank.
    const remove = actions.deleteActivity as jest.Mock;
    const blank = remove.getMockImplementation()!;
    remove.mockImplementation(async (input) => {
      const result = await blank(input);
      return { ...result, restore: { ...result.restore, songItemId: 77 } };
    });
    const save = jest.fn(ok);
    render(<Harness initial={{ layout: 'timeline' }} plan={plan} actions={actions} save={save} songs={{ [ACT.sermon]: [OCEANS] }} />);
    const before = titles();
    openEditor('Sermon');
    const people = within(editor()).getAllByRole('button', { name: /^Remove / }).map((b) => b.getAttribute('aria-label'));
    const detail = field('Detail').textContent;
    const note = field('Lighting').textContent;
    retype('Title', 'Message');
    await saveEditor();
    menuDelete('Message');
    await toastUndo('Message');

    await waitFor(() => expect(titles()).toEqual(before.map((title) => (title === 'Sermon' ? 'Message' : title))));
    expect((actions.restoreActivity as jest.Mock).mock.calls[0][0].snapshot).toEqual(expect.objectContaining({ songItemId: 77 }));
    openEditor('Message');
    expect(within(editor()).getByText('Oceans')).toBeInTheDocument();
    expect(field('Duration')).toHaveValue('45');
    expect(within(editor()).getAllByRole('button', { name: /^Remove / }).map((b) => b.getAttribute('aria-label'))).toEqual(people);
    expect(field('Detail').textContent).toBe(detail);
    expect(field('Lighting').textContent).toBe(note);
    // Nothing else was called: no field save, no roster change and no message to anyone.
    expect(save).not.toHaveBeenCalled();
    expect(actions.deleteActivity).toHaveBeenCalledTimes(1);
    expect(actions.restoreActivity).toHaveBeenCalledTimes(1);
    for (const other of [actions.addActivity, actions.moveActivity, actions.duplicateActivity]) expect(other).not.toHaveBeenCalled();
  });

  it('names what this person just stored, by Save and then by Undo, as what the delete is over', async () => {
    const actions = spyActions();
    // The reload has not landed: only this page knows of the two writes.
    render(<Harness initial={{ layout: 'timeline' }} actions={actions} save={jest.fn(ok)} />);
    const over = () => (actions.deleteActivity as jest.Mock).mock.lastCall![0].baseFields;
    openEditor('Sermon');
    retype('Duration', '50');
    await saveEditor();
    menuDelete('Sermon');
    await waitFor(() => expect(titles()).not.toContain('Sermon'));
    expect(over()).toMatchObject({ ACTIVITYTITLE: 'Sermon', DURATION: '50' });

    openEditor('MC1');
    const was = (field('Duration') as HTMLInputElement).value;
    retype('Duration', '9');
    await saveEditor();
    await press('Undo');
    await waitFor(() => expect(row('MC1')).toHaveTextContent(`${was} min`));
    menuDelete('MC1');
    await waitFor(() => expect(titles()).not.toContain('MC1'));
    expect(over()).toMatchObject({ ACTIVITYTITLE: 'MC1', DURATION: was });
  });

  it.each([
    ['another value', 77],
    ['the value from before', 45],
  ])('names what the reload shows once an Undo met someone else\'s change to %s', async (_what, theirs) => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    const remove = actions.deleteActivity as jest.Mock;
    remove.mockResolvedValue({ status: 'failed', reason: 'conflict', error: 'It was changed since.' });
    const save = jest.fn(async (r: FieldSaveRequest): Promise<SaveFieldResult> => ({ status: 'conflict', itemId: r.itemId, field: r.field, theirs: String(theirs), by: null }));
    const view = render(<Harness initial={{ layout: 'timeline' }} plan={plan} actions={actions} save={save} />);
    openEditor('Sermon');
    retype('Duration', '50');
    await saveEditor();
    await press('Undo');
    await waitFor(() => expect(save).toHaveBeenCalled());

    const activities = plan.activities.map((a) => (a.id === ACT.sermon ? { ...a, durationMinutes: theirs, fields: { ...a.fields, DURATION: String(theirs) } } : a));
    view.rerender(<Harness initial={{ layout: 'timeline' }} plan={{ ...plan, activities }} actions={actions} save={save} />);
    menuDelete('Sermon');
    await waitFor(() => expect(remove).toHaveBeenCalledTimes(1));
    expect(remove.mock.lastCall![0].baseFields).toMatchObject({ ACTIVITYTITLE: 'Sermon', DURATION: String(theirs) });
  });

  it('drops what was typed and not saved with the delete, and brings the stored activity back', async () => {
    const { save, send } = timeline();
    const before = titles();
    openEditor('Sermon');
    retype('Title', 'Message');
    menuDelete('Sermon');
    await toastUndo('Sermon');

    await waitFor(() => expect(titles()).toEqual(before));
    expect(save).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['had written', true],
    ['had not written', false],
  ])('asks again with the same key after a restore that got no answer and %s', async (_name, wrote) => {
    const actions = spyActions();
    const restore = actions.restoreActivity as jest.Mock;
    const real = restore.getMockImplementation()!;
    const made = new Map<string, unknown>();
    // Rock: one activity per request key.
    const rock = async (input: { requestKey: string }) => {
      if (!made.has(input.requestKey)) made.set(input.requestKey, await real(input));
      return made.get(input.requestKey);
    };
    restore.mockImplementation(rock);
    restore.mockImplementationOnce(async (input) => {
      if (wrote) await rock(input);
      throw new Error('network');
    });
    timeline({ actions });
    const before = titles();
    menuDelete('MC2');
    await screen.findByText('"MC2" deleted.');
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);

    await press('Undo');
    expect(await screen.findByText('Could not bring back "MC2". It could not be confirmed. Reloading from Rock.')).toBeInTheDocument();
    expect(barButton('Undo')).toBeEnabled();
    clock.mockReturnValue(now + 9_000);
    await press('Undo');
    expect(await screen.findByText('Still checking whether "MC2" came back. Try Undo again in a few seconds.')).toBeInTheDocument();
    expect(restore).toHaveBeenCalledTimes(1);

    clock.mockReturnValue(now + 11_000);
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
    expect(restore.mock.calls[1][0].requestKey).toBe(restore.mock.calls[0][0].requestKey);
    expect(made.size).toBe(1);

    // Confirmed: deleting it again and bringing it back is a new request.
    await press('Redo');
    await waitFor(() => expect(place('MC2')).toBe(-1));
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
    expect(restore.mock.calls[2][0].requestKey).not.toBe(restore.mock.calls[0][0].requestKey);
  });

  it('does not say nothing was changed when a tab older than the app asks again after no answer (issue 806)', async () => {
    const actions = spyActions();
    (actions.restoreActivity as jest.Mock).mockRejectedValueOnce(new Error('network')).mockRejectedValueOnce(new UnrecognizedActionError('gone'));
    timeline({ actions });
    menuDelete('MC2');
    await screen.findByText('"MC2" deleted.');
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    await press('Undo');
    await screen.findByText('Could not bring back "MC2". It could not be confirmed. Reloading from Rock.');
    clock.mockReturnValue(now + 11_000);
    await press('Undo');
    expect(await screen.findByText('Could not bring back "MC2". An earlier try may have been saved. Reload the page first.')).toBeInTheDocument();
    resetAppUpdateForTests();
  });

  it('does not say a delete changed nothing when its first try got no answer, from the menu and from Redo (issue 806)', async () => {
    const actions = spyActions();
    const remove = actions.deleteActivity as jest.Mock;
    const fail = () => remove.mockRejectedValueOnce(new Error('network')).mockRejectedValueOnce(new UnrecognizedActionError('gone'));
    timeline({ actions });
    const before = titles();
    fail();
    menuDelete('MC2');
    await screen.findByText('Could not delete "MC2". It may not have saved. Reloading from Rock.');
    menuDelete('MC2');
    await screen.findByText('Could not delete "MC2". An earlier try may have been saved. Reload the page first.');
    resetAppUpdateForTests();

    // One that is answered settles it.
    menuDelete('MC2');
    await screen.findByText('"MC2" deleted.');
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
    fail();
    await press('Redo');
    await screen.findByText('Could not take out "MC2". It may not have saved. Reloading from Rock.');
    await press('Redo');
    await screen.findByText('Could not take out "MC2". An earlier try may have been saved. Reload the page first.');
    resetAppUpdateForTests();
  });

  it('never makes a second copy once the activity an unanswered restore made has been deleted too', async () => {
    const actions = spyActions();
    const restore = actions.restoreActivity as jest.Mock;
    const real = restore.getMockImplementation()!;
    const made = new Map<string, { itemId: number }>();
    // Rock: the request key finds the activity it made only while that activity is there.
    const gone = new Set<number>();
    const remove = (actions.deleteActivity as jest.Mock).getMockImplementation()!;
    (actions.deleteActivity as jest.Mock).mockImplementation((input: { itemId: number }) => {
      gone.add(input.itemId);
      return remove(input);
    });
    const rock = async (input: { requestKey: string }) => {
      const found = made.get(input.requestKey);
      if (!found || gone.has(found.itemId)) made.set(input.requestKey, await real(input));
      return made.get(input.requestKey)!;
    };
    restore.mockImplementation(rock);
    const plan = fixturePlan({ canEdit: true });
    const mc2 = plan.activities.find((a) => a.id === ACT.mc2)!;
    const view = render(<Harness initial={{ layout: 'timeline' }} plan={plan} actions={actions} />);
    restore.mockImplementationOnce(async (input) => {
      await rock(input);
      throw new Error('network');
    });
    menuDelete('MC2');
    await screen.findByText('"MC2" deleted.');
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    await press('Undo');
    await screen.findByText('Could not bring back "MC2". It could not be confirmed. Reloading from Rock.');

    // The reload shows what that call made, and the planner deletes it too.
    const [{ itemId }] = [...made.values()];
    view.rerender(<Harness initial={{ layout: 'timeline' }} plan={{ ...plan, activities: [...plan.activities.filter((a) => a.id !== ACT.mc2), { ...mc2, id: itemId }] }} actions={actions} />);
    await waitFor(() => expect(place('MC2')).toBeGreaterThan(-1));
    menuDelete('MC2');
    await waitFor(() => expect(place('MC2')).toBe(-1));

    clock.mockReturnValue(now + 11_000);
    await press('Undo');
    await waitFor(() => expect(place('MC2')).toBeGreaterThan(-1));
    await press('Undo');
    expect(titles().filter((title) => title === 'MC2')).toHaveLength(1);
    expect(restore).toHaveBeenCalledTimes(2);
  });

  it('keeps the step after a Rock error, and waits before sending its key again', async () => {
    const actions = spyActions();
    const restore = actions.restoreActivity as jest.Mock;
    restore.mockResolvedValueOnce({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    timeline({ actions });
    const before = titles();
    menuDelete('MC2');
    await screen.findByText('"MC2" deleted.');
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);

    await press('Undo');
    expect(await screen.findByText('Could not bring back "MC2". Failed to save changes to Rock.')).toBeInTheDocument();
    expect(barButton('Undo')).toBeEnabled();
    expect(barButton('Redo')).toBeDisabled();
    clock.mockReturnValue(now + 9_000);
    await press('Undo');
    expect(await screen.findByText('Still checking whether "MC2" came back. Try Undo again in a few seconds.')).toBeInTheDocument();
    expect(restore).toHaveBeenCalledTimes(1);

    clock.mockReturnValue(now + 11_000);
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
    expect(restore.mock.calls[1][0].requestKey).toBe(restore.mock.calls[0][0].requestKey);
  });

  it('does not take a later activity of that title for one a restore Rock refused had made', async () => {
    const plan = fixturePlan({ canEdit: true });
    const mc2 = plan.activities.find((a) => a.id === ACT.mc2)!;
    const actions = spyActions(plan);
    const restore = actions.restoreActivity as jest.Mock;
    restore.mockResolvedValueOnce({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    const view = render(<Harness initial={{ layout: 'timeline' }} plan={plan} actions={actions} />);
    const count = () => titles().filter((title) => title === 'MC2').length;
    menuDelete('MC2');
    await screen.findByText('"MC2" deleted.');
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    await press('Undo');
    await screen.findByText('Could not bring back "MC2". Failed to save changes to Rock.');

    // Someone else's activity of the same title arrives, and the planner deletes it.
    view.rerender(<Harness initial={{ layout: 'timeline' }} plan={{ ...plan, activities: [...plan.activities.filter((a) => a.id !== ACT.mc2), { ...mc2, id: 999_999 }] }} actions={actions} />);
    await waitFor(() => expect(count()).toBe(1));
    menuDelete('MC2');
    await waitFor(() => expect(count()).toBe(0));

    clock.mockReturnValue(now + 11_000);
    await press('Undo');
    await waitFor(() => expect(count()).toBe(1));
    await press('Undo');
    await waitFor(() => expect(count()).toBe(2));
    expect(restore).toHaveBeenCalledTimes(3);
    expect(restore.mock.calls[2][0].requestKey).toBe(restore.mock.calls[0][0].requestKey);
  });

  it('keeps the step when the restore is rejected, and sends it again at once', async () => {
    const actions = spyActions();
    const restore = actions.restoreActivity as jest.Mock;
    restore.mockResolvedValueOnce({ status: 'failed', reason: 'rejected', error: 'Not allowed.' });
    timeline({ actions });
    const before = titles();
    menuDelete('MC2');
    await screen.findByText('"MC2" deleted.');

    await press('Undo');
    expect(await screen.findByText('Could not bring back "MC2". Not allowed.')).toBeInTheDocument();
    expect(barButton('Undo')).toBeEnabled();
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
    expect(restore).toHaveBeenCalledTimes(2);
  });
});

describe('an unanswered restore and other deletes', () => {
  it('is still sent again with its key after another activity of that title, and a new one, were deleted', async () => {
    const fixture = fixturePlan({ canEdit: true });
    // As a plan from Rock holds it, the stored title is among the fields. MC1 takes MC2's: the title tells them apart no more.
    const retitle = (activity: (typeof fixture.activities)[number], title: string) => ({ ...activity, title, titleText: title, fields: { ...activity.fields, ACTIVITYTITLE: title } });
    const plan = { ...fixture, activities: fixture.activities.map((a) => (a.id === ACT.mc1 || a.id === ACT.mc2 ? retitle(a, 'MC2') : a)) };
    const sermon = plan.activities.find((a) => a.id === ACT.sermon)!;
    const actions = spyActions(plan);
    const restore = actions.restoreActivity as jest.Mock;
    restore.mockImplementationOnce(async () => {
      throw new Error('network');
    });
    const view = render(<Harness initial={{ layout: 'timeline' }} plan={plan} actions={actions} />);
    const count = () => titles().filter((title) => title === 'MC2').length;
    // The later of the two rows with this title is the one deleted first.
    const later = within(screen.getByRole('list', { name: 'Service flow' })).getAllByRole('button', { name: /min MC2/ })[1];
    fireEvent.click(later);
    fireEvent.click(screen.getByRole('button', { name: 'More actions for MC2' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
    await screen.findByText('"MC2" deleted.');
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    await press('Undo');
    await screen.findByText('Could not bring back "MC2". It could not be confirmed. Reloading from Rock.');

    // The reload also shows an activity someone else added since.
    const added = retitle({ ...sermon, id: 999_999 }, 'Visitor slot');
    view.rerender(<Harness initial={{ layout: 'timeline' }} plan={{ ...plan, activities: [...plan.activities.filter((a) => a.id !== ACT.mc2), added] }} actions={actions} />);
    await waitFor(() => expect(titles()).toContain('Visitor slot'));
    menuDelete('MC2');
    await waitFor(() => expect(count()).toBe(0));
    menuDelete('Visitor slot');
    await waitFor(() => expect(titles()).not.toContain('Visitor slot'));

    clock.mockReturnValue(now + 11_000);
    await press('Undo');
    await waitFor(() => expect(titles()).toContain('Visitor slot'));
    await press('Undo');
    await waitFor(() => expect(count()).toBe(1));
    await press('Undo');
    await waitFor(() => expect(count()).toBe(2));
    expect(restore).toHaveBeenCalledTimes(4);
    expect(restore.mock.calls[3][0].requestKey).toBe(restore.mock.calls[0][0].requestKey);
    expect(screen.queryByText(/Skipped/)).toBeNull();
  });
});
