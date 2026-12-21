/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SONG_FIELD_KEY } from '@/lib/v3/plan/types';
import { OfflineWorkspace, type OfflineServer } from '@/v3/offline/OfflineWorkspace';
import { OfflineStore, createMemoryArea } from '@/v3/offline/store';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { Harness, clearMedia, ok } from '../__fixtures__/harness';

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/offline/styles', () => ({}));

const PLAN = fixturePlan({ canEdit: true });
const LIBRARY: readonly WorkspaceSong[] = [
  { id: 1, title: 'Morning Mercies', key: 'G' },
  { id: 2, title: 'Higher Than the Hills', key: 'A' },
  { id: 3, title: 'Even Here', key: 'C' },
  { id: 4, title: 'Steadfast', key: 'D' },
];

const searchSongs = jest.fn(async (query: string) => {
  const q = query.trim().toLowerCase();
  return q ? LIBRARY.filter((s) => s.title.toLowerCase().includes(q)) : [...LIBRARY];
});

beforeEach(() => {
  searchSongs.mockClear();
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  clearMedia();
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
});

const activityCell = (row: number) => screen.getByRole('table').querySelector<HTMLElement>(`tbody tr:nth-child(${row}) th`)!;

describe('Bulk edit songs (issue 351 R2)', () => {
  it('shows a song under the activity name with its key, and tapping it opens the song picker without editing the title', async () => {
    const fastSongs = PLAN.activities[5];
    render(
      <Harness
        songs={{ [fastSongs.id]: [LIBRARY[0]] }}
        services={{ searchSongs }}
      />,
    );

    const cell = activityCell(6);
    const songBtn = within(cell).getByRole('button', { name: /Morning Mercies, Key G/ });
    expect(songBtn.textContent).toBe('Morning Mercies Key G');

    fireEvent.click(songBtn);
    const dialog = await screen.findByRole('dialog', { name: 'Song, Fast Songs' });
    expect(cell).not.toHaveAttribute('data-editing');
    expect(within(dialog).getByRole('button', { name: 'Remove Morning Mercies' })).toBeInTheDocument();
    expect(within(dialog).getByPlaceholderText('Search by title')).toBeInTheDocument();
  });

  it('wires the cell menu Add song item for editors, opens the song flow, picks a song, and supports undo', async () => {
    const save = jest.fn(ok);
    render(<Harness save={save} services={{ searchSongs }} />);

    const cell = activityCell(3); // All Teams Prep, Doors Open
    fireEvent.contextMenu(cell);
    const menu = await screen.findByRole('group', { name: /All Teams Prep, Doors Open/ });
    const addSong = within(menu).getByRole('button', { name: 'Add song' });
    expect(addSong).toBeEnabled();

    fireEvent.click(addSong);
    const dialog = await screen.findByRole('dialog', { name: 'Song, All Teams Prep, Doors Open' });
    const search = within(dialog).getByPlaceholderText('Search by title');
    fireEvent.change(search, { target: { value: 'Even' } });

    const option = await within(dialog).findByRole('button', { name: /Even Here/ });
    fireEvent.click(option);

    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Song,/ })).not.toBeInTheDocument());
    expect(within(cell).getByText('Even Here')).toBeInTheDocument();
    expect(within(cell).getByText('Key C')).toBeInTheDocument();
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ itemId: PLAN.activities[2].id, field: SONG_FIELD_KEY, value: '3' })));

    // Undo removes the picked song.
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(within(cell).queryByText('Even Here')).not.toBeInTheDocument());
  });

  it('removes an attached song on a real mousedown+click from the picker and restores it on undo', async () => {
    const fastSongs = PLAN.activities[5];
    const save = jest.fn(ok);
    render(<Harness save={save} songs={{ [fastSongs.id]: [LIBRARY[0]] }} services={{ searchSongs }} />);

    const cell = activityCell(6);
    fireEvent.click(within(cell).getByRole('button', { name: /Morning Mercies/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Song, Fast Songs' });
    const removeBtn = within(dialog).getByRole('button', { name: 'Remove Morning Mercies' });
    // Real mouse sequence: mousedown fires SearchPopover's document listener before click.
    fireEvent.mouseDown(removeBtn);
    fireEvent.click(removeBtn);

    await waitFor(() => expect(within(cell).queryByText('Morning Mercies')).not.toBeInTheDocument());
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ itemId: fastSongs.id, field: SONG_FIELD_KEY, value: '' })));

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(within(cell).getByText('Morning Mercies')).toBeInTheDocument());
  });

  it('keeps the second song after picking one song, letting it save, and changing to another', async () => {
    const save = jest.fn(ok);
    render(<Harness save={save} services={{ searchSongs }} />);

    const cell = activityCell(3);
    fireEvent.contextMenu(cell);
    fireEvent.click(within(await screen.findByRole('group', { name: /All Teams Prep, Doors Open/ })).getByRole('button', { name: 'Add song' }));
    const firstDialog = await screen.findByRole('dialog', { name: 'Song, All Teams Prep, Doors Open' });
    fireEvent.click(await within(firstDialog).findByRole('button', { name: /Morning Mercies/ }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ itemId: PLAN.activities[2].id, field: SONG_FIELD_KEY, value: '1' })));
    expect(within(cell).getByText('Morning Mercies')).toBeInTheDocument();

    // Reopen and pick a second song; once confirmed it must stay visible rather than reverting to empty.
    fireEvent.click(within(cell).getByRole('button', { name: /Morning Mercies/ }));
    const secondDialog = await screen.findByRole('dialog', { name: 'Song, All Teams Prep, Doors Open' });
    fireEvent.click(await within(secondDialog).findByRole('button', { name: /Steadfast/ }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ itemId: PLAN.activities[2].id, field: SONG_FIELD_KEY, value: '4' })));
    await waitFor(() => expect(within(cell).getByText('Steadfast')).toBeInTheDocument());
    expect(within(cell).getByText('Key D')).toBeInTheDocument();
  });

  it('shows offline note and disables remove when offline', async () => {
    const fastSongs = PLAN.activities[5];
    render(<Harness offline songs={{ [fastSongs.id]: [LIBRARY[0]] }} services={{ searchSongs }} />);

    fireEvent.click(within(activityCell(6)).getByRole('button', { name: /Morning Mercies/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Song, Fast Songs' });
    expect(within(dialog).getByText('Songs need a connection.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Remove Morning Mercies' })).toBeDisabled();
    expect(within(dialog).queryByPlaceholderText('Search by title')).not.toBeInTheDocument();

    act(() => {
      fireEvent.keyDown(dialog, { key: 'Escape' });
    });
    expect(screen.queryByRole('dialog', { name: /Song,/ })).not.toBeInTheDocument();
  });

  it('omits trailing space when a song has no key', () => {
    const fastSongs = PLAN.activities[5];
    render(
      <Harness
        songs={{ [fastSongs.id]: [{ id: 9, title: 'Instrumental Interlude' }] }}
        services={{ searchSongs }}
      />,
    );

    const songBtn = within(activityCell(6)).getByRole('button', { name: 'Change or remove song Instrumental Interlude' });
    expect(songBtn.textContent).toBe('Instrumental Interlude');
  });

  it('disables Add song in the cell menu when no song service or attached song exists', async () => {
    render(<Harness />);

    const cell = activityCell(3);
    fireEvent.contextMenu(cell);
    const menu = await screen.findByRole('group', { name: /All Teams Prep, Doors Open/ });
    expect(within(menu).getByRole('button', { name: 'Add song' })).toBeDisabled();
  });

  it('shows a reloaded plan value when it supersedes a previously saved cell edit', async () => {
    const plan = fixturePlan({ canEdit: true });
    const server: OfflineServer = {
      saveField: jest.fn(async (r) => ({ status: 'saved' as const, itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false as const, reason: 'unconfigured' as const } })),
      actions: { ...fixtureActions(plan), refresh: jest.fn() },
      applyBatch: jest.fn(async () => ({ success: true, results: [] })),
      loadPlan: jest.fn(async () => plan),
    };
    const store = new OfflineStore(createMemoryArea());
    const { rerender } = render(
      <OfflineWorkspace
        plan={plan}
        title="Sunday Service"
        sub="Sun 13 Dec · Manila"
        identity={{ personId: 4021, campus: 'MNL' }}
        server={server}
        store={store}
        debounceMs={5}
        offline={false}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Bulk edit/ }));
    const minutesInput = screen.getByRole('textbox', { name: 'Duration, All Teams Prep, Doors Open' }) as HTMLInputElement;
    fireEvent.change(minutesInput, { target: { value: '12' } });
    await waitFor(() => expect(server.saveField).toHaveBeenCalledWith(expect.objectContaining({ itemId: plan.activities[2].id, value: '12' })));
    await waitFor(() => expect(screen.getAllByRole('status')[0]).toHaveTextContent(/Saved/));

    const reloaded = {
      ...plan,
      activities: plan.activities.map((a, i) =>
        i === 2 ? { ...a, durationMinutes: 25, fields: { ...a.fields, DURATION: '25' } } : a,
      ),
    };
    rerender(
      <OfflineWorkspace
        plan={reloaded}
        title="Sunday Service"
        sub="Sun 13 Dec · Manila"
        identity={{ personId: 4021, campus: 'MNL' }}
        server={server}
        store={store}
        debounceMs={5}
        offline={false}
      />,
    );
    await waitFor(() => expect((screen.getByRole('textbox', { name: 'Duration, All Teams Prep, Doors Open' }) as HTMLInputElement).value).toBe('25'));
  });

  it('keeps a removed baseSongs-backed song gone after save in OfflineWorkspace', async () => {
    const plan = fixturePlan({ canEdit: true });
    const fastSongs = plan.activities[5];
    const server: OfflineServer = {
      saveField: jest.fn(async (r) => ({ status: 'saved' as const, itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false as const, reason: 'unconfigured' as const } })),
      actions: { ...fixtureActions(plan), refresh: jest.fn() },
      applyBatch: jest.fn(async () => ({ success: true, results: [] })),
      loadPlan: jest.fn(async () => plan),
    };
    render(
      <OfflineWorkspace
        plan={plan}
        songs={{ [fastSongs.id]: [LIBRARY[0]] }}
        title="Sunday Service"
        sub="Sun 13 Dec · Manila"
        identity={{ personId: 4021, campus: 'MNL' }}
        server={server}
        store={new OfflineStore(createMemoryArea())}
        debounceMs={5}
        offline={false}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Bulk edit/ }));
    const cell = activityCell(6);
    fireEvent.click(within(cell).getByRole('button', { name: /Morning Mercies/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Song, Fast Songs' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove Morning Mercies' }));

    await waitFor(() => expect(server.saveField).toHaveBeenCalledWith(expect.objectContaining({ itemId: fastSongs.id, field: SONG_FIELD_KEY, value: '' })));
    await waitFor(() => expect(within(cell).queryByText('Morning Mercies')).not.toBeInTheDocument());
  });

  it('shows song conflict and failed marks on the Activity cell and lets the user resolve a song conflict', async () => {
    const plan = fixturePlan({ canEdit: true });
    const fastSongs = plan.activities[5];
    let firstConflict = true;
    const save = jest.fn(async (req: FieldSaveRequest) => {
      if (req.field === SONG_FIELD_KEY && req.value === '4' && firstConflict) {
        firstConflict = false;
        return {
          status: 'conflict' as const,
          itemId: req.itemId,
          field: req.field,
          theirs: '3',
          by: { personId: 5001, displayName: 'Paolo', changedAt: '2026-12-20T09:00:00Z' },
        };
      }
      return ok(req);
    });
    render(<Harness plan={plan} songs={{ [fastSongs.id]: [LIBRARY[0]] }} save={save} services={{ searchSongs }} />);

    const cell = activityCell(6);
    fireEvent.click(within(cell).getByRole('button', { name: /Morning Mercies/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Song, Fast Songs' });
    fireEvent.click(await within(dialog).findByRole('button', { name: /Steadfast/ }));

    await waitFor(() => expect(cell).toHaveClass('v3-bk-bad'));
    expect(within(cell).getByText('Needs your decision')).toBeInTheDocument();
    const keepMine = within(cell).getByRole('button', { name: /Keep mine/i });
    expect(keepMine).toBeInTheDocument();

    fireEvent.click(keepMine);
    await waitFor(() => expect(cell).not.toHaveClass('v3-bk-bad'));
  });
});
