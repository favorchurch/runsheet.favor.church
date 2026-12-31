import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useMemo, useState } from 'react';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { COLUMN_MIN_WIDTH } from '@/v3/editor/morph';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { ServiceWorkspace, type ServiceWorkspaceProps } from '@/v3/workspace/ServiceWorkspace';
import type { WorkspaceActions } from '@/v3/workspace/types';
import type { Editor } from '@tiptap/react';
import { clearMedia, draftSend, DURING, Harness, MANILA, mockMedia, ok, type HarnessProps } from '@/v3/bulk/__fixtures__/harness';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import type { WorkspaceSong } from '@/v3/workspace/types';

/* Issue 307: what the tests of the shared undo history use to drive the rendered workspace. */

/** A test of the shared history can run past Jest's 30 s default on a loaded host. */
const HISTORY_TEST_TIMEOUT_MS = 120_000;

/** The browser stand-ins every test of the shared history needs. */
export function setupHistoryTests() {
  // A loaded runner can take past the 1 s default for debounced saves to settle.
  configure({ asyncUtilTimeout: 4000 });
  jest.setTimeout(HISTORY_TEST_TIMEOUT_MS);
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
}

export const flow = () => screen.getByRole('list', { name: 'Service flow' });

export const row = (title: string) => within(flow()).getByRole('button', { name: new RegExp(`^\\d{1,2}:\\d{2} [AP]M (?:\\d+ min|\\d+:\\d{2}) ${title}`) });

/** A new activity's editor is headed "New activity" until it is saved. */
const EDITOR = { name: /^(Edit|New) activity$/ };
export const editor = () => screen.getByRole('region', EDITOR);

export const field = (name: string) => within(editor()).getByRole('textbox', { name });

export const rowItem = (title: string) => row(title).closest('li') as HTMLElement;

/** Opens the row, leaving an open one open. */
export const expand = (title: string) => {
  if (row(title).getAttribute('aria-expanded') !== 'true') fireEvent.click(row(title));
};

export const openEditor = (title: string) => {
  expand(title);
  fireEvent.click(within(rowItem(title)).getByRole('button', { name: 'Edit' }));
};

export const barButton = (name: 'Undo' | 'Redo') => within(document.querySelector('.v3-wsbar') as HTMLElement).getByRole('button', { name });

export const press = async (name: 'Undo' | 'Redo') => {
  await act(async () => {
    fireEvent.click(barButton(name));
  });
};

export const rich = (name: string) => (field(name) as unknown as { editor: Editor }).editor;

/**
 * The Timeline with the real editing engine: `send` is the draft's Save, `save` the field save a step of Undo writes
 * through, and `sent` lists what reached that, newest last.
 */
export function timeline(props: Partial<HarnessProps> = {}) {
  const save = jest.fn(ok);
  const send = draftSend();
  render(<Harness initial={{ layout: 'timeline' }} save={save} send={send} {...props} />);
  const sent = () => save.mock.calls.map(([request]: [FieldSaveRequest]) => request.value);
  return { save, send, sent };
}

const reorderBarNow = () => document.querySelector<HTMLElement>('.v3-wsbar[data-state="reorder"]');

/** The reorder bar's Save: the moves are stored, and the state ends. */
export const saveMoves = async () => {
  await act(async () => {
    fireEvent.click(within(reorderBarNow()!).getByRole('button', { name: 'Save' }));
  });
  await waitFor(() => expect(reorderBarNow()).toBeNull());
};

/** Saves whatever draft a change opened: the editor's, or the moves'. A change stored at once has neither. */
export const commit = async () => {
  if (screen.queryByRole('region', EDITOR)) await saveEditor();
  if (reorderBarNow()) await saveMoves();
};

/** The editor's Save: stored, and the editor closes. An editor can come on screen a moment after the press that opens it. */
export const saveEditor = async () => {
  await screen.findByRole('region', EDITOR);
  await act(async () => {
    fireEvent.click(within(editor()).getByRole('button', { name: 'Save' }));
  });
  await waitFor(() => expect(screen.queryByRole('region', EDITOR)).toBeNull());
};

export const OCEANS = { id: 77, title: 'Oceans' } as unknown as WorkspaceSong;

export const menuDelete = (title: string) => {
  expand(title);
  fireEvent.click(screen.getByRole('button', { name: `More actions for ${title}` }));
  fireEvent.click(within(screen.getByRole('menu', { name: `More actions for ${title}` })).getByRole('menuitem', { name: 'Delete' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete activity' }));
};

/** The delete toast's own Undo, not the bar's. */
export const toastUndo = async (title: string) => {
  const toast = (await screen.findByText(`"${title}" deleted.`)).closest('.v3-toast') as HTMLElement;
  await act(async () => {
    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
  });
};

export const titles = () => Array.from(flow().querySelectorAll(':scope > li .v3-act-title')).map((el) => el.textContent);

export const layoutButton = (name: 'Cards' | 'Table') => within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name });

export const toBulk = () => fireEvent.click(layoutButton('Table'));

/** Where the activity stands in the Timeline; -1 when it is not there. */
export const place = (title: string) => titles().indexOf(title);

export const toTimeline = () => fireEvent.click(layoutButton('Cards'));

export const gridBox = (name: string) => within(screen.getByRole('table', { name: 'Table grid' })).getByRole('textbox', { name });

export const setCell = async (name: string, value: string) => {
  act(() => gridBox(name).focus());
  await act(async () => {
    fireEvent.change(gridBox(name), { target: { value } });
  });
  await act(async () => (document.activeElement as HTMLElement).blur());
};

export const retype = (name: string, value: string) => {
  act(() => field(name).focus());
  fireEvent.change(field(name), { target: { value } });
};

/** A press of Ctrl+Z (or what `init` says) at `target`. False when the browser's own undo was prevented. */
export const key = async (target: Element = document.body, init: KeyboardEventInit = {}) => {
  let left = true;
  await act(async () => {
    left = fireEvent.keyDown(target, { key: 'z', code: 'KeyZ', ctrlKey: true, ...init });
  });
  return left;
};

export const spyActions = (plan: ServicePlan = fixturePlan({ canEdit: true })): WorkspaceActions => {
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

export const menu = (title: string, item: string) => {
  expand(title);
  fireEvent.click(screen.getByRole('button', { name: `More actions for ${title}` }));
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
};

export const wide = () => {
  const narrow = window.matchMedia;
  window.matchMedia = ((query: string) =>
    query.includes(`min-width: ${COLUMN_MIN_WIDTH}px`) ? { ...narrow(query), matches: true } : narrow(query)) as typeof window.matchMedia;
};

/**
 * A running service being read, then edited again, as the workspace's `live` says it. The route's hook no
 * longer locks editing (Rico, 2026-12-20), so the test says it itself.
 */
export function Running() {
  const plan = useMemo(() => fixturePlan({ canEdit: true }), []);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const editing = useActivityEditing({ plan, save: ok, debounceMs: 10 });
  const [reading, setReading] = useState(false);
  const draft = useMemo(() => ({ identity: null, tabs: null, send: draftSend() }), []);
  const live: ServiceWorkspaceProps['live'] = { phase: 'running', schedule: MANILA, clock: DURING, readFirst: reading, editing: !reading, setEditing: () => undefined };
  return (
    <>
      <button type="button" onClick={() => setReading(!reading)}>
        {reading ? 'resume' : 'finish'}
      </button>
      <ServiceWorkspace plan={plan} title="Sunday Service" sub="Sun 13 Dec" offline={false} actions={actions} {...editing} live={live} draft={draft} />
    </>
  );
}
