/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { useMemo } from 'react';
import { DURATION_FIELD_KEY, type SaveFieldResult, type ServicePlan } from '@/lib/v3/plan/types';
import { fixtureServiceApi, FIXTURE_NOW, STEADFAST } from '@/v3/actions/fixtures/data';
import { ServiceActionsHost } from '@/v3/actions/ServiceActions';
import type { ServiceActionsApi } from '@/v3/actions/types';
import { LONG_PRESS_MS } from '@/v3/bulk/menu/useLongPress';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { isAppOutdated, resetAppUpdateForTests } from '@/v3/recovery/appUpdate';
import type { FieldSaveRequest } from '@/v3/sync/fieldSync';
import { editor, expand, openEditorOn } from '../__fixtures__/cardsDraft';
import type { DraftHost } from '../cardsDraft/useCardsDraft';
import { ACT, fixtureActions, fixturePlan } from '../fixtures/data';
import { ServiceWorkspace } from '../ServiceWorkspace';
import type { WorkspaceSong } from '../types';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const LANTERN: WorkspaceSong = { id: 555, title: 'Paper Lantern Road', key: 'Ab', bpm: 120 };
const HARBOUR: WorkspaceSong = { id: 556, title: 'Tin Harbour Light', key: 'D' };
const SONGS = { [ACT.fastSongs]: [LANTERN, HARBOUR] };

function songPlan(canEdit: boolean): ServicePlan {
  const base = fixturePlan({ canEdit });
  return {
    ...base,
    songKeysEnabled: true,
    activities: base.activities.map((a) =>
      a.id === ACT.fastSongs
        ? { ...a, title: 'Opening', titleText: 'Opening', songItemId: 555, songKeys: 'Bb-B', fields: { ...a.fields, ACTIVITYTITLE: 'Opening', SONGITEMID: '555', SONGKEYS: 'Bb-B' } }
        : a,
    ),
  };
}

const send = jest.fn();
const fieldSave = jest.fn();
const loadSong = jest.fn<ReturnType<ServiceActionsApi['loadSong']>, Parameters<ServiceActionsApi['loadSong']>>();

function Runsheet({ canEdit }: { canEdit: boolean }) {
  const plan = useMemo(() => songPlan(canEdit), [canEdit]);
  const api = useMemo(() => ({ ...fixtureServiceApi(), loadSong }), []);
  const actions = useMemo(() => (canEdit ? fixtureActions(plan) : undefined), [canEdit, plan]);
  const editing = useActivityEditing({ plan, save: fieldSave as (r: FieldSaveRequest) => Promise<SaveFieldResult>, songs: SONGS, services: { searchPeople: async () => [], searchSongs: async () => [] }, debounceMs: 1 });
  const draft = useMemo<DraftHost>(() => ({ identity: null, tabs: null, send }), []);
  return (
    <ServiceActionsHost plan={plan} api={api} now={FIXTURE_NOW} offline={false} navigate={() => undefined}>
      {() => <ServiceWorkspace plan={plan} title="Sunday Service" sub="Sun 13 Dec" songs={SONGS} actions={actions} offline={false} {...editing} draft={draft} />}
    </ServiceActionsHost>
  );
}

const nameOf = (song: WorkspaceSong, where: HTMLElement = document.body) => within(where).getByRole('button', { name: `Song details ${song.title}` });
const sheet = (song: WorkspaceSong) => screen.queryByRole('dialog', { name: song.title });
const back = () => act(async () => window.history.back());

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
  send.mockReset();
  fieldSave.mockReset();
  loadSong.mockReset();
  loadSong.mockImplementation(async ({ title }) => ({ success: true, song: { ...STEADFAST, title, versionNote: '(based on the recording by Harbor Street)' } }));
});
afterEach(() => {
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
});

describe.each([
  ['a volunteer who may only view', false],
  ['an editor', true],
])('Cards, reading, for %s', (_who, canEdit) => {
  it('opens each song of an opened activity from its name, with everything the sheet holds', async () => {
    render(<Runsheet canEdit={canEdit} />);
    expand('Opening');
    for (const song of [LANTERN, HARBOUR]) {
      fireEvent.click(nameOf(song));
      const dialog = (await screen.findByRole('dialog', { name: song.title }))!;
      expect(await within(dialog).findByText('Favor Worship')).toBeInTheDocument();
      expect(within(dialog).getByText('(based on the recording by Harbor Street)')).toBeInTheDocument();
      expect(within(dialog).getByText('Key for this service').parentElement).toHaveTextContent('Bb-B');
      expect(within(dialog).getByRole('link', { name: 'Chord chart (D)' })).toBeInTheDocument();
      expect(within(dialog).getByRole('link', { name: 'Watch on YouTube' })).toBeInTheDocument();
      expect(await within(dialog).findByTitle(`${song.title} on YouTube`)).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/Ij-OyBWfwpQ');
      expect(within(dialog).getByText('You are steadfast, You remain')).toBeInTheDocument();
      expect(loadSong).toHaveBeenLastCalledWith({ songId: song.id, title: song.title });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
      expect(sheet(song)).not.toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: /Opening/, expanded: true })).toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
    expect(fieldSave).not.toHaveBeenCalled();
  });
});

it('Table, reading: a volunteer opens the details from the song under the title', async () => {
  render(<Runsheet canEdit={false} />);
  fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: /Table/ }));
  const button = nameOf(LANTERN, screen.getByRole('table', { name: 'Runsheet table' }));
  expect(button).toHaveAccessibleDescription('Key Bb-B');
  fireEvent.click(button);
  const dialog = await screen.findByRole('dialog', { name: LANTERN.title });
  expect(await within(dialog).findByTitle(`${LANTERN.title} on YouTube`)).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/Ij-OyBWfwpQ');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
  expect(sheet(LANTERN)).not.toBeInTheDocument();
});

it('Table, editing: the small button opens the details over the draft and saves nothing', async () => {
  render(<Runsheet canEdit />);
  fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: /Table/ }));
  const grid = screen.getByRole('table', { name: 'Table grid' });
  const small = within(grid).getByRole('button', { name: /^Song details/ });
  fireEvent.click(small);
  const dialog = await screen.findByRole('dialog', { name: LANTERN.title });
  expect(await within(dialog).findByText('You are steadfast, You remain')).toBeInTheDocument();
  expect(within(dialog).getByText('Key for this service').parentElement).toHaveTextContent('Bb-B');
  expect(document.querySelector('.v3-bk-song-pop')).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
  expect(sheet(LANTERN)).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Unsaved changes' })).not.toBeInTheDocument();
  expect(send).not.toHaveBeenCalled();
  expect(fieldSave).not.toHaveBeenCalled();
});

it('Table, editing: with a cell open for typing the details open and stay, the text is kept, and Back closes only them', async () => {
  render(<Runsheet canEdit />);
  fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: /Table/ }));
  const grid = screen.getByRole('table', { name: 'Table grid' });
  const title = within(grid).getByDisplayValue('Opening');
  fireEvent.doubleClick(title);
  await waitFor(() => expect(title).not.toHaveAttribute('readonly'));
  fireEvent.change(title, { target: { value: 'Opening set' } });
  const small = nameOf(LANTERN, grid);
  fireEvent.click(small);
  expect(await screen.findByRole('dialog', { name: LANTERN.title })).toBeInTheDocument();
  // Past every history step: the closed cell's must not take the details' with it.
  await act(async () => new Promise((done) => setTimeout(done, 300)));
  expect(sheet(LANTERN)).toBeInTheDocument();
  expect(title).toHaveAttribute('readonly');
  expect(title).toHaveValue('Opening set');

  await back();
  await waitFor(() => expect(sheet(LANTERN)).not.toBeInTheDocument());
  expect(small).toHaveFocus();
  expect(title).toHaveValue('Opening set');
  expect(send).not.toHaveBeenCalled();
});

it('Table, editing: the details of a song need no browser step to open from an open cell', async () => {
  render(<Runsheet canEdit />);
  fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: /Table/ }));
  const grid = screen.getByRole('table', { name: 'Table grid' });
  const title = within(grid).getByDisplayValue('Opening');
  const before = window.history.length;
  fireEvent.doubleClick(title);
  await waitFor(() => expect(title).not.toHaveAttribute('readonly'));
  const stepBack = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
  fireEvent.click(nameOf(LANTERN, grid));
  expect(sheet(LANTERN)).toBeInTheDocument();
  expect(stepBack).not.toHaveBeenCalled();
  // The details stand on the cell's step: one Back closes them and no dead step is left.
  expect(window.history.length).toBe(before + 1);
  stepBack.mockRestore();
  await back();
  await waitFor(() => expect(sheet(LANTERN)).not.toBeInTheDocument());
  expect(title).toHaveAttribute('readonly');
});

it.each(['cell', 'sheet'])('Table, editing: details pressed while the step of a closed %s is still on its way back open and stay, and Back closes them', async (closed) => {
  render(<Runsheet canEdit />);
  fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: /Table/ }));
  const grid = screen.getByRole('table', { name: 'Table grid' });
  const title = within(grid).getByDisplayValue('Opening');
  const small = nameOf(LANTERN, grid);
  const settle = (ms = 50) => act(async () => new Promise((done) => setTimeout(done, ms)));
  const realBack = window.history.back.bind(window.history);
  const before = window.history.state;
  if (closed === 'cell') {
    fireEvent.doubleClick(title);
    await waitFor(() => expect(title).not.toHaveAttribute('readonly'));
  } else {
    fireEvent.click(small);
    expect(sheet(LANTERN)).toBeInTheDocument();
  }
  // A slow browser: the step is asked for and lands later.
  const held = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
  if (closed === 'cell') fireEvent.keyDown(title, { key: 'Escape' });
  else fireEvent.click(within(sheet(LANTERN)!).getByRole('button', { name: 'Close' }));
  await settle();
  expect(held).toHaveBeenCalledTimes(1);
  fireEvent.click(small);
  expect(sheet(LANTERN)).toBeInTheDocument();
  held.mockRestore();
  await act(async () => realBack());
  await settle(200);
  expect(sheet(LANTERN)).toBeInTheDocument();
  await back();
  await waitFor(() => expect(sheet(LANTERN)).not.toBeInTheDocument());
  await settle();
  expect(Object.keys(window.history.state ?? {}).sort()).toEqual(Object.keys(before ?? {}).sort());
});

it.each([0, 1, 2, 3])('Table, editing: details closed, a title opened and details pressed again at once stay open, whatever step is still on its way (%i tasks between)', async (tasks) => {
  const wait = () => act(async () => new Promise((done) => setTimeout(done, 0)));
  render(<Runsheet canEdit />);
  fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: /Table/ }));
  const grid = screen.getByRole('table', { name: 'Table grid' });
  const small = nameOf(LANTERN, grid);
  fireEvent.click(small);
  fireEvent.click(within(await screen.findByRole('dialog', { name: LANTERN.title })).getByRole('button', { name: 'Close' }));
  for (let i = 0; i < tasks; i += 1) await wait();
  fireEvent.doubleClick(within(grid).getByDisplayValue('Opening'));
  fireEvent.click(small);
  await act(async () => new Promise((done) => setTimeout(done, 300)));
  expect(sheet(LANTERN)).toBeInTheDocument();
  fireEvent.click(within(sheet(LANTERN)!).getByRole('button', { name: 'Close' }));
  await act(async () => new Promise((done) => setTimeout(done, 100)));
});

it('Table, editing: the small button leaves a selected block as it is', async () => {
  render(<Runsheet canEdit />);
  fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: /Table/ }));
  const grid = screen.getByRole('table', { name: 'Table grid' });
  const block = () => [...grid.querySelectorAll('[data-rg]')].map((cell) => cell.getAttribute('data-cell'));
  const first = grid.querySelector<HTMLElement>('[data-cell="1:1"]')!;
  fireEvent.click(first);
  for (const key of ['ArrowDown', 'ArrowRight']) fireEvent.keyDown(first, { key, shiftKey: true });
  const before = block();
  expect(before).toHaveLength(4);

  const small = nameOf(LANTERN, grid);
  fireEvent.mouseDown(small);
  const away = small.closest('tr')!.nextElementSibling!.querySelector('[data-cell]')!;
  fireEvent.mouseMove(away, { buttons: 1 });
  fireEvent.mouseUp(small);
  fireEvent.click(small);
  expect(await screen.findByRole('dialog', { name: LANTERN.title })).toBeInTheDocument();
  expect(block()).toEqual(before);
  fireEvent.click(within(sheet(LANTERN)!).getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(sheet(LANTERN)).not.toBeInTheDocument());
  expect(small).toHaveFocus();
  expect(block()).toEqual(before);
  // The closed sheet's own step back lands before the next test.
  await act(async () => new Promise((done) => setTimeout(done, 100)));
});

it('Table, editing: a finger held on the small button opens the cell menu, and its lift opens no details', async () => {
  render(<Runsheet canEdit />);
  fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: /Table/ }));
  const small = nameOf(LANTERN, screen.getByRole('table', { name: 'Table grid' }));
  const finger = (type: string) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 10, clientY: 10, button: 0 });
    Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'touch' }, isPrimary: { value: true } });
    act(() => void small.dispatchEvent(event));
  };
  const menu = () => screen.queryByRole('group', { name: /cell and row actions for Opening/ });
  finger('pointerdown');
  await act(async () => new Promise((done) => setTimeout(done, LONG_PRESS_MS + 100)));
  expect(menu()).toBeInTheDocument();
  finger('pointerup');
  // A refused press takes no focus, which would close the menu.
  expect(fireEvent.mouseDown(small)).toBe(false);
  fireEvent.mouseUp(small);
  fireEvent.click(small);
  expect(sheet(LANTERN)).not.toBeInTheDocument();
  expect(menu()).toBeInTheDocument();
  await back();
  await waitFor(() => expect(menu()).not.toBeInTheDocument());
});

it('Table, editing: the song keeps opening its picker, not the details', () => {
  render(<Runsheet canEdit />);
  fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: /Table/ }));
  const grid = screen.getByRole('table', { name: 'Table grid' });
  fireEvent.click(within(grid).getByRole('button', { name: `Change or remove song ${LANTERN.title}` }));
  expect(sheet(LANTERN)).not.toBeInTheDocument();
  expect(loadSong).not.toHaveBeenCalled();
});

it('Edit activity: details open over the editor, lose nothing typed, save nothing, and Back closes them first', async () => {
  render(<Runsheet canEdit />);
  await openEditorOn('Opening');
  const length = () => editor()!.querySelector<HTMLInputElement>(`[data-ed-field="${DURATION_FIELD_KEY}"] input, .v3-stepper input`)!;
  fireEvent.change(length(), { target: { value: '17' } });
  fireEvent.click(nameOf(LANTERN, editor()!));
  expect(await screen.findByRole('dialog', { name: LANTERN.title })).toBeInTheDocument();
  expect(editor()).toBeInTheDocument();

  await back();
  await waitFor(() => expect(sheet(LANTERN)).not.toBeInTheDocument());
  expect(editor()).toBeInTheDocument();
  expect(length()).toHaveValue('17');

  // Escape closes the details only, too.
  fireEvent.click(nameOf(LANTERN, editor()!));
  fireEvent.keyDown(await screen.findByRole('dialog', { name: LANTERN.title }), { key: 'Escape' });
  expect(sheet(LANTERN)).not.toBeInTheDocument();
  expect(editor()).toBeInTheDocument();
  expect(length()).toHaveValue('17');
  expect(send).not.toHaveBeenCalled();
  expect(fieldSave).not.toHaveBeenCalled();
});

it('Cards: a key changed in the list whose Save got no answer says it may have been saved, a refused one that it was not', async () => {
  render(<Runsheet canEdit />);
  expand('Opening');
  fireEvent.click(screen.getAllByRole('button', { name: /^Change key Bb-B/ })[0]);
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Key for this service' })).getByRole('button', { name: 'E' }));
  const bar = await screen.findByRole('region', { name: 'Unsaved changes' });
  send.mockRejectedValueOnce(new Error('network'));
  await act(async () => void fireEvent.click(within(bar).getByRole('button', { name: 'Save' })));
  expect(within(bar).getByRole('status')).toHaveTextContent('No answer, so it may have been saved');
  send.mockResolvedValueOnce({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
  await act(async () => void fireEvent.click(within(bar).getByRole('button', { name: 'Try again' })));
  expect(within(bar).getByRole('status')).toHaveTextContent('Could not save');
  expect(send.mock.calls[1][0].saveKey).toBe(send.mock.calls[0][0].saveKey);
  // The tab is older than the app (issue 795).
  send.mockRejectedValueOnce(new UnrecognizedActionError('gone'));
  await act(async () => void fireEvent.click(within(bar).getByRole('button', { name: 'Try again' })));
  expect(within(bar).getByRole('status')).toHaveTextContent('It may have been saved, reload the page first');
  expect(within(bar).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  expect(isAppOutdated()).toBe(true);
  resetAppUpdateForTests();
});
