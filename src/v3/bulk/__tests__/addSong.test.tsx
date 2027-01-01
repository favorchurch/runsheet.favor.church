/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { SONG_FIELD_KEY, type ServicePlan } from '@/lib/v3/plan/types';
import { SongLine } from '@/v3/bulk/songs/SongLine';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { Harness, barText, clearMedia, draftSend, pressSave, sentCells } from '../__fixtures__/harness';

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/offline/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const PLAN = fixturePlan({ canEdit: true });
const NAME = PLAN.activities[2].titleText; // no song in the fixture
const SONG_ROW = PLAN.activities[5]; // Fast Songs
const LIBRARY: readonly WorkspaceSong[] = [
  { id: 1, title: 'Paper Lantern Road', key: 'G' },
  { id: 2, title: 'Tin Harbour Light', key: 'A' },
  { id: 3, title: 'Cedar Field Morning', key: 'C' },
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
/** The Add song line of an activity: hidden from assistive technology until its title is selected. */
const addLine = (cell: HTMLElement, name: string) => within(cell).getByLabelText('Add song to ' + name);
const addLines = () => document.querySelectorAll<HTMLElement>('.v3-bk-song-add');
const selectCell = (cell: HTMLElement) => act(() => cell.focus());

describe('Bulk edit Add song line (issue 251, add-song)', () => {
  it('gives an activity with no song an Add song line, out of the tab order until its title is selected', () => {
    render(<Harness services={{ searchSongs }} />);
    const cell = activityCell(3);
    const add = addLine(cell, NAME);
    expect(add).toHaveAttribute('aria-hidden', 'true');
    expect(add).toHaveAttribute('tabindex', '-1');

    selectCell(cell);
    expect(cell).toHaveAttribute('data-selected');
    const selected = within(cell).getByRole('button', { name: 'Add song to ' + NAME });
    expect(selected).not.toHaveAttribute('aria-hidden');
    expect(selected).toHaveAttribute('tabindex', '0');
    expect(selected).not.toHaveClass('v3-bk-song');
  });

  it('gives no Add song line to a heading or to a viewer', () => {
    const heading = { ...PLAN, activities: PLAN.activities.map((a) => (a.id === PLAN.activities[2].id ? { ...a, section: {} as NonNullable<(typeof PLAN.activities)[number]['section']> } : a)) };
    const { unmount } = render(<Harness plan={heading} services={{ searchSongs }} />);
    expect(addLines()).toHaveLength(PLAN.activities.length - 1);
    unmount();

    render(<Harness plan={fixturePlan({ canEdit: false })} services={{ searchSongs }} />);
    expect(addLines()).toHaveLength(0);
  });

  it('opens the picker from Add song with the search box focused, and picking fills the song in the same line', async () => {
    render(<Harness services={{ searchSongs }} />);
    const cell = activityCell(3);
    fireEvent.click(addLine(cell, NAME));

    const dialog = await screen.findByRole('dialog', { name: 'Song, ' + NAME });
    const search = within(dialog).getByPlaceholderText('Search by title');
    await waitFor(() => expect(search).toHaveFocus());
    fireEvent.change(search, { target: { value: 'Tin' } });
    fireEvent.click(await within(dialog).findByRole('button', { name: /Tin Harbour Light/ }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Song,/ })).not.toBeInTheDocument());
    expect(within(cell).getByText('Tin Harbour Light')).toBeInTheDocument();
    expect(within(cell).queryByLabelText(/^Add song to/)).not.toBeInTheDocument();
  });

  it('replaces the song from its name in one step, and one Undo brings the old one back', async () => {
    const send = draftSend();
    render(<Harness send={send} songs={{ [SONG_ROW.id]: [LIBRARY[0]] }} services={{ searchSongs }} />);
    const cell = activityCell(6);
    fireEvent.click(within(cell).getByRole('button', { name: 'Change or remove song Paper Lantern Road, Original key G' }));

    const dialog = await screen.findByRole('dialog', { name: 'Song, ' + SONG_ROW.titleText });
    fireEvent.change(within(dialog).getByPlaceholderText('Search by title'), { target: { value: 'Tin' } });
    fireEvent.click(await within(dialog).findByRole('button', { name: /Tin Harbour Light/ }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Song,/ })).not.toBeInTheDocument());
    expect(within(cell).getByText('Tin Harbour Light')).toBeInTheDocument();
    expect(within(cell).queryByText('Paper Lantern Road')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(within(cell).getByText('Paper Lantern Road')).toBeInTheDocument());
    expect(within(cell).queryByText('Tin Harbour Light')).not.toBeInTheDocument();
    expect(barText()).toBe('');
    expect(send).not.toHaveBeenCalled();
  });

  it('is off offline, as the picker is: disabled, with the connection note', () => {
    render(<Harness offline services={{ searchSongs }} />);
    const add = addLine(activityCell(3), NAME);
    expect(add).toBeDisabled();
    expect(add).toHaveAttribute('title', 'Songs need a connection.');
  });

  it('shows no Add song while a Save is in progress', async () => {
    const hang = jest.fn(() => new Promise<SaveDraftResult>(() => undefined));
    render(<Harness send={hang} services={{ searchSongs }} />);
    fireEvent.click(addLine(activityCell(3), NAME));
    const dialog = await screen.findByRole('dialog', { name: 'Song, ' + NAME });
    fireEvent.click(await within(dialog).findByRole('button', { name: /Cedar Field Morning/ }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Song,/ })).not.toBeInTheDocument());
    expect(addLines().length).toBeGreaterThan(0);

    await pressSave();
    await waitFor(() => expect(hang).toHaveBeenCalled());
    await waitFor(() => expect(addLines()).toHaveLength(0));
  });

  it('moves on to the next cell with Tab when Add song is not laid out (a phone or large text)', () => {
    jest.spyOn(Element.prototype, 'getClientRects').mockReturnValue([] as unknown as DOMRectList);
    render(<Harness services={{ searchSongs }} />);
    const cell = activityCell(3);
    selectCell(cell);
    expect(fireEvent.keyDown(cell, { key: 'Tab' })).toBe(false);
    expect(cell.nextElementSibling).toHaveAttribute('data-selected');
  });

  it('moves Tab from the selected title to Add song, and Tab on from it as from the cell, when it is laid out', () => {
    // jsdom has no layout: the button counts as laid out here.
    jest.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
    render(<Harness services={{ searchSongs }} />);
    const cell = activityCell(3);
    selectCell(cell);
    expect(fireEvent.keyDown(cell, { key: 'Tab' })).toBe(false);
    const add = within(cell).getByLabelText('Add song to ' + NAME);
    expect(add).toHaveFocus();
    expect(fireEvent.keyDown(add, { key: 'Tab' })).toBe(false);
    expect(cell.nextElementSibling).toHaveAttribute('data-selected');
  });

  it('returns focus to the title on Shift+Tab, and moves the selection on the arrows from Add song', () => {
    render(<Harness services={{ searchSongs }} />);
    const cell = activityCell(3);
    selectCell(cell);
    const add = within(cell).getByRole('button', { name: 'Add song to ' + NAME });
    expect(fireEvent.keyDown(add, { key: 'Tab', shiftKey: true })).toBe(false);
    expect(cell).toHaveFocus();

    selectCell(cell);
    const again = within(cell).getByRole('button', { name: 'Add song to ' + NAME });
    expect(fireEvent.keyDown(again, { key: 'ArrowDown' })).toBe(false);
    expect(activityCell(4)).toHaveAttribute('data-selected');
  });

  it('starts the title with a typed character from Add song, as it does from the cell', () => {
    render(<Harness services={{ searchSongs }} />);
    const cell = activityCell(3);
    selectCell(cell);
    const add = within(cell).getByRole('button', { name: 'Add song to ' + NAME });
    expect(fireEvent.keyDown(add, { key: 'a' })).toBe(false);
    expect(cell).toHaveAttribute('data-editing');
  });

  it('presses Add song on Space, without starting the title', () => {
    render(<Harness services={{ searchSongs }} />);
    const cell = activityCell(3);
    selectCell(cell);
    const add = within(cell).getByLabelText('Add song to ' + NAME);
    expect(fireEvent.keyDown(add, { key: ' ' })).toBe(true);
    expect(cell).not.toHaveAttribute('data-editing');
  });

  it('leaves Alt and Cmd with an arrow to the browser, with the selection unchanged', () => {
    render(<Harness services={{ searchSongs }} />);
    const cell = activityCell(3);
    selectCell(cell);
    const add = within(cell).getByLabelText('Add song to ' + NAME);
    expect(fireEvent.keyDown(add, { key: 'ArrowLeft', altKey: true })).toBe(true);
    expect(fireEvent.keyDown(add, { key: 'ArrowLeft', metaKey: true })).toBe(true);
    expect(cell).toHaveAttribute('data-selected');
    expect(activityCell(3).nextElementSibling).not.toHaveAttribute('data-selected');
  });

  it('keeps Tab for the grid on a row that already has a song', () => {
    render(<Harness songs={{ [SONG_ROW.id]: [LIBRARY[0]] }} services={{ searchSongs }} />);
    const cell = activityCell(6);
    selectCell(cell);
    expect(within(cell).queryByLabelText(/^Add song to/)).not.toBeInTheDocument();
    expect(fireEvent.keyDown(cell, { key: 'Tab' })).toBe(false);
    expect(cell.nextElementSibling).toHaveAttribute('data-selected');
  });

  it('adds a song from Add song and saves it', async () => {
    const send = draftSend();
    render(<Harness send={send} services={{ searchSongs }} />);
    const cell = activityCell(3);
    fireEvent.click(addLine(cell, NAME));
    const dialog = await screen.findByRole('dialog', { name: 'Song, ' + NAME });
    fireEvent.click(await within(dialog).findByRole('button', { name: /Cedar Field Morning/ }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Song,/ })).not.toBeInTheDocument());
    await pressSave();
    expect(sentCells(send)).toEqual([expect.objectContaining({ itemId: PLAN.activities[2].id, field: SONG_FIELD_KEY, value: '3' })]);
  });
});

describe('SongLine Add song', () => {
  const onAdd = jest.fn();
  const onKey = jest.fn();
  const add = { selected: true, offline: false, onAdd, onKey };
  afterEach(() => {
    onAdd.mockClear();
    onKey.mockClear();
  });

  it('shows nothing for a read-only line or without the add props', () => {
    const { container, rerender } = render(<SongLine activityTitle="Joy" songs={[]} songItemId={null} readOnly add={add} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<SongLine activityTitle="Joy" songs={[]} songItemId={null} readOnly={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('calls its handlers from the button and its keys', () => {
    render(<SongLine activityTitle="Joy" songs={[]} songItemId={null} readOnly={false} add={add} />);
    const button = screen.getByRole('button', { name: 'Add song to Joy' });
    fireEvent.click(button);
    expect(onAdd).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    expect(onKey).toHaveBeenCalledTimes(1);
  });
});

describe('replacing a song whose key is in the title', () => {
  it.each([false, true])('changes song and title in one undo step and redoes both (saved: %s)', async (saveFirst) => {
    const original = { ...SONG_ROW, title: '<p>Fast Songs (Reprise) (Bb-B)</p>', titleText: 'Fast Songs (Reprise) (Bb-B)', songItemId: 1, songKeys: '', fields: { ...SONG_ROW.fields, ACTIVITYTITLE: '<p>Fast Songs (Reprise) (Bb-B)</p>', SONGITEMID: '1', SONGKEYS: '' } };
    const plan: ServicePlan = { ...PLAN, songKeysEnabled: true, activities: PLAN.activities.map((a) => a.id === original.id ? original : a) };
    render(<Harness plan={plan} songs={{ [original.id]: [LIBRARY[0]] }} services={{ searchSongs }} />);
    const cell = activityCell(6);
    fireEvent.click(within(cell).getByRole('button', { name: 'Change or remove song Paper Lantern Road' }));
    const dialog = await screen.findByRole('dialog', { name: 'Song, ' + original.titleText });
    fireEvent.change(within(dialog).getByPlaceholderText('Search by title'), { target: { value: 'Tin' } });
    fireEvent.click(await within(dialog).findByRole('button', { name: /Tin Harbour Light/ }));
    await waitFor(() => expect(within(cell).getByRole('textbox')).toHaveValue('Fast Songs (Reprise)'));
    expect(within(cell).getByRole('textbox')).toHaveValue('Fast Songs (Reprise)');
    expect(cell).toHaveTextContent('Tin Harbour Light');
    if (saveFirst) await pressSave();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(within(cell).getByRole('textbox')).toHaveValue('Fast Songs (Reprise) (Bb-B)'));
    expect(cell).toHaveTextContent('Paper Lantern Road');
    if (saveFirst) expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled();
    const reverse = saveFirst ? 'Undo' : 'Redo';
    await waitFor(() => expect(screen.getByRole('button', { name: reverse })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: reverse }));
    await waitFor(() => expect(cell).toHaveTextContent('Tin Harbour Light'));
    expect(within(cell).getByRole('textbox')).toHaveValue('Fast Songs (Reprise)');
    if (saveFirst) expect(barText()).toBe('');
  });
});

it.each([
  ['new link', null, true, '', 'Tin', 'Song (C)'],
  ['same song', 1, true, '', 'Paper', 'Song (C)'],
  ['feature disabled', 1, false, '', 'Tin', 'Song (C)'],
  ['stored key', 1, true, 'D', 'Tin', 'Song (C)'],
])('Table: %s keeps the title key', async (_label, songId, enabled, key, query, expected) => {
  const original = { ...SONG_ROW, title: '<p>Song (C)</p>', titleText: 'Song (C)', songItemId: songId, songKeys: key, fields: { ...SONG_ROW.fields, ACTIVITYTITLE: '<p>Song (C)</p>', SONGITEMID: songId ? String(songId) : '', SONGKEYS: key } };
  const plan: ServicePlan = { ...PLAN, songKeysEnabled: enabled ? true : undefined, activities: PLAN.activities.map((a) => a.id === original.id ? original : a) };
  render(<Harness plan={plan} songs={songId ? { [original.id]: [LIBRARY[0]] } : {}} services={{ searchSongs }} />);
  const cell = activityCell(6);
  fireEvent.click(songId ? within(cell).getByRole('button', { name: /^Change or remove song Paper Lantern Road/ }) : within(cell).getByLabelText('Add song to Song (C)'));
  const dialog = await screen.findByRole('dialog', { name: 'Song, Song (C)' });
  fireEvent.change(within(dialog).getByPlaceholderText('Search by title'), { target: { value: query } });
  fireEvent.click(await within(within(dialog).getByRole('dialog', { name: 'Search the song library' })).findByRole('button', { name: new RegExp(query === 'Paper' ? 'Paper Lantern Road' : 'Tin Harbour Light') }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Song, Song (C)' })).not.toBeInTheDocument());
  expect(within(cell).getByRole('textbox')).toHaveValue(expected);
});

it('Table: removing a song keeps the title key', async () => {
  const original = { ...SONG_ROW, title: '<p>Song (C)</p>', titleText: 'Song (C)', songItemId: 1, songKeys: '', fields: { ...SONG_ROW.fields, ACTIVITYTITLE: '<p>Song (C)</p>', SONGITEMID: '1', SONGKEYS: '' } };
  const plan: ServicePlan = { ...PLAN, songKeysEnabled: true, activities: PLAN.activities.map((a) => a.id === original.id ? original : a) };
  render(<Harness plan={plan} songs={{ [original.id]: [LIBRARY[0]] }} services={{ searchSongs }} />);
  const cell = activityCell(6);
  fireEvent.click(within(cell).getByRole('button', { name: 'Change or remove song Paper Lantern Road' }));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Song, Song (C)' })).getByRole('button', { name: 'Remove Paper Lantern Road' }));
  expect(within(cell).getByRole('textbox')).toHaveValue('Song (C)');
  expect(cell).not.toHaveTextContent('Paper Lantern Road');
});
