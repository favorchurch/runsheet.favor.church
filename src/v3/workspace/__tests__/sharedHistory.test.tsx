/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useMemo, useState } from 'react';
import { FIXTURE_NOW, fixtureServiceApi, sourcePlan } from '@/v3/actions/fixtures/data';
import { useCompareSet } from '@/v3/actions/useCompareSet';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { ServiceWorkspace, type ServiceWorkspaceProps } from '@/v3/workspace/ServiceWorkspace';
import type { WorkspaceActions } from '@/v3/workspace/types';
import type { Editor } from '@tiptap/react';
import { clearMedia, DURING, Harness, MANILA, mockMedia, ok, type HarnessProps } from '@/v3/bulk/__fixtures__/harness';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { ACT, fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import type { WorkspaceSong } from '@/v3/workspace/types';

/* Issue 307: one undo history for the Timeline and Bulk edit, through the rendered workspace. */

// A loaded runner can take past the 1 s default for debounced saves to settle.
configure({ asyncUtilTimeout: 4000 });

jest.mock('@/v3/editor/styles', () => ({}));

beforeEach(() => {
  // The workspace keeps its view in the address (issue 336): each test starts at the plain one.
  window.history.replaceState(null, '', '/');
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
const rowItem = (title: string) => row(title).closest('li') as HTMLElement;
/** Opens the row, leaving an open one open. */
const expand = (title: string) => {
  if (row(title).getAttribute('aria-expanded') !== 'true') fireEvent.click(row(title));
};
const openEditor = (title: string) => {
  expand(title);
  fireEvent.click(within(rowItem(title)).getByRole('button', { name: 'Edit' }));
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
  expand(title);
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

const titles = () => Array.from(flow().querySelectorAll(':scope > li .v3-act-title')).map((el) => el.textContent);
const layoutButton = (name: 'Timeline' | 'Bulk edit') => within(screen.getByRole('group', { name: 'Workspace layout' })).getByRole('button', { name });
const toBulk = () => fireEvent.click(layoutButton('Bulk edit'));
const toTimeline = () => fireEvent.click(layoutButton('Timeline'));
const gridBox = (name: string) => within(screen.getByRole('table', { name: 'Bulk edit grid' })).getByRole('textbox', { name });
const setCell = async (name: string, value: string) => {
  act(() => gridBox(name).focus());
  await act(async () => {
    fireEvent.change(gridBox(name), { target: { value } });
  });
  await act(async () => (document.activeElement as HTMLElement).blur());
};
const retype = (name: string, value: string) => {
  act(() => field(name).focus());
  fireEvent.change(field(name), { target: { value } });
};
/** A press of Ctrl+Z (or what `init` says) at `target`. False when the browser's own undo was prevented. */
const key = async (target: Element = document.body, init: KeyboardEventInit = {}) => {
  let left = true;
  await act(async () => {
    left = fireEvent.keyDown(target, { key: 'z', code: 'KeyZ', ctrlKey: true, ...init });
  });
  return left;
};
const spyActions = (plan: ServicePlan = fixturePlan({ canEdit: true })): WorkspaceActions => {
  const base = fixtureActions(plan);
  return {
    addActivity: jest.fn(base.addActivity),
    moveActivity: jest.fn(base.moveActivity),
    duplicateActivity: jest.fn(base.duplicateActivity),
    deleteActivity: jest.fn(base.deleteActivity),
    restoreActivity: jest.fn(base.restoreActivity),
    refresh: jest.fn(),
  };
};
const menu = (title: string, item: string) => {
  expand(title);
  fireEvent.click(screen.getByRole('button', { name: `More actions for ${title}` }));
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
};
const wide = () => {
  const narrow = window.matchMedia;
  window.matchMedia = ((query: string) =>
    query.includes('min-width: 1180px') ? { ...narrow(query), matches: true } : narrow(query)) as typeof window.matchMedia;
};

describe('one history across Timeline and Bulk edit', () => {
  it('walks changes from both views back in the order they were made, from either view', async () => {
    const { sent } = timeline();
    openEditor('Sermon');
    retype('Title', 'Message');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(sent()).toEqual(['Message']));
    toBulk();
    const minutes = (gridBox('Duration, MC1') as HTMLInputElement).value;
    await setCell('Duration, MC1', '9');
    await waitFor(() => expect(sent()).toEqual(['Message', '9']));

    // The Bulk edit change is taken back from the Timeline, though the grid is not on screen.
    toTimeline();
    await press('Undo');
    await waitFor(() => expect(sent()).toEqual(['Message', '9', minutes]));
    // And the Timeline change from Bulk edit.
    toBulk();
    await press('Undo');
    await waitFor(() => expect(sent()).toEqual(['Message', '9', minutes, 'Sermon']));
    toTimeline();
    expect(row('Sermon')).toBeInTheDocument();
    await press('Redo');
    expect(row('Message')).toBeInTheDocument();
  });

  it('keeps the newest 50 steps, counted across both views', async () => {
    const { sent } = timeline();
    openEditor('Sermon');
    for (let i = 0; i <= 50; i += 1) {
      retype('Title', `S${i}`);
      act(() => field('Duration').focus());
    }
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    toBulk();
    await setCell('Duration, MC1', '9');
    toTimeline();
    for (let i = 0; i < 50; i += 1) await press('Undo');
    expect(barButton('Undo')).toBeDisabled();
    // 52 steps were made: the two oldest titles are out of reach.
    expect(row('S1')).toBeInTheDocument();
    await waitFor(() => expect(sent().at(-1)).toBe('S1'));
  }, 30_000);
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
  ])('takes back and puts back %s', async (_name, change) => {
    timeline();
    const before = titles();
    change();
    await waitFor(() => expect(titles()).not.toEqual(before));
    const after = titles();
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
    await press('Redo');
    await waitFor(() => expect(titles()).toEqual(after));
  });

  it('takes back the first activity of an empty runsheet', async () => {
    const plan = { ...fixturePlan({ canEdit: true }), activities: [] };
    timeline({ plan });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    });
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
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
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

/**
 * A running service being read, then edited again, as the workspace's `live` says it. The route's hook no
 * longer locks editing (Rico, 2026-12-20), so the test says it itself.
 */
function Running() {
  const plan = useMemo(() => fixturePlan({ canEdit: true }), []);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const editing = useActivityEditing({ plan, save: ok, debounceMs: 10 });
  const [reading, setReading] = useState(false);
  const live: ServiceWorkspaceProps['live'] = { phase: 'running', schedule: MANILA, clock: DURING, readFirst: reading, editing: !reading, setEditing: () => undefined };
  return (
    <>
      <button type="button" onClick={() => setReading(!reading)}>
        {reading ? 'resume' : 'finish'}
      </button>
      <ServiceWorkspace plan={plan} title="Sunday Service" sub="Sun 13 Dec" offline={false} actions={actions} {...editing} live={live} />
    </>
  );
}

describe('the keys in the Timeline', () => {
  const retitled = async () => {
    const harness = timeline();
    openEditor('Sermon');
    retype('Title', 'Message');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(harness.sent()).toEqual(['Message']));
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
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expand('MC1');
    fireEvent.click(screen.getByRole('button', { name: 'More actions for MC1' }));
    expect(await key(screen.getByRole('menu'))).toBe(true);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(await key(screen.getByRole('dialog'))).toBe(true);
    expect(row('Message')).toBeInTheDocument();
  });

  it('work beside the editor from 1180, outside its text fields', async () => {
    wide();
    await retitled();
    openEditor('MC1');
    expect(await key(field('Title'))).toBe(true);
    expect(row('Message')).toBeInTheDocument();
    expect(await key(within(editor()).getByRole('heading', { name: 'Edit activity' }))).toBe(false);
    expect(row('Sermon')).toBeInTheDocument();
  });

  it('take one step per press while Bulk edit is open', async () => {
    const { sent } = await retitled();
    toBulk();
    await setCell('Duration, MC1', '9');
    await waitFor(() => expect(sent()).toHaveLength(2));
    await key(document.body);
    await act(() => new Promise((resolve) => setTimeout(resolve, 40)));
    expect(sent()).toHaveLength(3);
    expect(sent()).not.toContain('Sermon');
  });

  it('are off, with the buttons gone, while reading; editing again keeps the history', async () => {
    render(<Running />);
    await screen.findByRole('list', { name: 'Service flow' });
    openEditor('Sermon');
    retype('Title', 'Message');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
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

describe('a step that no longer matches', () => {
  const planWith = (title: string, minutes?: number) => {
    const plan = fixturePlan({ canEdit: true });
    return {
      ...plan,
      activities: plan.activities.map((a) =>
        a.id === ACT.sermon ? { ...a, title, titleText: title } : a.id === ACT.mc1 && minutes !== undefined ? { ...a, durationMinutes: minutes } : a,
      ),
    };
  };

  it('is skipped, never forced, and named; the older step behind it is applied', async () => {
    const save = jest.fn(ok);
    const view = render(<Harness initial={{ layout: 'timeline' }} save={save} plan={planWith('Sermon')} />);
    openEditor('MC1');
    retype('Duration', '9');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    openEditor('Sermon');
    retype('Title', 'Mine');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    // Another editor's title arrives with a reload, which also holds the duration saved here.
    view.rerender(<Harness initial={{ layout: 'timeline' }} save={save} plan={planWith('Theirs', 9)} />);
    await waitFor(() => expect(row('Theirs')).toBeInTheDocument());

    await press('Undo');
    expect(await screen.findByText('Skipped "Theirs" (Title): it was changed since.')).toBeInTheDocument();
    expect(row('Theirs')).toBeInTheDocument();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(3));
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ itemId: ACT.mc1, field: expect.stringMatching(/DURATION/i) }));
  });

  it('waits, and says so, while a write is in flight', async () => {
    const actions = spyActions();
    timeline({ actions });
    menu('Sermon', 'Duplicate');
    await screen.findByText('"Sermon" duplicated.');
    (actions.moveActivity as jest.Mock).mockReturnValueOnce(new Promise(() => undefined));
    menu('MC1', 'Move up');
    await press('Undo');
    expect(await screen.findByText('Waiting for the last change to finish. Try again.')).toBeInTheDocument();
    expect(barButton('Undo')).toBeEnabled();
    expect(actions.deleteActivity).not.toHaveBeenCalled();
  });
});

describe('after Undo or Redo', () => {
  const announced = () => Array.from(document.querySelectorAll('[role="status"].v3-vh')).map((el) => el.textContent?.trim());

  it('says what happened in both views and brings a row outside the visible area under the header', async () => {
    timeline();
    openEditor('Sermon');
    retype('Title', 'Message');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    const rect = jest
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockReturnValue({ top: -300, bottom: -250, left: 0, right: 0, width: 0, height: 50, x: 0, y: -300, toJSON: () => ({}) });
    jest.mocked(window.scrollTo).mockClear();
    await press('Undo');
    expect(announced()).toContain('Undone: Sermon');
    expect(window.scrollTo).toHaveBeenCalled();
    rect.mockRestore();
    toBulk();
    await press('Redo');
    expect(announced()).toContain('Redone: Message');
  });
});

const reorderBar = () => document.querySelector('.v3-wsbar[data-state="reorder"]') as HTMLElement;
const reorderPress = async (name: 'Move up' | 'Move down' | 'Done') => {
  await act(async () => {
    fireEvent.click(within(reorderBar()).getByRole('button', { name }));
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
};
const place = (title: string) => titles().indexOf(title);

describe('the reordering state', () => {
  it('takes back the last move on the keys, then records the moves still standing, one step each', async () => {
    const actions = spyActions();
    timeline({ actions });
    const before = titles();
    menu('MC2', 'Reorder activities');
    await reorderPress('Move up');
    await reorderPress('Move up');
    await reorderPress('Move up');
    const three = place('MC2');
    expect(await key()).toBe(false);
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
    expect(place('MC2')).toBe(three + 1);
    await reorderPress('Done');
    await press('Undo');
    await waitFor(() => expect(place('MC2')).toBe(three + 2));
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
    expect(barButton('Undo')).toBeDisabled();
  });

  it('does not record a move whose save failed', async () => {
    const actions = spyActions();
    (actions.moveActivity as jest.Mock).mockResolvedValueOnce({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    timeline({ actions });
    menu('MC2', 'Reorder activities');
    await reorderPress('Move up');
    await reorderPress('Done');
    expect(barButton('Undo')).toBeDisabled();
  });

  it('records the moves when editing is turned off', async () => {
    render(<Running />);
    await screen.findByRole('list', { name: 'Service flow' });
    const before = titles();
    menu('MC2', 'Reorder activities');
    await reorderPress('Move up');
    const moved = titles();
    fireEvent.click(screen.getByRole('button', { name: 'finish' }));
    fireEvent.click(screen.getByRole('button', { name: 'resume' }));
    expect(titles()).toEqual(moved);
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
  });
});

describe('one history per service', () => {
  it('starts another service empty and never writes a step to it, one in flight included', async () => {
    const plan = fixturePlan({ canEdit: true });
    const actions = spyActions(plan);
    const view = render(<Harness initial={{ layout: 'timeline' }} plan={plan} actions={actions} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    await waitFor(() => expect(barButton('Undo')).toBeEnabled());
    let answer!: (value: unknown) => void;
    (actions.deleteActivity as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await press('Undo');
    expect(actions.deleteActivity).toHaveBeenCalledTimes(1);

    view.rerender(<Harness initial={{ layout: 'timeline' }} plan={{ ...plan, channelId: plan.channelId + 1, activities: [...plan.activities] }} actions={actions} />);
    const other = titles();
    expect(barButton('Undo')).toBeDisabled();
    await act(async () => answer({ status: 'saved', itemId: 1000, restore: { afterItemId: null, position: 0 }, history: { recorded: false, reason: 'unconfigured' } }));
    expect(titles()).toEqual(other);
    expect(barButton('Undo')).toBeDisabled();
    expect(barButton('Redo')).toBeDisabled();
    await key();
    await key(document.body, { shiftKey: true });
    expect(actions.deleteActivity).toHaveBeenCalledTimes(1);
    expect(actions.addActivity).toHaveBeenCalledTimes(1);
  });
});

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

  it('keeps the step when Rock refuses to bring the activity back, and says why', async () => {
    const actions = spyActions();
    (actions.restoreActivity as jest.Mock).mockResolvedValueOnce({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    timeline({ actions });
    const before = titles();
    menuDelete('MC2');
    await screen.findByText('"MC2" deleted.');
    await press('Undo');
    expect(await screen.findByText('Could not bring back "MC2". Failed to save changes to Rock.')).toBeInTheDocument();
    expect(barButton('Undo')).toBeEnabled();
    expect(barButton('Redo')).toBeDisabled();
    await press('Undo');
    await waitFor(() => expect(titles()).toEqual(before));
  });
});
