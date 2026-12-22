/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Harness, ok } from '@/v3/bulk/__fixtures__/harness';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import { setupHistoryTests, place, editor, field, openEditor, barButton, press, timeline, OCEANS, menuDelete, toastUndo, titles, retype, spyActions } from '../__fixtures__/sharedHistory';

/* Issue 307, through the rendered workspace: undoing a delete. */

jest.mock('@/v3/editor/styles', () => ({}));
setupHistoryTests();

describe('undoing a delete', () => {
  it('brings back the whole activity, a value still being saved included, through field saves and activity actions only', async () => {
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
    // The first save is still out when the activity is deleted.
    const save = jest.fn(ok).mockImplementationOnce(() => new Promise(() => undefined));
    render(<Harness initial={{ layout: 'timeline' }} plan={plan} actions={actions} save={save} songs={{ [ACT.sermon]: [OCEANS] }} />);
    const before = titles();
    openEditor('Sermon');
    const people = within(editor()).getAllByRole('button', { name: /^Remove / }).map((b) => b.getAttribute('aria-label'));
    const detail = field('Detail').textContent;
    const note = field('Lighting').textContent;
    retype('Title', 'Message');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    menuDelete('Message');
    await toastUndo('Message');

    await waitFor(() => expect(titles()).toEqual(before.map((title) => (title === 'Sermon' ? 'Message' : title))));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    const restoredId = save.mock.calls[1][0].itemId;
    expect(restoredId).not.toBe(ACT.sermon);
    expect(save.mock.calls[1][0]).toEqual(expect.objectContaining({ value: 'Message', baseValue: 'Sermon' }));
    expect((actions.restoreActivity as jest.Mock).mock.calls[0][0].snapshot).toEqual(expect.objectContaining({ songItemId: 77 }));
    openEditor('Message');
    expect(within(editor()).getByText('Oceans')).toBeInTheDocument();
    expect(field('Duration')).toHaveValue('45');
    expect(within(editor()).getAllByRole('button', { name: /^Remove / }).map((b) => b.getAttribute('aria-label'))).toEqual(people);
    expect(field('Detail').textContent).toBe(detail);
    expect(field('Lighting').textContent).toBe(note);
    // Nothing else was called: no roster change and no message to anyone.
    expect(actions.deleteActivity).toHaveBeenCalledTimes(1);
    expect(actions.restoreActivity).toHaveBeenCalledTimes(1);
    for (const other of [actions.addActivity, actions.moveActivity, actions.duplicateActivity]) expect(other).not.toHaveBeenCalled();
  });

  it('keeps a value still in its typing pause when it was deleted, and saves it on the activity that comes back', async () => {
    const { save } = timeline();
    const before = titles();
    openEditor('Sermon');
    retype('Title', 'Message');
    menuDelete('Message');
    // Deleted inside the pause: nothing had been sent.
    expect(save).not.toHaveBeenCalled();
    await toastUndo('Message');

    await waitFor(() => expect(titles()).toEqual(before.map((title) => (title === 'Sermon' ? 'Message' : title))));
    await waitFor(() =>
      expect(save.mock.calls.map(([request]) => request).filter((request) => request.itemId !== ACT.sermon)).toEqual([
        expect.objectContaining({ value: 'Message', baseValue: 'Sermon' }),
      ]),
    );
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
