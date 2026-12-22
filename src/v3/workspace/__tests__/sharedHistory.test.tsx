/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { clearMedia, Harness, mockMedia, ok, type HarnessProps } from '@/v3/bulk/__fixtures__/harness';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';
import type { WorkspaceSong } from '@/v3/workspace/types';

/* Issue 307: one undo history for the Timeline and Bulk edit, through the rendered workspace. */

// A loaded runner can take past the 1 s default for debounced saves to settle.
configure({ asyncUtilTimeout: 4000 });

jest.mock('@/v3/editor/styles', () => ({}));

beforeEach(() => {
  mockMedia();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  // jsdom has no layout: ProseMirror asks a Range where the caret is when it scrolls to it.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) });
});
afterEach(() => clearMedia());

const flow = () => screen.getByRole('list', { name: 'Service flow' });
const row = (title: string) => within(flow()).getByRole('button', { name: new RegExp(`^\\d{1,2}:\\d{2} [AP]M (?:\\d+ min|\\d+:\\d{2}) ${title}`) });
const editor = () => screen.getByRole('region', { name: 'Edit activity' });
const field = (name: string) => within(editor()).getByRole('textbox', { name });
const openEditor = (title: string) => {
  fireEvent.click(row(title));
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
};
const barButton = (name: 'Undo' | 'Redo') => within(document.querySelector('.v3-wsbar') as HTMLElement).getByRole('button', { name });
const press = async (name: 'Undo' | 'Redo') => {
  await act(async () => {
    fireEvent.click(barButton(name));
  });
};
const rich = (name: string) => (field(name) as unknown as { editor: Editor }).editor;

/** The Timeline with the real editing engine; `sent` lists what reached the save, newest last. */
function timeline(props: Partial<HarnessProps> = {}) {
  const save = jest.fn(ok);
  render(<Harness initial={{ layout: 'timeline' }} save={save} {...props} />);
  const sent = () => save.mock.calls.map(([request]: [FieldSaveRequest]) => request.value);
  return { save, sent };
}

const OCEANS = { id: 77, title: 'Oceans' } as unknown as WorkspaceSong;
const menuDelete = (title: string) => {
  fireEvent.click(screen.getByRole('button', { name: `More actions for ${title}` }));
  fireEvent.click(within(screen.getByRole('menu', { name: `More actions for ${title}` })).getByRole('menuitem', { name: 'Delete' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
};
/** The delete toast's own Undo, not the bar's. */
const toastUndo = async (title: string) => {
  const toast = (await screen.findByText(`"${title}" deleted.`)).closest('.v3-toast') as HTMLElement;
  await act(async () => {
    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
  });
};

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
