import { render } from '@testing-library/react';
import { useState } from 'react';
import type { GridOccurrence, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import { fixtureGrid, personIdOf, PRODUCTION } from '../../fixtureData';
import type { LeaderEditTarget } from '../../types';
import { createSaveQueue, type SaveQueue } from '../../saves/saveQueue';
import { SaveStatus } from '../../saves/SaveStatus';
import { LeaderEditor, type LeaderEditorProps } from '../LeaderEditor';
import { createFixtureStore } from '../fixtureServices';

/** The sample Production team on Sunday 20 December: 9:00 (schedule 11), 11:30 (12) and 4:00 PM (13). */
export const DAY = '2026-12-20';
export const MIGS = { personId: personIdOf(6), name: 'Migs Fernandez' };

export const sampleGrid = (): TeamGrid => fixtureGrid(PRODUCTION);

export function occurrenceAt(grid: TeamGrid, time: string): GridOccurrence {
  const found = grid.occurrences.find((o) => o.date === DAY && o.startTime === time);
  if (!found) throw new Error(`No ${time} service`);
  return found;
}

function cellOf(position: string, time: string) {
  const grid = sampleGrid();
  const occurrence = occurrenceAt(grid, time);
  const place = grid.positions.find((p) => p.name === position);
  if (!place) throw new Error(`No position ${position}`);
  return {
    occurrence,
    position: place,
    occupants: occurrence.cells.find((c) => c.locationId === place.locationId)?.occupants ?? [],
  };
}

export const cellTarget = (position: string, time = '09:00'): LeaderEditTarget => ({
  kind: 'cell',
  team: PRODUCTION,
  ...cellOf(position, time),
});

export function dutyTarget(position: string, who: string, time = '09:00'): LeaderEditTarget {
  const { occurrence, position: place, occupants } = cellOf(position, time);
  const occupant = occupants.find((o) => o.name.startsWith(who));
  if (!occupant) throw new Error(`${who} is not in ${position}`);
  return {
    kind: 'duty',
    team: PRODUCTION,
    occurrence,
    position: place,
    occupant,
  };
}

export function dayTarget(index: number, name: string): LeaderEditTarget {
  return {
    kind: 'member-day',
    team: PRODUCTION,
    date: DAY,
    person: { personId: personIdOf(index), name },
    occurrences: sampleGrid().occurrences.filter((o) => o.date === DAY),
  };
}

/** The editor and the list of changes that did not land, as the leader views hold them. */
function Editor({ onDone, ...props }: LeaderEditorProps & { saves: SaveQueue }) {
  const [open, setOpen] = useState(true);
  const done = () => {
    setOpen(false);
    onDone();
  };
  return (
    <>
      {open ? <LeaderEditor {...props} onDone={done} /> : null}
      <SaveStatus saves={props.saves} gridShown={false} online={props.online} />
    </>
  );
}

/**
 * The editor on its own, over the in-memory roster, with its own save queue and no hold, so a tap is
 * sent at once. Writes are spies that still call through.
 */
export function renderEditor(target: LeaderEditTarget, props: Partial<LeaderEditorProps> = {}) {
  const store = createFixtureStore();
  const services = props.services ?? store.services;
  const spies = {
    assign: jest.spyOn(services, 'assign'),
    move: jest.spyOn(services, 'move'),
    remove: jest.spyOn(services, 'remove'),
    resend: jest.spyOn(services, 'resend'),
    markAccepted: jest.spyOn(services, 'markAccepted'),
    grid: jest.spyOn(services, 'grid'),
    people: jest.spyOn(services, 'people'),
  };
  const onDone = jest.fn();
  const reload = jest.fn();
  const saves = createSaveQueue({ holdMs: 0 });
  const element = (online: boolean) => (
    <Editor target={target} context={{ origin: null, reload }} onDone={onDone} {...props} services={services} saves={saves} online={online} />
  );
  const view = render(element(props.online ?? true));
  const setOnline = (online: boolean) => view.rerender(element(online));
  return { ...view, services, spies, onDone, reload, saves, setOnline };
}
