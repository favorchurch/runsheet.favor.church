/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { dayBar, pressCompare } from '@/v3/actions/__fixtures__/compareMenu';
import { useMemo } from 'react';
import { FIXTURE_NOW, fixtureServiceApi, sourcePlan } from '@/v3/actions/fixtures/data';
import { useCompareSet } from '@/v3/actions/useCompareSet';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { Harness, draftSend, ok, pressSave } from '@/v3/bulk/__fixtures__/harness';
import { SONG_FIELD_KEY } from '@/lib/v3/plan/types';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import type { SaveFieldResult } from '@/lib/v3/plan/types';
import { ACT, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { setupHistoryTests, row, editor, field, openEditor, barButton, press, rich, timeline, OCEANS, menuDelete, toastUndo, retype, key, wide, saveEditor, layoutButton } from '../__fixtures__/sharedHistory';

/* Issue 307, through the rendered workspace: what the activity editor records, and how an undone value shows in it. */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
setupHistoryTests();

describe('song titles across the steps of Undo', () => {
  it('names a song that is put back after the plan stopped listing it', async () => {
    const save = jest.fn(ok);
    const send = draftSend();
    const fixture = fixturePlan({ canEdit: true });
    const planWith = (songItemId: number | null) => ({
      ...fixture,
      activities: fixture.activities.map((a) => (a.id === ACT.sermon ? { ...a, songItemId, fields: { ...a.fields, [SONG_FIELD_KEY]: songItemId === null ? '' : String(songItemId) } } : a)),
    });
    const view = render(<Harness initial={{ layout: 'timeline' }} save={save} send={send} plan={planWith(77)} songs={{ [ACT.sermon]: [OCEANS] }} />);
    openEditor('Sermon');
    fireEvent.click(within(editor()).getByRole('button', { name: 'Remove Oceans' }));
    await saveEditor();
    view.rerender(<Harness initial={{ layout: 'timeline' }} save={save} send={send} plan={planWith(null)} songs={{}} />);

    await press('Undo');
    openEditor('Sermon');
    expect(within(editor()).getByText('Oceans')).toBeInTheDocument();
    expect(within(editor()).queryByText('Song from the library')).toBeNull();
  });

  it('names the song of an activity brought back under a new id', async () => {
    timeline({ services: { searchPeople: async () => [], searchSongs: async () => [OCEANS] } });
    openEditor('Sermon');
    fireEvent.click(within(editor()).getByRole('button', { name: 'Add song' }));
    fireEvent.change(within(editor()).getByRole('searchbox', { name: 'Search the song library' }), { target: { value: 'Oce' } });
    fireEvent.click(await within(editor()).findByRole('button', { name: /^Oceans/ }));
    // Named at once, before anything is saved.
    expect(within(editor()).getByText('Oceans')).toBeInTheDocument();
    expect(within(editor()).queryByText('Song from the library')).toBeNull();
    await saveEditor();

    menuDelete('Sermon');
    await toastUndo('Sermon');
    await waitFor(() => expect(row('Sermon')).toBeInTheDocument());
    openEditor('Sermon');
    expect(within(editor()).getByText('Oceans')).toBeInTheDocument();
  });
});

/** Retitles Sermon to Message in the editor and saves it. */
async function saved(props: Parameters<typeof timeline>[0] = {}) {
  const harness = timeline(props);
  openEditor('Sermon');
  retype('Title', 'Message');
  await saveEditor();
  return harness;
}

describe('a step Rock refuses', () => {
  it('keeps a field step where it was, puts the value back and says why; asking again takes it back', async () => {
    let refuse = false;
    const save = jest.fn(async (request: FieldSaveRequest) =>
      refuse ? { status: 'failed' as const, reason: 'rock-error' as const, error: 'Failed to save changes to Rock.' } : ok(request),
    );
    await saved({ save });

    refuse = true;
    await press('Undo');
    expect(await screen.findByText('Could not undo "Message" (Title). Failed to save changes to Rock.')).toBeInTheDocument();
    await waitFor(() => expect(row('Message')).toBeInTheDocument());
    expect(barButton('Undo')).toBeEnabled();
    expect(barButton('Redo')).toBeDisabled();

    refuse = false;
    await press('Undo');
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ value: 'Sermon' })));
    expect(row('Sermon')).toBeInTheDocument();
    expect(barButton('Redo')).toBeEnabled();
  });
});

describe('a Save after a step of Undo', () => {
  it('shows what it stored, also when that is the value Undo took back', async () => {
    await saved({ save: jest.fn(ok) });
    await press('Undo');
    await waitFor(() => expect(row('Sermon')).toBeInTheDocument());

    openEditor('Sermon');
    retype('Title', 'Message');
    await saveEditor();

    expect(row('Message')).toBeInTheDocument();
    openEditor('Message');
    expect(field('Title')).toHaveValue('Message');
  });
});

describe('the editor opened while a step of Undo is still being written', () => {
  const REFUSED = { status: 'failed' as const, reason: 'rock-error' as const, error: 'Failed to save changes to Rock.' };
  /** Sermon retitled "Message" and saved, then Undo, its write held until the test answers it. */
  async function undoing() {
    let resolve!: (result: SaveFieldResult) => void;
    let held!: FieldSaveRequest;
    const save = jest.fn((request: FieldSaveRequest) => {
      held = request;
      return new Promise<SaveFieldResult>((done) => (resolve = done));
    });
    const { send } = await saved({ save });
    await press('Undo');
    const answer = async (result?: SaveFieldResult) => {
      await waitFor(() => expect(save).toHaveBeenCalled());
      await act(async () => resolve(result ?? (await ok(held))));
    };
    return { send, answer };
  }
  const typeOver = () => {
    openEditor('Sermon');
    retype('Title', 'Word');
    fireEvent.click(within(editor()).getByRole('button', { name: 'Save' }));
  };
  const titleSent = (send: ReturnType<typeof draftSend>) => send.mock.calls[1]![0].fields;

  it('shows the value Undo put back', async () => {
    await undoing();
    openEditor('Sermon');
    expect(field('Title')).toHaveValue('Sermon');
  });

  it('saves what is typed over it once the write is done, over the value Undo put back', async () => {
    const { send, answer } = await undoing();
    typeOver();
    await act(() => new Promise((done) => setTimeout(done, 60)));
    expect(send).toHaveBeenCalledTimes(1);
    await answer();
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(titleSent(send)).toEqual([expect.objectContaining({ baseValue: 'Sermon', value: 'Word' })]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the stored value again, as the row does, when Rock does not take the write', async () => {
    const { answer } = await undoing();
    openEditor('Sermon');
    await answer(REFUSED);
    await waitFor(() => expect(field('Title')).toHaveValue('Message'));
    expect(row('Message')).toBeInTheDocument();
  });

  it('saves what was typed over a value Rock did not take over the stored one, with nothing to review', async () => {
    const { send, answer } = await undoing();
    typeOver();
    await answer(REFUSED);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(titleSent(send)).toEqual([expect.objectContaining({ baseValue: 'Message', value: 'Word' })]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the activity editor and the steps of Undo', () => {
  it('cannot have an undone rich text change typed back by Cmd+Z in that field', async () => {
    timeline();
    openEditor('Sermon');
    const name = 'Detail';
    const before = field(name).textContent;
    act(() => field(name).focus());
    act(() => {
      rich(name).chain().focus('end').insertContent({ type: 'text', text: ' extra' }).run();
    });
    await saveEditor();

    await press('Undo');
    openEditor('Sermon');
    expect(field(name).textContent).toBe(before);
    act(() => field(name).focus());
    fireEvent.keyDown(field(name), { key: 'z', code: 'KeyZ', ctrlKey: true });
    expect(field(name).textContent).toBe(before);
  });
});

describe('every field of the activity editor', () => {
  it('records one step for each field a Save stored, and each Undo stores the value from before', async () => {
    wide();
    const { sent } = timeline({ services: { searchPeople: async () => [], searchSongs: async () => [OCEANS] } });
    openEditor('Sermon');
    const detail = field('Detail').textContent;
    const note = field('Lighting').textContent;

    retype('Title', 'Mess');
    retype('Title', 'Message');
    retype('Duration', '50');
    fireEvent.click(within(editor()).getByRole('button', { name: 'One minute longer' }));
    fireEvent.click(within(editor()).getByRole('button', { name: 'Remove Ptr. Noel Aquino' }));
    act(() => field('Detail').focus());
    act(() => {
      rich('Detail').chain().focus('end').insertContent({ type: 'text', text: ' detail-x' }).run();
    });
    fireEvent.click(within(editor()).getByRole('button', { name: 'Add song' }));
    fireEvent.change(within(editor()).getByRole('searchbox', { name: 'Search the song library' }), { target: { value: 'Oce' } });
    fireEvent.click(await within(editor()).findByRole('button', { name: /^Oceans/ }));
    act(() => field('Lighting').focus());
    act(() => {
      rich('Lighting').chain().focus('end').insertContent({ type: 'text', text: ' note-x' }).run();
    });
    // Nothing is recorded, and nothing sent, before Save.
    expect(barButton('Undo')).toBeDisabled();
    expect(sent()).toEqual([]);
    await saveEditor();

    // Six fields changed: six steps, taken back one at a time.
    for (let step = 0; step < 6; step++) {
      expect(barButton('Undo')).toBeEnabled();
      await press('Undo');
      await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
    }
    expect(barButton('Undo')).toBeDisabled();
    // Each is saved through the field save: the person goes back exactly as they were.
    await waitFor(() => expect(sent()).toContain('Ptr. Noel Aquino'));
    openEditor('Sermon');
    expect(field('Title')).toHaveValue('Sermon');
    expect(field('Duration')).toHaveValue('45');
    expect(field('Detail').textContent).toBe(detail);
    expect(field('Lighting').textContent).toBe(note);
    expect(within(editor()).getByText('Ptr. Noel Aquino')).toBeInTheDocument();
    expect(within(editor()).queryByText('Oceans')).toBeNull();
  });

  it('records nothing for the rich text tidying what it opened, or a duration that is not one', async () => {
    const { save, send } = timeline();
    openEditor('Sermon');
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    // Opening tidies the rich text: that is no change.
    expect(within(editor()).getByRole('button', { name: 'Save' })).toBeDisabled();
    retype('Duration', 'abc');
    fireEvent.blur(field('Duration'));
    expect(field('Duration')).toHaveValue('abc');
    fireEvent.click(within(editor()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Edit activity' })).toBeNull());
    expect(barButton('Undo')).toBeDisabled();
    expect(save).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});

/** The real editing engine with the compare set the real route hands the workspace. */
function Compared({ save, send }: { save: typeof ok; send: ReturnType<typeof draftSend> }) {
  const plan = useMemo(() => sourcePlan(true), []);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const compare = useCompareSet({ plan, api: fixtureServiceApi(), now: FIXTURE_NOW, offline: false });
  const editing = useActivityEditing({ plan, save, debounceMs: 10 });
  const draft = useMemo(() => ({ identity: null, tabs: null, send }), [send]);
  return <ServiceWorkspace plan={plan} title="Sunday Service" sub="Sun 13 Dec" offline={false} actions={actions} compare={compare} draft={draft} {...editing} />;
}

describe('Compare', () => {
  it('has no Undo or Redo and leaves the keys alone, while an editor opened over it still records', async () => {
    const save = jest.fn(ok);
    const send = draftSend();
    render(<Compared save={save} send={send} />);
    await dayBar();
    pressCompare('11:00 AM');
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    fireEvent.click((await screen.findAllByRole('link', { name: /, open Sermon in 9AM$/ }))[0]);
    // Over Compare the heading names this service too (runsheet 542).
    const panel = await screen.findByRole('region', { name: 'Edit activity · 9AM' });
    const title = within(panel).getByRole('textbox', { name: 'Title' });
    act(() => title.focus());
    fireEvent.change(title, { target: { value: 'Message' } });
    await act(async () => {
      fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Edit activity · 9AM' })).toBeNull());
    expect(send).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
    expect(await key()).toBe(true);

    pressCompare('11:00 AM', false);
    await press('Undo');
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ value: 'Sermon' })));
  });
});

const sentValues = (save: jest.Mock) => save.mock.calls.map(([request]: [FieldSaveRequest]) => [request.baseValue, request.value]);

describe('a step whose save goes wrong', () => {
  it('sends the old value again when the step gets no answer, since it may have landed', async () => {
    const save = jest.fn(ok);
    await saved({ save });
    save.mockImplementationOnce(async () => {
      throw new Error('network');
    });

    await press('Undo');
    expect(await screen.findByText('Could not undo "Message" (Title). Could not reach the server.')).toBeInTheDocument();
    await waitFor(() => expect(sentValues(save)).toEqual([['Message', 'Sermon'], ['Sermon', 'Message']]));
    expect(row('Message')).toBeInTheDocument();
    expect(barButton('Undo')).toBeEnabled();
  });

  it('records no step for a Save that failed, so there is nothing to take back', async () => {
    const send = draftSend();
    send.mockImplementationOnce(async () => ({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' }));
    const { save } = timeline({ send });
    openEditor('Sermon');
    retype('Title', 'Message');
    await act(async () => {
      fireEvent.click(within(editor()).getByRole('button', { name: 'Save' }));
    });
    expect(field('Title')).toHaveValue('Message');
    expect(barButton('Undo')).toBeDisabled();
    expect(save).not.toHaveBeenCalled();
  });

  it('drops the step Rock answers with someone else\'s value, and says it was changed since', async () => {
    const save = jest.fn(ok);
    await saved({ save });
    save.mockImplementationOnce(async (request) => ({ status: 'conflict', itemId: request.itemId, field: request.field, theirs: 'Theirs', by: null }) as never);

    await press('Undo');
    expect(await screen.findByText(/^Skipped .*\(Title\): it was changed since\.$/)).toBeInTheDocument();
    expect(sentValues(save)[0]).toEqual(['Message', 'Sermon']);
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

describe('two person columns a Save stored', () => {
  it('records a step for each column, and one Rock refused can be asked for again', async () => {
    let refuse = false;
    const save = jest.fn(async (request: FieldSaveRequest) =>
      refuse && request.field === 'HOST' ? { status: 'failed' as const, reason: 'rock-error' as const, error: 'Failed to save changes to Rock.' } : ok(request),
    );
    render(<Harness plan={twoRoles()} save={save} />);
    const people = () => screen.getByRole('table', { name: 'Table grid' }).querySelector('[data-cell="0:2"]') as HTMLElement;
    const held = people().textContent;
    fireEvent.click(people());
    fireEvent.keyDown(people(), { key: 'Delete' });
    await pressSave();
    fireEvent.click(layoutButton('Cards'));
    expect(save).not.toHaveBeenCalled();

    refuse = true;
    await press('Undo');
    expect(await screen.findByText(/^Could not undo .*\(Host\)/)).toBeInTheDocument();
    refuse = false;
    await press('Undo');
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ field: 'HOST', value: 'Hannah Lim' })));
    await press('Undo');
    fireEvent.click(layoutButton('Table'));
    await waitFor(() => expect(people()).toHaveTextContent(held!));
    expect(screen.queryByText(/Skipped/)).toBeNull();
  });
});

describe('what a Save leaves in the history', () => {
  it('records one step for each Save, whatever was typed on the way', async () => {
    timeline();
    openEditor('Sermon');
    retype('Title', 'Message');
    await saveEditor();
    openEditor('Message');
    retype('Title', 'Messagex');
    retype('Title', 'Message');
    retype('Title', 'Talk');
    await saveEditor();

    await press('Undo');
    expect(row('Message')).toBeInTheDocument();
    await press('Undo');
    expect(row('Sermon')).toBeInTheDocument();
    expect(barButton('Undo')).toBeDisabled();
  });

  it('records no step for a cleared title, which Save refuses and sends nothing', async () => {
    const { send } = timeline();
    openEditor('Sermon');
    retype('Title', '');
    await act(async () => {
      fireEvent.click(within(editor()).getByRole('button', { name: 'Save' }));
    });
    expect(send).not.toHaveBeenCalled();
    expect(field('Title')).toHaveFocus();
    expect(barButton('Undo')).toBeDisabled();
    fireEvent.click(within(editor()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Edit activity' })).toBeNull());
    expect(row('Sermon')).toBeInTheDocument();
    expect(barButton('Undo')).toBeDisabled();
  });
});

describe('a Save that got no answer', () => {
  it('keeps what was typed and records no step', async () => {
    const send = draftSend();
    send.mockImplementationOnce(async () => {
      throw new Error('network');
    });
    const { save } = timeline({ send });
    openEditor('Sermon');
    retype('Title', 'Message');
    await act(async () => {
      fireEvent.click(within(editor()).getByRole('button', { name: 'Save' }));
    });
    expect(field('Title')).toHaveValue('Message');
    expect(barButton('Undo')).toBeDisabled();
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps a Redo that Rock refuses, says why, and applies it when asked again', async () => {
    const save = jest.fn(ok);
    await saved({ save });
    await press('Undo');
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    save.mockImplementationOnce(async () => ({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' }) as never);

    await press('Redo');
    expect(await screen.findByText('Could not redo "Sermon" (Title). Failed to save changes to Rock.')).toBeInTheDocument();
    await waitFor(() => expect(row('Sermon')).toBeInTheDocument());
    expect(barButton('Redo')).toBeEnabled();

    await press('Redo');
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ value: 'Message' })));
    expect(row('Message')).toBeInTheDocument();
  });
});
