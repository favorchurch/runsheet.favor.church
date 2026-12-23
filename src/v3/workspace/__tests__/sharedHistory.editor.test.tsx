/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useMemo } from 'react';
import { FIXTURE_NOW, fixtureServiceApi, sourcePlan } from '@/v3/actions/fixtures/data';
import { useCompareSet } from '@/v3/actions/useCompareSet';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { Harness, ok } from '@/v3/bulk/__fixtures__/harness';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { ACT, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { setupHistoryTests, row, editor, field, openEditor, barButton, press, rich, timeline, OCEANS, menuDelete, toastUndo, retype, key, wide } from '../__fixtures__/sharedHistory';

/* Issue 307, through the rendered workspace: what the activity editor records, and how an undone value shows in it. */

jest.mock('@/v3/editor/styles', () => ({}));
setupHistoryTests();

describe('song titles across the steps of Undo', () => {
  it('names a song that is put back after the plan stopped listing it', async () => {
    const save = jest.fn(ok);
    const fixture = fixturePlan({ canEdit: true });
    const planWith = (songItemId: number | null) => ({ ...fixture, activities: fixture.activities.map((a) => (a.id === ACT.sermon ? { ...a, songItemId } : a)) });
    const view = render(<Harness initial={{ layout: 'timeline' }} save={save} plan={planWith(77)} songs={{ [ACT.sermon]: [OCEANS] }} />);
    openEditor('Sermon');
    fireEvent.click(within(editor()).getByRole('button', { name: 'Remove Oceans' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    view.rerender(<Harness initial={{ layout: 'timeline' }} save={save} plan={planWith(null)} songs={{}} />);

    await press('Undo');
    expect(within(editor()).getByText('Oceans')).toBeInTheDocument();
    expect(within(editor()).queryByText('Song from the library')).toBeNull();
  });

  it('names the song of an activity brought back under a new id', async () => {
    timeline({ services: { searchPeople: async () => [], searchSongs: async () => [OCEANS] } });
    openEditor('Sermon');
    fireEvent.click(within(editor()).getByRole('button', { name: 'Add song' }));
    fireEvent.change(within(editor()).getByRole('searchbox', { name: 'Search the song library' }), { target: { value: 'Oce' } });
    fireEvent.click(await within(editor()).findByRole('button', { name: /^Oceans/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    menuDelete('Sermon');
    await toastUndo('Sermon');
    await waitFor(() => expect(row('Sermon')).toBeInTheDocument());
    openEditor('Sermon');
    expect(within(editor()).getByText('Oceans')).toBeInTheDocument();
  });
});

describe('a step Rock refuses', () => {
  it('keeps a field step where it was, puts the value back and says why; asking again takes it back', async () => {
    let refuse = false;
    const save = jest.fn(async (request: FieldSaveRequest) =>
      refuse ? { status: 'failed' as const, reason: 'rock-error' as const, error: 'Failed to save changes to Rock.' } : ok(request),
    );
    render(<Harness initial={{ layout: 'timeline' }} save={save} />);
    openEditor('Sermon');
    act(() => field('Title').focus());
    fireEvent.change(field('Title'), { target: { value: 'Message' } });
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));

    refuse = true;
    await press('Undo');
    expect(await screen.findByText('Could not undo "Message" (Title). Failed to save changes to Rock.')).toBeInTheDocument();
    await waitFor(() => expect(field('Title')).toHaveValue('Message'));
    expect(barButton('Undo')).toBeEnabled();
    expect(barButton('Redo')).toBeDisabled();

    refuse = false;
    await press('Undo');
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ value: 'Sermon' })));
    expect(field('Title')).toHaveValue('Sermon');
    expect(barButton('Redo')).toBeEnabled();
  });
});

describe('the activity editor and the steps of Undo', () => {
  it('cannot have an undone rich text change typed back by Cmd+Z in that field', async () => {
    const { sent } = timeline();
    openEditor('Sermon');
    const name = 'Detail';
    const before = field(name).textContent;
    act(() => field(name).focus());
    act(() => {
      rich(name).chain().focus('end').insertContent({ type: 'text', text: ' extra' }).run();
    });
    await waitFor(() => expect(sent()).toHaveLength(1));
    // The editor's own history joins changes under 500 ms apart into one.
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)));

    await press('Undo');
    expect(field(name).textContent).toBe(before);
    act(() => field(name).focus());
    fireEvent.keyDown(field(name), { key: 'z', code: 'KeyZ', ctrlKey: true });
    expect(field(name).textContent).toBe(before);
  });
});

describe('every field of the activity editor', () => {
  it('records each field as one step per visit, and shows each undone value at once in the open editor', async () => {
    wide();
    const { sent } = timeline({ services: { searchPeople: async () => [], searchSongs: async () => [OCEANS] } });
    openEditor('Sermon');
    const detail = field('Detail').textContent;
    const note = field('Lighting').textContent;

    retype('Title', 'Mess');
    retype('Title', 'Message');
    retype('Duration', '50');
    // The stepper is part of the Duration field: no second step.
    fireEvent.pointerDown(within(editor()).getByRole('button', { name: 'One minute longer' }));
    fireEvent.click(within(editor()).getByRole('button', { name: 'One minute longer' }));
    fireEvent.pointerDown(within(editor()).getByRole('button', { name: 'Remove Ptr. Noel Aquino' }));
    fireEvent.click(within(editor()).getByRole('button', { name: 'Remove Ptr. Noel Aquino' }));
    act(() => field('Detail').focus());
    act(() => {
      rich('Detail').chain().focus('end').insertContent({ type: 'text', text: ' detail-x' }).run();
    });
    fireEvent.pointerDown(within(editor()).getByRole('button', { name: 'Add song' }));
    fireEvent.click(within(editor()).getByRole('button', { name: 'Add song' }));
    fireEvent.change(within(editor()).getByRole('searchbox', { name: 'Search the song library' }), { target: { value: 'Oce' } });
    fireEvent.click(await within(editor()).findByRole('button', { name: /^Oceans/ }));
    act(() => field('Lighting').focus());
    act(() => {
      rich('Lighting').chain().focus('end').insertContent({ type: 'text', text: ' note-x' }).run();
    });

    await press('Undo');
    expect(field('Lighting').textContent).toBe(note);
    await press('Undo');
    expect(within(editor()).queryByText('Oceans')).toBeNull();
    await press('Undo');
    expect(field('Detail').textContent).toBe(detail);
    await press('Undo');
    expect(within(editor()).getByText('Ptr. Noel Aquino')).toBeInTheDocument();
    await press('Undo');
    expect(field('Duration')).toHaveValue('45');
    await press('Undo');
    expect(field('Title')).toHaveValue('Sermon');
    expect(barButton('Undo')).toBeDisabled();
    // Each is saved through the field save: the person goes back exactly as they were.
    await waitFor(() => expect(sent()).toContain('Ptr. Noel Aquino'));

    await press('Redo');
    expect(field('Title')).toHaveValue('Message');
    await press('Redo');
    expect(field('Duration')).toHaveValue('51');
  });

  it('records nothing for the rich text tidying what it opened, or a duration box restoring its value', async () => {
    const { save } = timeline();
    openEditor('Sermon');
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    retype('Duration', 'abc');
    fireEvent.blur(field('Duration'));
    expect(field('Duration')).toHaveValue('45');
    expect(barButton('Undo')).toBeDisabled();
    expect(save).not.toHaveBeenCalled();
  });
});

/** The real editing engine with the compare set the real route hands the workspace. */
function Compared({ save }: { save: typeof ok }) {
  const plan = useMemo(() => sourcePlan(true), []);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const compare = useCompareSet({ plan, api: fixtureServiceApi(), now: FIXTURE_NOW, offline: false });
  const editing = useActivityEditing({ plan, save, debounceMs: 10 });
  return <ServiceWorkspace plan={plan} title="Sunday Service" sub="Sun 13 Dec" offline={false} actions={actions} compare={compare} {...editing} />;
}

describe('Compare', () => {
  it('has no Undo or Redo and leaves the keys alone, while an editor opened over it still records', async () => {
    const save = jest.fn(ok);
    render(<Compared save={save} />);
    const group = await screen.findByRole('group', { name: 'Services on the same day' });
    fireEvent.click(await within(group).findByRole('button', { name: /^Compare with .*11:00 AM/ }));
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    fireEvent.click((await screen.findAllByRole('link', { name: /, open Sermon in 9AM$/ }))[0]);
    retype('Title', 'Message');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(await key()).toBe(true);

    fireEvent.click(within(group).getByRole('button', { name: /^Remove .*11:00 AM.* from compare$/ }));
    await press('Undo');
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ value: 'Sermon' })));
  });
});

/** Retitles Sermon to Message in the Timeline, over `save`, and returns what was sent. */
function retitled(save: jest.Mock) {
  render(<Harness initial={{ layout: 'timeline' }} save={save} />);
  openEditor('Sermon');
  act(() => field('Title').focus());
  fireEvent.change(field('Title'), { target: { value: 'Message' } });
  return () => save.mock.calls.map(([request]: [FieldSaveRequest]) => [request.baseValue, request.value]);
}

const answerLater = () => {
  let answer!: (result: unknown) => void;
  const promise = new Promise((resolve) => (answer = resolve));
  return { promise, answer };
};

describe('a step whose save goes wrong', () => {
  it('sends the old value again when the step gets no answer, since it may have landed', async () => {
    const save = jest.fn(ok);
    const sent = retitled(save);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    save.mockImplementationOnce(async () => {
      throw new Error('network');
    });

    await press('Undo');
    expect(await screen.findByText('Could not undo "Message" (Title). Could not reach the server.')).toBeInTheDocument();
    await waitFor(() => expect(sent()).toEqual([['Sermon', 'Message'], ['Message', 'Sermon'], ['Sermon', 'Message']]));
    expect(field('Title')).toHaveValue('Message');
    expect(barButton('Undo')).toBeEnabled();
  });

  it('does not take the failure of the save still in flight as the refusal of the undo', async () => {
    const first = answerLater();
    const save = jest.fn(ok);
    save.mockImplementationOnce(() => first.promise as ReturnType<typeof ok>);
    const sent = retitled(save);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));

    await press('Undo');
    await act(async () => first.answer({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' }));
    await waitFor(() => expect(sent()).toEqual([['Sermon', 'Message'], ['Message', 'Sermon']]));
    expect(screen.queryByText(/Could not undo/)).toBeNull();
    expect(field('Title')).toHaveValue('Sermon');
    expect(barButton('Redo')).toBeEnabled();
  });

  it('drops the step Rock answers with someone else\'s value, and says it was changed since', async () => {
    const save = jest.fn(ok);
    const sent = retitled(save);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    save.mockImplementationOnce(async (request) => ({ status: 'conflict', itemId: request.itemId, field: request.field, theirs: 'Theirs', by: null }) as never);

    await press('Undo');
    expect(await screen.findByText(/^Skipped .*\(Title\): it was changed since\.$/)).toBeInTheDocument();
    expect(sent()[1]).toEqual(['Message', 'Sermon']);
    expect(barButton('Undo')).toBeDisabled();
    expect(barButton('Redo')).toBeDisabled();
  });
});

/** The fixture with a second person column and every stored value in `fields`, as Rock loads it. */
function twoRoles() {
  const base = fixturePlan({ canEdit: true });
  return {
    ...base,
    columns: [...base.columns, { key: 'HOST', name: 'Host', kind: 'person' as const }],
    activities: base.activities.map((activity, index) => {
      const people = [...activity.people, { key: 'HOST', label: 'Host', names: index === 0 ? ['Hannah Lim'] : [] }];
      return { ...activity, people, fields: { ...activity.fields, ...Object.fromEntries(people.map((cell) => [cell.key, cell.names.join(', ')])) } };
    }),
  };
}

describe('a step of two fields Rock refuses one of', () => {
  it('can be asked for again, and puts back the one it refused', async () => {
    let refuse = false;
    const save = jest.fn(async (request: FieldSaveRequest) =>
      refuse && request.field === 'HOST' ? { status: 'failed' as const, reason: 'rock-error' as const, error: 'Failed to save changes to Rock.' } : ok(request),
    );
    render(<Harness plan={twoRoles()} save={save} />);
    const people = () => screen.getByRole('table', { name: 'Bulk edit grid' }).querySelector('[data-cell="0:2"]') as HTMLElement;
    const held = people().textContent;
    fireEvent.click(people());
    fireEvent.keyDown(people(), { key: 'Delete' });
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));

    refuse = true;
    await press('Undo');
    expect(await screen.findByText(/^Could not undo .*\(Host\)/)).toBeInTheDocument();
    refuse = false;
    await press('Undo');
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ field: 'HOST', value: 'Hannah Lim' })));
    await waitFor(() => expect(people()).toHaveTextContent(held!));
    expect(screen.queryByText(/Skipped/)).toBeNull();
  });
});

describe('what the editor leaves in the history', () => {
  it('starts a new step after typing back to where one began, instead of merging into the step below', async () => {
    timeline();
    openEditor('Sermon');
    retype('Title', 'Message');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    openEditor('Message');
    retype('Title', 'Messagex');
    retype('Title', 'Message');
    retype('Title', 'Talk');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    await press('Undo');
    expect(row('Message')).toBeInTheDocument();
    await press('Undo');
    expect(row('Sermon')).toBeInTheDocument();
    expect(barButton('Undo')).toBeDisabled();
  });

  it('records no step for a cleared title, and one step that returns the original after a valid then cleared one', async () => {
    timeline();
    openEditor('Sermon');
    retype('Title', '');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(barButton('Undo')).toBeDisabled();

    openEditor('Untitled activity');
    retype('Title', 'Message');
    retype('Title', '');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await press('Undo');
    expect(row('Sermon')).toBeInTheDocument();
    expect(screen.queryByText(/Skipped/)).toBeNull();
    expect(barButton('Undo')).toBeDisabled();
  });
});

describe('a step over a save that went wrong', () => {
  it('sends the old value when the save it takes back got no answer, since that one may have landed', async () => {
    const save = jest.fn(ok);
    save.mockImplementationOnce(async () => {
      throw new Error('network');
    });
    const sent = retitled(save);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await act(async () => undefined);

    await press('Undo');
    await waitFor(() => expect(sent()).toEqual([['Sermon', 'Message'], ['Message', 'Sermon']]));
    expect(field('Title')).toHaveValue('Sermon');
  });

  it('keeps a Redo that Rock refuses, says why, and applies it when asked again', async () => {
    const save = jest.fn(ok);
    retitled(save);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await press('Undo');
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    save.mockImplementationOnce(async () => ({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' }) as never);

    await press('Redo');
    expect(await screen.findByText('Could not redo "Sermon" (Title). Failed to save changes to Rock.')).toBeInTheDocument();
    await waitFor(() => expect(field('Title')).toHaveValue('Sermon'));
    expect(barButton('Redo')).toBeEnabled();

    await press('Redo');
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ value: 'Message' })));
    expect(field('Title')).toHaveValue('Message');
  });
});
