/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SONG_FIELD_KEY } from '@/lib/v3/plan/types';
import { OfflineWorkspace, type OfflineServer } from '@/v3/offline/OfflineWorkspace';
import { OfflineStore, createMemoryArea } from '@/v3/offline/store';
import { fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { Harness, barText, clearMedia, draftSend, pressSave, sentCells } from '../__fixtures__/harness';

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/offline/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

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
  it('omits the library key from a dash-key song line and its accessible name', () => {
    const target = PLAN.activities[5];
    const title = 'Made Up Song - Key C#';
    const plan = { ...PLAN, activities: PLAN.activities.map((a) => a.id === target.id ? { ...a, titleText: title, title } : a) };
    render(<Harness plan={plan} songs={{ [target.id]: [LIBRARY[0]] }} services={{ searchSongs }} />);
    const song = within(activityCell(6)).getByRole('button', { name: 'Change or remove song Morning Mercies' });
    expect(song.textContent).toBe('Morning Mercies');
    expect(song).toHaveAccessibleName('Change or remove song Morning Mercies');
  });
  it('omits the library key from a keyed activity song and its accessible name', () => {
    const target = PLAN.activities[5];
    const plan = { ...PLAN, activities: PLAN.activities.map((a) => a.id === target.id ? { ...a, titleText: 'Joy (Bb-B)', title: 'Joy (Bb-B)' } : a) };
    render(<Harness plan={plan} songs={{ [target.id]: [LIBRARY[0]] }} services={{ searchSongs }} />);
    const cell = activityCell(6);
    const song = within(cell).getByRole('button', { name: 'Change or remove song Morning Mercies' });
    expect(song).toHaveTextContent('Morning Mercies');
    expect(song).not.toHaveTextContent('Original key');
  });
  it('shows a song under the activity name with its key, and tapping it opens the song picker without editing the title', async () => {
    const fastSongs = PLAN.activities[5];
    render(
      <Harness
        songs={{ [fastSongs.id]: [LIBRARY[0]] }}
        services={{ searchSongs }}
      />,
    );

    const cell = activityCell(6);
    const songBtn = within(cell).getByRole('button', { name: /Morning Mercies, Original key G/ });
    expect(songBtn.textContent).toBe('Morning Mercies Original key G');

    fireEvent.click(songBtn);
    const dialog = await screen.findByRole('dialog', { name: 'Song, Fast Songs' });
    expect(cell).not.toHaveAttribute('data-editing');
    expect(within(dialog).getByRole('button', { name: 'Remove Morning Mercies' })).toBeInTheDocument();
    expect(within(dialog).getByPlaceholderText('Search by title')).toBeInTheDocument();
  });

  it('wires the cell menu Add song item for editors, opens the song flow, picks a song, and supports undo', async () => {
    const send = draftSend();
    render(<Harness send={send} services={{ searchSongs }} />);

    const cell = activityCell(3); // All Teams Prep, Doors Open
    const pick = async () => {
      fireEvent.contextMenu(cell);
      const menu = await screen.findByRole('group', { name: /All Teams Prep, Doors Open/ });
      const addSong = within(menu).getByRole('button', { name: 'Add song' });
      expect(addSong).toBeEnabled();
      fireEvent.click(addSong);
      const dialog = await screen.findByRole('dialog', { name: 'Song, All Teams Prep, Doors Open' });
      fireEvent.change(within(dialog).getByPlaceholderText('Search by title'), { target: { value: 'Even' } });
      const found = await within(dialog).findByRole('button', { name: /Even Here/ });
      expect(within(found).getByText('Original key C')).toBeInTheDocument();
      fireEvent.click(found);
      await waitFor(() => expect(screen.queryByRole('dialog', { name: /Song,/ })).not.toBeInTheDocument());
    };

    await pick();
    expect(within(cell).getByText('Even Here')).toBeInTheDocument();
    expect(within(cell).getByText('Original key C')).toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();

    // Undo removes the picked song from the draft.
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(within(cell).queryByText('Even Here')).not.toBeInTheDocument());
    expect(barText()).toBe('');

    await pick();
    await pressSave();
    expect(sentCells(send)).toEqual([expect.objectContaining({ itemId: PLAN.activities[2].id, field: SONG_FIELD_KEY, value: '3' })]);
  });

  it('removes an attached song on a real mousedown+click from the picker and restores it on undo', async () => {
    const fastSongs = PLAN.activities[5];
    const send = draftSend();
    const plan = { ...PLAN, activities: PLAN.activities.map((a) => (a.id === fastSongs.id ? { ...a, songItemId: 1, fields: { ...a.fields, [SONG_FIELD_KEY]: '1' } } : a)) };
    render(<Harness plan={plan} send={send} songs={{ [fastSongs.id]: [LIBRARY[0]] }} services={{ searchSongs }} />);

    const cell = activityCell(6);
    fireEvent.click(within(cell).getByRole('button', { name: /Morning Mercies/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Song, Fast Songs' });
    const removeBtn = within(dialog).getByRole('button', { name: 'Remove Morning Mercies' });
    // Real mouse sequence: mousedown fires SearchPopover's document listener before click.
    fireEvent.mouseDown(removeBtn);
    fireEvent.click(removeBtn);

    await waitFor(() => expect(within(cell).queryByText('Morning Mercies')).not.toBeInTheDocument());
    expect(barText()).toBe('1 change not saved');

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(within(cell).getByText('Morning Mercies')).toBeInTheDocument());
    expect(barText()).toBe('');
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps the second song after picking one song, saving it, and changing to another', async () => {
    const send = draftSend();
    render(<Harness send={send} services={{ searchSongs }} />);

    const cell = activityCell(3);
    fireEvent.contextMenu(cell);
    fireEvent.click(within(await screen.findByRole('group', { name: /All Teams Prep, Doors Open/ })).getByRole('button', { name: 'Add song' }));
    const firstDialog = await screen.findByRole('dialog', { name: 'Song, All Teams Prep, Doors Open' });
    fireEvent.click(await within(firstDialog).findByRole('button', { name: /Morning Mercies/ }));
    await pressSave();
    expect(sentCells(send).at(-1)).toEqual(expect.objectContaining({ itemId: PLAN.activities[2].id, field: SONG_FIELD_KEY, value: '1' }));
    expect(within(cell).getByText('Morning Mercies')).toBeInTheDocument();

    // Reopen and pick a second song; once saved it must stay visible rather than reverting to empty.
    fireEvent.click(within(cell).getByRole('button', { name: /Morning Mercies/ }));
    const secondDialog = await screen.findByRole('dialog', { name: 'Song, All Teams Prep, Doors Open' });
    fireEvent.click(await within(secondDialog).findByRole('button', { name: /Steadfast/ }));
    await pressSave();
    expect(sentCells(send).at(-1)).toEqual(expect.objectContaining({ itemId: PLAN.activities[2].id, field: SONG_FIELD_KEY, value: '4' }));
    await waitFor(() => expect(within(cell).getByText('Steadfast')).toBeInTheDocument());
    expect(within(cell).getByText('Original key D')).toBeInTheDocument();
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
    const send = draftSend();
    const draft = { identity: null, tabs: null, send };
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
        draft={draft}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    const minutesInput = screen.getByRole('textbox', { name: 'Duration, All Teams Prep, Doors Open' }) as HTMLInputElement;
    fireEvent.change(minutesInput, { target: { value: '12' } });
    await pressSave();
    expect(sentCells(send)).toEqual([expect.objectContaining({ itemId: plan.activities[2].id, value: '12' })]);
    expect(server.saveField).not.toHaveBeenCalled();

    const reloaded = {
      ...plan,
      // A later read says its own time: the same read handed over again changes nothing of what was saved.
      loadedAt: '2026-12-13T03:00:00.000Z',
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
        draft={draft}
      />,
    );
    await waitFor(() => expect((screen.getByRole('textbox', { name: 'Duration, All Teams Prep, Doors Open' }) as HTMLInputElement).value).toBe('25'));
  });

  it('keeps a removed song gone after Save and the reload in OfflineWorkspace', async () => {
    const base = fixturePlan({ canEdit: true });
    const fastSongs = base.activities[5];
    const withSong = (songItemId: number | null) => ({
      ...base,
      activities: base.activities.map((a) => (a.id === fastSongs.id ? { ...a, songItemId, fields: { ...a.fields, [SONG_FIELD_KEY]: songItemId === null ? '' : String(songItemId) } } : a)),
    });
    const plan = withSong(1);
    const server: OfflineServer = {
      saveField: jest.fn(async (r) => ({ status: 'saved' as const, itemId: r.itemId, field: r.field, value: r.value, history: { recorded: false as const, reason: 'unconfigured' as const } })),
      actions: { ...fixtureActions(plan), refresh: jest.fn() },
      applyBatch: jest.fn(async () => ({ success: true, results: [] })),
      loadPlan: jest.fn(async () => plan),
    };
    const send = draftSend();
    const props = {
      title: 'Sunday Service',
      sub: 'Sun 13 Dec · Manila',
      identity: { personId: 4021, campus: 'MNL' },
      server,
      store: new OfflineStore(createMemoryArea()),
      debounceMs: 5,
      offline: false,
      draft: { identity: null, tabs: null, send },
    };
    const view = render(<OfflineWorkspace plan={plan} songs={{ [fastSongs.id]: [LIBRARY[0]] }} {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    const cell = activityCell(6);
    fireEvent.click(within(cell).getByRole('button', { name: /Morning Mercies/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Song, Fast Songs' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove Morning Mercies' }));
    await waitFor(() => expect(within(cell).queryByText('Morning Mercies')).not.toBeInTheDocument());

    await pressSave();
    expect(sentCells(send)).toEqual([expect.objectContaining({ itemId: fastSongs.id, field: SONG_FIELD_KEY, value: '' })]);
    // Before any reload: the list read with the plan still names it.
    expect(within(activityCell(6)).queryByText('Morning Mercies')).not.toBeInTheDocument();
    view.rerender(<OfflineWorkspace plan={withSong(null)} songs={{}} {...props} />);
    await waitFor(() => expect(within(activityCell(6)).queryByText('Morning Mercies')).not.toBeInTheDocument());
    expect(server.saveField).not.toHaveBeenCalled();
  });

  it('marks a song someone else changed too on the Activity cell, and Review settles it', async () => {
    const plan = fixturePlan({ canEdit: true });
    const fastSongs = plan.activities[5];
    const send = draftSend();
    send.mockImplementationOnce(async () => ({
      status: 'review',
      items: [],
      conflicts: [
        {
          target: { kind: 'field', itemId: fastSongs.id, field: SONG_FIELD_KEY },
          itemId: fastSongs.id,
          kind: 'value',
          field: SONG_FIELD_KEY,
          yours: '4',
          theirs: '3',
          by: { personId: 5001, displayName: 'Paolo', changedAt: '2026-12-20T09:00:00Z' },
        },
      ],
      newIds: {},
      changes: [],
      history: { recorded: false, reason: 'unchanged' },
    }));
    render(<Harness plan={plan} songs={{ [fastSongs.id]: [LIBRARY[0]] }} send={send} services={{ searchSongs }} />);

    const cell = activityCell(6);
    fireEvent.click(within(cell).getByRole('button', { name: /Morning Mercies/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Song, Fast Songs' });
    fireEvent.click(await within(dialog).findByRole('button', { name: /Steadfast/ }));
    await pressSave();

    const review = screen.getByRole('dialog', { name: '1 change to review' });
    expect(cell).toHaveClass('v3-dm-review');
    fireEvent.click(within(review).getAllByRole('radio')[0]);
    await act(async () => {
      fireEvent.click(within(review).getByRole('button', { name: 'Save 1 change' }));
    });
    expect(sentCells(send).at(-1)).toEqual(expect.objectContaining({ itemId: fastSongs.id, field: SONG_FIELD_KEY, value: '4' }));
    expect(cell).not.toHaveClass('v3-dm-review');
  });
});
