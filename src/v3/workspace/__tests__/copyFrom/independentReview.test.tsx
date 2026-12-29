/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, screen, waitFor } from '@testing-library/react';
import { copyFromServer, type CopyFromServer } from '@/v3/actions/fixtures/copyFromServer';
import { contents, copyIn, renderCopy, settle, toastUndo } from '@/v3/actions/fixtures/copyFromHarness';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { barText, pressSave } from '@/v3/bulk/__fixtures__/harness';
import { createCopyState, redoAtOnce, walkInDraft } from '@/v3/draft/copyUndo';
import { barButton, menuDelete, press, setCell, setupHistoryTests, titles, toBulk, toTimeline } from '@/v3/workspace/__fixtures__/sharedHistory';

/* Issue 543 M8, from the independent review: a Save that stores nothing, and rows that come back under a new id. */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
setupHistoryTests();

const ADDED = ['Baptism Video', 'Prayer for Families'];
const added = () => titles().filter((title) => ADDED.includes(title!));

/** A Save that writes nothing: each deletion is refused. */
const storesNothing = async (input: SaveDraftInput): Promise<SaveDraftResult> => ({
  status: 'partial',
  items: input.deletes.map(({ itemId }) => ({ target: { kind: 'delete' as const, itemId }, state: 'not-stored' as const, error: 'Rock did not answer.' })),
  conflicts: [],
  newIds: {},
  changes: [],
  history: { recorded: false, reason: 'unconfigured' },
});

describe('a Save of the undone copy that stores nothing (A1)', () => {
  async function savedNothing() {
    const { server } = renderCopy({ send: storesNothing });
    await copyIn(ADDED);
    const after = contents(server);
    toBulk();
    await press('Undo');
    await settle();
    await waitFor(() => expect(barText()).toBe('2 changes not saved'));
    await pressSave();
    await settle();
    return { server, after };
  }

  it('leaves the copy to be undone again once the draft is cancelled, and Redo adds nothing twice', async () => {
    const { server, after } = await savedNothing();
    // The draft's own Undo empties it, as Cancel does.
    await press('Undo');
    await settle();
    await waitFor(() => expect(barText()).not.toMatch(/not saved/));
    toTimeline();
    expect(barButton('Redo')).toBeDisabled();
    expect(contents(server)).toEqual(after);
    await press('Undo');
    await settle();
    await waitFor(() => expect(added()).toEqual([]));
    await press('Redo');
    await settle();
    await waitFor(() => expect(contents(server)).toEqual(after));
  });
});

/** Deletes a row in Cards and takes the delete back: Rock gives it a new id. */
async function outAndBack(server: CopyFromServer, title: string) {
  const idOf = () => server.plan().activities.find((row) => row.titleText === title)?.id;
  const was = idOf();
  menuDelete(title);
  await waitFor(() => expect(idOf()).toBeUndefined());
  await press('Undo');
  await waitFor(() => expect(idOf()).toBeDefined());
  await settle();
  expect(idOf()).not.toBe(was);
}

describe('a copied row that was deleted and brought back under a new id (A2)', () => {
  it.each([
    ['in Cards', toTimeline],
    ['in the Table', toBulk],
  ])('is still taken out by Undo of the copy %s', async (where, view) => {
    const { server } = renderCopy();
    const before = contents(server);
    await copyIn(ADDED);
    await outAndBack(server, 'Baptism Video');
    view();
    await press('Undo');
    await settle();
    if (where === 'in the Table') await waitFor(() => expect(barText()).toBe('2 changes not saved'));
    else await waitFor(() => expect(contents(server)).toEqual(before));
    expect(screen.queryByText(/changed since/)).not.toBeInTheDocument();
  });

  it('gives back the value the copy replaced on it, and takes it again on Redo', async () => {
    const { server } = renderCopy();
    const song = () => server.plan().activities.find((row) => row.titleText === 'Fast Songs')!.songItemId;
    const before = song();
    await copyIn(['Fast Songs']);
    expect(song()).toBe(7);
    await outAndBack(server, 'Fast Songs');
    await press('Undo');
    await settle();
    await waitFor(() => expect(song()).toBe(before));
    expect(screen.queryByText(/changed since/)).not.toBeInTheDocument();
    await press('Redo');
    await settle();
    await waitFor(() => expect(song()).toBe(7));
  });
});

describe('Redo in the Table pressed before the reload after an Undo has landed', () => {
  it('waits, asks for the reload again, and then puts the rows back', async () => {
    let held = false;
    const waiting: Array<() => void> = [];
    const reload = (land: () => void) => void (held ? waiting.push(land) : land());
    renderCopy({ reload });
    toBulk();
    await copyIn(ADDED);
    held = true;
    await toastUndo('2 added at the end.');
    await press('Redo');
    await settle();
    expect(screen.getByText('Could not redo the copy. The copied rows are still loading.')).toBeInTheDocument();
    expect(barText()).not.toMatch(/not saved/);
    expect(waiting).toHaveLength(2);
    held = false;
    await act(async () => waiting.forEach((land) => land()));
    await press('Redo');
    await settle();
    await waitFor(() => expect(barText()).toBe('2 changes not saved'));
  });
});

describe('a step in the Table that has to wait (third review)', () => {
  /** A runsheet whose reloads can be held. */
  function holding(over: Partial<Parameters<typeof renderCopy>[0]> = {}) {
    const gate = { held: false, waiting: [] as Array<() => void> };
    const view = renderCopy({ reload: (land) => void (gate.held ? gate.waiting.push(land) : land()), ...over });
    const release = async () => {
      gate.held = false;
      await act(async () => gate.waiting.splice(0).forEach((land) => land()));
    };
    return { ...view, gate, release };
  }

  it('Undo in the Table right after a Redo in Cards is not spent before the reload', async () => {
    const { gate, release } = holding();
    await copyIn(['Fast Songs']);
    await press('Undo');
    await settle();
    gate.held = true;
    await press('Redo');
    await settle();
    toBulk();
    await press('Undo');
    await settle();
    expect(screen.getByText('Could not undo the copy. The copied rows are still loading.')).toBeInTheDocument();
    await release();
    await press('Undo');
    await settle();
    await waitFor(() => expect(barText()).toBe('1 change not saved'));
  });

  it('asks for no reload offline', async () => {
    const { gate, again } = holding();
    toBulk();
    await copyIn(ADDED);
    gate.held = true;
    await toastUndo('2 added at the end.');
    const asked = gate.waiting.length;
    again({ offline: true });
    await press('Redo');
    await settle();
    expect(screen.getByText('Could not redo the copy. The copied rows are still loading.')).toBeInTheDocument();
    expect(gate.waiting).toHaveLength(asked);
  });

  it('changes nothing once the person has gone to Cards, and can be pressed again', async () => {
    const server = copyFromServer();
    const read = server.client.read;
    let answer = () => {};
    let slow = false;
    server.client.read = async () => {
      if (slow) await new Promise<void>((resolve) => (answer = resolve));
      return read();
    };
    renderCopy({ server });
    toBulk();
    await copyIn(ADDED);
    const plain = server.client.read;
    let reads = 0;
    server.client.read = () => {
      reads += 1;
      // One at the start, one between the removals, then the stamp.
      if (reads === 3) slow = true;
      return plain();
    };
    await toastUndo('2 added at the end.');
    await press('Redo');
    toTimeline();
    slow = false;
    await act(async () => answer());
    await settle();
    expect(screen.getByText('Could not redo the copy. The view changed. Try again.')).toBeInTheDocument();
    expect(added()).toEqual([]);
    await press('Redo');
    await settle();
    await waitFor(() => expect(added()).toEqual(ADDED));
  });
});

it('Undo in the Table while a Save of it runs changes nothing and says to try again', async () => {
  const server = copyFromServer();
  const read = server.client.read;
  let slow = true;
  const waiting: Array<() => void> = [];
  server.client.read = async () => {
    if (slow) await new Promise<void>((resolve) => waiting.push(resolve));
    return read();
  };
  const send = jest.fn(() => new Promise<SaveDraftResult>(() => {}));
  renderCopy({ server, send });
  toBulk();
  await copyIn(['Fast Songs']);
  // The step waits for its read; the Save starts meanwhile.
  await press('Undo');
  await setCell('Duration, MC1', '9');
  await pressSave();
  expect(send).toHaveBeenCalledTimes(1);
  slow = false;
  await act(async () => waiting.forEach((go) => go()));
  await settle();
  expect(screen.getByText('Could not undo the copy. The Table cannot take changes right now. Try again.')).toBeInTheDocument();
  expect(screen.queryByText(/changed since/)).not.toBeInTheDocument();
});

describe('Redo when a row the copy added is still there (A1)', () => {
  const redo = async (view: 'cards' | 'table') => {
    const server = copyFromServer();
    const plan = server.plan();
    const row = plan.activities[0];
    const state = createCopyState({ addedItemIds: [], updatedRows: [], planned: [] }, server.client);
    const snapshot = { title: row.titleText, durationMinutes: 1, songItemId: null, attributeValues: {}, afterItemId: null, position: 0 };
    state.removed = [{ id: row.id, snapshot, values: {}, requestKey: 'k' }];
    const apply = jest.fn(() => 1);
    const table = { open: () => true, rows: () => plan.activities, deleted: () => false, resolve: (id: number) => id, busy: () => false, apply };
    const walk = view === 'cards' ? await redoAtOnce(state, server.client, jest.fn(), (id) => id) : await walkInDraft(state, 'redo', table, plan, server.client, jest.fn());
    return { walk, state, row, server, apply };
  };

  it.each(['cards', 'table'] as const)('adds no second one: %s', async (view) => {
    const { walk, state, row, server, apply } = await redo(view);
    expect(walk).toMatchObject({ result: true, left: [] });
    expect(server.writes).toEqual([]);
    expect(apply).not.toHaveBeenCalled();
    expect([state.added, state.removed]).toEqual([[row.id], []]);
  });
});
