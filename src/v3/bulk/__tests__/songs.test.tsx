/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SONG_FIELD_KEY } from '@/lib/v3/plan/types';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { Harness, clearMedia, ok } from '../__fixtures__/harness';

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));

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
    expect(songBtn).toHaveTextContent('Morning Mercies');
    expect(songBtn).toHaveTextContent('Key G');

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
});
