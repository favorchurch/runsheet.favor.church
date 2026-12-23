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
import { createSaveQueue, HOLD_MS } from '../../saves/saveQueue';
import type { LeaderInitial } from '../../types';
import { createFixtureStore } from '../fixtureServices';
import type { LeaderEditServices } from '../editTypes';

// The sheet's own history step is covered in historyStep.test.ts.
jest.mock('../historyStep', () => ({ sheetClosed: () => undefined }));

const DATA = { state: 'ready', assignments: volunteerAssignments() } as const;
const SCOPE = { ok: true, data: fixtureScope([PRODUCTION]) } as const;

function Screen({ services, initial }: { services: LeaderEditServices; initial?: LeaderInitial }) {
  const [saves] = useState(() => createSaveQueue());
  const editing = useLeaderEditing({ services, saves });
  const loaders = useMemo(() => ({ grid: services.grid, people: services.people }), [services]);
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

const settle = () => act(async () => undefined);
const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

async function open(initial?: LeaderInitial, services: LeaderEditServices = createFixtureStore().services) {
  const assign = jest.spyOn(services, 'assign');
  const view = render(<Screen services={services} initial={initial} />);
  await settle();
  return { services, assign, ...view };
}

const click = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await settle();
};
const cell = (position: string, date = 'Sun 20 Dec') =>
  screen.getByRole('button', { name: new RegExp(`^Edit ${position}, ${date}, Sunday AM 9AM,`) });
const undo = (name: string, position: string) =>
  screen.queryByRole('button', { name: `Undo adding ${name} to ${position}, Sun 20 Dec, 9AM` });
const tapInto = async (position: string, name: string | RegExp, date?: string) => {
  fireEvent.click(cell(position, date));
  await settle();
  await click(name);
};

beforeEach(() => {
  jest.useFakeTimers();
  window.history.replaceState(null, '', '/roster');
});
afterEach(() => jest.useRealTimers());

describe('a tap on a person with nothing against it', () => {
  it('puts the name in the cell at once, closes the sheet, and writes nothing for five seconds', async () => {
    const { assign } = await open();
    fireEvent.click(cell('Camera 2'));
    await settle();
    // No await: the name is there in the same frame as the tap.
    fireEvent.click(screen.getByRole('button', { name: 'Migs Fernandez' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(cell('Camera 2')).toHaveAccessibleName(/Migs Fernandez, Saving/);
    expect(within(cell('Camera 2')).getByText('Saving')).toBeInTheDocument();
    expect(undo('Migs Fernandez', 'Camera 2')).toBeInTheDocument();
    expect(screen.getByText(/^Saving Migs Fernandez to Camera 2 .* Undo is available\.$/).closest('[role="status"]')).toHaveAttribute('aria-live', 'polite');
    await pass(HOLD_MS - 1);
    expect(assign).not.toHaveBeenCalled();
    await pass(1000);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(undo('Migs Fernandez', 'Camera 2')).not.toBeInTheDocument();
    expect(cell('Camera 2')).toHaveAccessibleName(/Migs Fernandez, Pending$/);
  });

  it('is undone inside the hold with no write, and focus stays on the cell', async () => {
    const { assign } = await open();
    await tapInto('Camera 2', 'Migs Fernandez');
    const button = undo('Migs Fernandez', 'Camera 2')!;
    // A real button, so touch, Enter, Space and a screen reader all reach it.
    expect(button.tagName).toBe('BUTTON');
    expect(cell('Camera 2')).not.toContainElement(button);
    button.focus();
    fireEvent.click(button);
    await settle();
    expect(cell('Camera 2')).toHaveAccessibleName(/, Open$/);
    expect(cell('Camera 2')).toHaveFocus();
    await pass(HOLD_MS * 3);
    expect(assign).not.toHaveBeenCalled();
  });

  it('can be made three times in a row, and writes exactly three times', async () => {
    const { assign } = await open();
    await tapInto('Camera 2', 'Migs Fernandez');
    await tapInto('Stage manager', /^Tess Navarro/);
    await tapInto('Camera 2', 'Migs Fernandez', 'Sun 27 Dec');
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getAllByRole('button', { name: /^Undo adding/ })).toHaveLength(3);
    await pass(HOLD_MS * 3);
    expect(assign).toHaveBeenCalledTimes(3);
    expect(assign.mock.calls.map(([request]) => [request.personId === personIdOf(6), request.date])).toEqual([
      [true, '2026-12-20'],
      [false, '2026-12-20'],
      [true, '2026-12-27'],
    ]);
    expect(new Set(assign.mock.calls.map(([request]) => request.clientRequestId)).size).toBe(3);
  });

  it('keeps the review step for a known conflict', async () => {
    const { assign } = await open();
    await tapInto('Screens', 'Paolo Reyes Conflict · Kids check-in at 9AM');
    expect(screen.getByRole('button', { name: 'Assign anyway' })).toBeInTheDocument();
    expect(cell('Screens')).not.toHaveAccessibleName(/Paolo/);
    await pass(HOLD_MS * 2);
    expect(assign).not.toHaveBeenCalled();
    // Confirmed, it goes at once, with no hold.
    await click('Assign anyway');
    expect(assign).toHaveBeenCalledTimes(1);
  });
});

describe('while a save is held open', () => {
  const never = () => {
    const store = createFixtureStore();
    return { ...store.services, assign: jest.fn(() => new Promise<never>(() => undefined)) };
  };

  it('a second cell opens and its people list arrives, and the saving entry cannot be managed', async () => {
    const services = never();
    const people = jest.spyOn(services, 'people');
    await open(undefined, services);
    await tapInto('Camera 2', 'Migs Fernandez');
    await pass(HOLD_MS);
    expect(services.assign).toHaveBeenCalledTimes(1);
    fireEvent.click(cell('Stage manager'));
    await settle();
    expect(people).toHaveBeenLastCalledWith(expect.objectContaining({ date: '2026-12-20', query: '' }));
    expect(screen.getByRole('button', { name: /^Tess Navarro/ })).toBeEnabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    fireEvent.click(cell('Camera 2'));
    await settle();
    expect(screen.getByRole('button', { name: /^Migs Fernandez.*Saving/ })).toBeDisabled();
  });

  it('shows Saving in Member schedule too, with no button to manage it', async () => {
    const services = never();
    await open(undefined, services);
    await tapInto('Camera 2', 'Migs Fernandez');
    await click('Member schedule');
    fireEvent.change(screen.getByRole('combobox', { name: 'Member schedule' }), { target: { value: String(personIdOf(6)) } });
    await settle();
    const day = screen.getByRole('group', { name: 'Sun 20 Dec' });
    expect(within(day).getByText('Saving')).toBeInTheDocument();
    expect(within(day).queryByRole('button', { name: /^Camera 2.*Manage Migs Fernandez/ })).not.toBeInTheDocument();
    expect(within(day).getByRole('button', { name: /^Undo adding Migs Fernandez/ })).toBeInTheDocument();
  });
});

describe('the list of changes that did not land', () => {
  const heading = () => screen.queryByRole('heading', { name: /changes? need/ });

  it('counts them over the list once there are two, and follows each dismissal', async () => {
    const services = createFixtureStore().services;
    services.assign = async () => ({ ok: false, kind: 'write-failed', error: 'Rock did not accept it.' });
    await open(undefined, services);
    await tapInto('Camera 2', 'Migs Fernandez');
    await pass(HOLD_MS);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(heading()).not.toBeInTheDocument();
    await tapInto('Camera 1', 'Migs Fernandez');
    await pass(HOLD_MS);
    expect(heading()).toHaveTextContent('2 changes need you');
    // In no live region, so a change of count re-reads no message.
    expect(heading()!.closest('[aria-live], [role="alert"], [role="status"]')).toBeNull();
    const [first, second] = screen.getAllByRole('alert');
    fireEvent.click(within(first).getByRole('button', { name: 'Dismiss' }));
    await settle();
    expect(heading()).not.toBeInTheDocument();
    // The message left is the same element, not one announced again.
    expect(screen.getByRole('alert')).toBe(second);
  });
});

describe('leaving Roster', () => {
  it('sends what is held at once, once', async () => {
    const view = await open();
    await tapInto('Camera 2', 'Migs Fernandez');
    expect(view.assign).not.toHaveBeenCalled();
    view.unmount();
    await settle();
    expect(view.assign).toHaveBeenCalledTimes(1);
    await pass(HOLD_MS * 2);
    expect(view.assign).toHaveBeenCalledTimes(1);
  });
});