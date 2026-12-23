/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useMemo, useState } from 'react';
import { FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '../../../fixtureData';
import { RosterScreen } from '../../../RosterScreen';
import { fixtureScope, personIdOf, PRODUCTION } from '../../fixtureData';
import { useLeaderEditing } from '../../LeaderWorkspace';
import { createSaveQueue } from '../../saves/saveQueue';
import type { LeaderInitial } from '../../types';
import { createFixtureStore, type FixtureStoreOptions } from '../fixtureServices';

// The sheet's own history step is covered in historyStep.test.ts.
jest.mock('../historyStep', () => ({ sheetClosed: () => undefined }));

// The screen is given the same objects on every render, as the page gives it the same promises.
const DATA = { state: 'ready', assignments: volunteerAssignments() } as const;
const SCOPE = { ok: true, data: fixtureScope([PRODUCTION]) } as const;

function Screen({ store, initial }: { store: ReturnType<typeof createFixtureStore>; initial?: LeaderInitial }) {
  // No hold here: a tap is sent at once. The hold has its own tests.
  const [saves] = useState(() => createSaveQueue({ holdMs: 0 }));
  const editing = useLeaderEditing({ services: store.services, saves });
  const loaders = useMemo(() => ({ grid: store.services.grid, people: store.services.people }), [store]);
  const start = useMemo(() => ({ view: 'team' as const, ...initial }), [initial]);
  return (
    <>
      <RosterScreen
        today={FIXTURE_TODAY}
        data={DATA}
        respond={fixtureRespond}
        leader={{ scope: SCOPE, loaders, onEdit: editing.onEdit, saves, homeCampus: 'MNL', initial: start }}
      />
      {editing.sheet}
    </>
  );
}

function open(initial?: LeaderInitial, options?: FixtureStoreOptions) {
  const store = createFixtureStore(options);
  const read = store.services.grid;
  const grid = jest.spyOn(store.services, 'grid');
  const view = render(<Screen store={store} initial={initial} />);
  return { store, grid, read, ...view };
}

const settle = () => act(async () => undefined);

// Issue 358: the Roster tab lives in the address, so every test starts on a plain /roster.
beforeEach(() => window.history.replaceState(null, '', '/roster'));
const cell = (name: RegExp | string) => screen.getByRole('button', { name });
const CAMERA_2 = 'Edit Camera 2, Sun 20 Dec, Sunday AM 9AM, Open';
const CAMERA_2_MIGS = /^Edit Camera 2, Sun 20 Dec, Sunday AM 9AM, Migs Fernandez, Pending$/;

async function assignMigsToCamera2() {
  fireEvent.click(cell(CAMERA_2));
  await settle();
  fireEvent.click(screen.getByRole('button', { name: 'Migs Fernandez' }));
  await settle();
}

describe('the editor on the leader views', () => {
  it('opens the picker with one tap on a cell, without turning Edit on', async () => {
    open();
    await settle();
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(cell(CAMERA_2));
    await settle();
    expect(screen.getByRole('dialog', { name: 'Assign someone' })).toBeInTheDocument();
  });

  it('shows the confirmed change in the Team grid, and in Member schedule, without reading the grid again', async () => {
    const { grid } = open();
    await settle();
    expect(grid).toHaveBeenCalledTimes(1);
    await assignMigsToCamera2();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Migs Fernandez added. Pending until they respond.')).toBeInTheDocument();
    const added = await screen.findByRole('button', { name: CAMERA_2_MIGS });
    expect(within(added).getByText('Pending')).toBeInTheDocument();
    // The sibling view reads the same grid: no second read is needed to show it.
    fireEvent.click(within(screen.getByRole('group', { name: 'Roster views' })).getByRole('button', { name: 'Member schedule' }));
    await settle();
    fireEvent.change(screen.getByRole('combobox', { name: 'Member schedule' }), { target: { value: String(personIdOf(6)) } });
    await settle();
    const day = screen.getByRole('group', { name: 'Sun 20 Dec' });
    expect(within(day).getByRole('button', { name: /^Camera 2, Sunday AM 9AM, Pending\. Manage Migs Fernandez$/ })).toBeInTheDocument();
    expect(grid).toHaveBeenCalledTimes(1);
  });

  it('keeps what was there when someone is added to an occupied position', async () => {
    open();
    await settle();
    fireEvent.click(cell(/^Edit Camera 1, Sun 20 Dec, Sunday AM 9AM, Jun Dela Cruz, Pending; Carlo Mendoza, Accepted$/));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Migs Fernandez' }));
    await settle();
    expect(
      await screen.findByRole('button', {
        name: /^Edit Camera 1, Sun 20 Dec, Sunday AM 9AM, Jun Dela Cruz, Pending; Carlo Mendoza, Accepted; Migs Fernandez, Pending$/,
      }),
    ).toBeInTheDocument();
  });

  it('reads nothing again when the leader leaves before confirming', async () => {
    const { grid } = open();
    await settle();
    fireEvent.click(cell(CAMERA_2));
    await settle();
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(grid).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: CAMERA_2 })).toBeInTheDocument();
  });

  it('returns focus to the cell on Escape', async () => {
    open();
    await settle();
    const origin = cell(CAMERA_2);
    origin.focus();
    fireEvent.click(origin);
    await settle();
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    expect(origin).toBeInTheDocument();
    expect(origin).toHaveFocus();
  });

  it('keeps the same cell, and focus on it, through the save', async () => {
    const { grid } = open();
    await settle();
    const origin = cell(CAMERA_2);
    const table = screen.getByRole('region', { name: 'Team by date and service time' });
    origin.focus();
    await assignMigsToCamera2();
    expect(origin).toHaveAccessibleName(CAMERA_2_MIGS);
    expect(origin).toHaveFocus();
    expect(table).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Loading roster' })).not.toBeInTheDocument();
    expect(grid).toHaveBeenCalledTimes(1);
  });

  it('opens only that person’s actions from a Member schedule duty', async () => {
    open({ view: 'member', personId: personIdOf(1) });
    await settle();
    const day = await screen.findByRole('group', { name: 'Sun 20 Dec' });
    fireEvent.click(within(day).getByRole('button', { name: /^Camera 1, Sunday AM 9AM, Pending\. Manage Jun Dela Cruz$/ }));
    await settle();
    const dialog = screen.getByRole('dialog', { name: 'Jun Dela Cruz' });
    expect(within(dialog).getByRole('button', { name: 'Mark accepted' })).toBeInTheDocument();
    expect(within(dialog).queryByText('Carlo Mendoza')).not.toBeInTheDocument();
  });

  it('assigns from Member schedule: date, then time, then position, and the person shows there afterwards', async () => {
    const { grid } = open({ view: 'member', personId: personIdOf(6) });
    await settle();
    fireEvent.click(await screen.findByRole('button', { name: 'Assign Migs Fernandez on Sun 20 Dec' }));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Sunday AM · 11:30AM' }));
    await settle();
    const select = screen.getByRole('combobox', { name: 'Position' }) as HTMLSelectElement;
    const camera1 = Array.from(select.options).find((o) => o.textContent?.startsWith('Camera 1 · 11:30AM'));
    expect(camera1).toBeDefined();
    fireEvent.change(select, { target: { value: camera1?.value } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await settle();
    // Migs may already hold a position at 11:30: the override gate applies to Member schedule too.
    const anyway = screen.queryByRole('button', { name: 'Assign anyway' });
    if (anyway) fireEvent.click(anyway);
    await settle();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(grid.mock.calls.length).toBeGreaterThan(0);
    const day = await screen.findByRole('group', { name: 'Sun 20 Dec' });
    expect(
      await within(day).findByRole('button', { name: /^Camera 1, Sunday AM 11:30AM, Pending\. Manage Migs Fernandez$/ }),
    ).toBeInTheDocument();
  });

  it('takes a failed name out again, says why, and tries again without leaving the roster', async () => {
    const { store } = open();
    jest.spyOn(store.services, 'assign').mockResolvedValueOnce({ ok: false, kind: 'write-failed', error: 'Rock did not accept the change. Nothing changed.' });
    await settle();
    await assignMigsToCamera2();
    expect(screen.getByRole('alert')).toHaveTextContent('Migs Fernandez · Camera 2 · Sun 20 Dec');
    expect(screen.getByRole('button', { name: CAMERA_2 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(await screen.findByRole('button', { name: CAMERA_2_MIGS })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
