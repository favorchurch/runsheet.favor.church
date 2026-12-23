/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, render, screen, within } from '@testing-library/react';
import type { TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import { FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '../fixtureData';
import { fixtureGrid, fixtureLoaders, fixtureScope, LEADER_TODAY, personIdOf, PRODUCTION } from '../leader/fixtureData';
import { renderEditor, cellTarget } from '../leader/edit/__fixtures__/harness';
import { createFixtureStore } from '../leader/edit/fixtureServices';
import { placeOf, subjectOf } from '../leader/edit/editModel';
import { rosterPeople, teamMembers } from '../leader/leaderModel';
import { createSaveQueue } from '../leader/saves/saveQueue';
import type { LeaderInitial, LeaderLoaders } from '../leader/types';
import { RosterScreen } from '../RosterScreen';

/** Everyone on the grid has a photo except Jun. */
function withPhotos(grid: TeamGrid): TeamGrid {
  return {
    ...grid,
    occurrences: grid.occurrences.map((o) => ({
      ...o,
      cells: o.cells.map((c) => ({ ...c, occupants: c.occupants.map((p) => ({ ...p, hasPhoto: p.name !== 'Jun Dela Cruz' })) })),
    })),
  };
}

function loaders(): LeaderLoaders {
  const plain = fixtureLoaders();
  return {
    grid: async (input) => {
      const read = await plain.grid(input);
      return read.ok ? { ...read, data: withPhotos(read.data) } : read;
    },
    people: plain.people,
  };
}

function renderLeader(initial: LeaderInitial) {
  render(
    <RosterScreen
      today={FIXTURE_TODAY}
      data={{ state: 'ready', assignments: volunteerAssignments() }}
      respond={fixtureRespond}
      online
      leader={{ scope: { ok: true, data: fixtureScope() }, loaders: loaders(), onEdit: jest.fn(), homeCampus: 'MNL', today: LEADER_TODAY, initial }}
    />,
  );
  return act(async () => undefined);
}

const faceBeside = (name: HTMLElement) => name.parentElement!.querySelector<HTMLElement>('.v3-face')!;
const gridUrl = (personId: number) => `/api/v3/roster/photo?groupId=1&personId=${personId}`;
const pickerUrl = (personId: number) => `/api/v3/roster/photo/picker?groupId=1&personId=${personId}`;

beforeEach(() => window.history.replaceState(null, '', '/roster'));

describe('leader photos (issue 453)', () => {
  it('draws each Team grid entry with its picture, or initials without one, and names the cell as before', async () => {
    await renderLeader({ view: 'team', edit: true });
    const director = screen.getByRole('button', { name: /^Edit Director, Sun 20 Dec, Sunday AM 9AM, Bea Villanueva/ });
    const bea = faceBeside(within(director).getByText('Bea Villanueva'));
    expect(bea).toHaveAttribute('aria-hidden', 'true');
    expect(bea.dataset.initials).toBe('BV');
    expect(bea.querySelector('img')).toHaveAttribute('src', gridUrl(personIdOf(0)));
    expect(bea.querySelector('img')).toHaveAttribute('loading', 'lazy');
    const jun = faceBeside(screen.getAllByText('Jun Dela Cruz')[0]);
    expect(jun.dataset.initials).toBe('JC');
    expect(jun.querySelector('img')).toBeNull();
  });

  it('shows the chosen person\'s picture in Member schedule', async () => {
    await renderLeader({ view: 'member', personId: personIdOf(0) });
    const select = screen.getByRole('combobox', { name: 'Member schedule' });
    expect(select.parentElement!.querySelector('.v3-face img')).toHaveAttribute('src', gridUrl(personIdOf(0)));
  });

  it('asks the picker rule for a member who is not on the grid, and the grid rule for one who is', () => {
    const grid = withPhotos(fixtureGrid(PRODUCTION));
    const members = teamMembers({
      candidates: [
        { personId: personIdOf(0), name: 'Bea Villanueva', source: 'team-member', hasPhoto: true },
        { personId: 999, name: 'New Member', source: 'team-member', hasPhoto: true },
      ] as never,
    });
    const people = rosterPeople(grid, members);
    expect(people.find((p) => p.personId === personIdOf(0))?.photoPlace).toBeUndefined();
    expect(people.find((p) => p.personId === 999)?.photoPlace).toBe('picker');
  });

  it('draws picker rows by the picker rule, a guest with initials only, and those already there by the grid rule', async () => {
    const store = createFixtureStore();
    const people = store.services.people;
    store.services.people = async (input) => {
      const read = await people(input);
      return read.ok
        ? { ...read, data: { ...read.data, candidates: read.data.candidates.map((c) => ({ ...c, hasPhoto: c.source === 'team-member' })) } }
        : read;
    };
    const target = cellTarget('Camera 1');
    if (target.kind !== 'cell') throw new Error('a cell');
    renderEditor({ ...target, occupants: target.occupants.map((o) => ({ ...o, hasPhoto: true })) }, { services: store.services, initialQuery: 'es' });
    await act(async () => undefined);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 400)));
    const rowOf = (name: string) => screen.getByText(name).closest('button')!;
    const there = within(screen.getByRole('region', { name: 'Already assigned' }));
    expect(there.getByText('Carlo Mendoza').closest('button')!.querySelector('.v3-face img')).toHaveAttribute('src', gridUrl(personIdOf(8)));
    expect(rowOf('Paolo Reyes').querySelector('.v3-face img')).toHaveAttribute('src', pickerUrl(personIdOf(4)));
    const guest = rowOf('Ella Flores');
    expect(guest.querySelector('.v3-face')).toHaveAttribute('data-initials', 'EF');
    expect(guest.querySelector('img')).toBeNull();
  });

  it('keeps the picture on an entry while it is saving, by the rule that can answer for it', () => {
    const store = createFixtureStore();
    const never = () => new Promise<never>(() => undefined);
    const services = { ...store.services, assign: never, move: never };
    const grid = withPhotos(fixtureGrid(PRODUCTION));
    const occurrence = grid.occurrences.find((o) => o.date === '2026-12-20' && o.startTime === '09:00')!;
    const at = (index: number) => placeOf(grid.positions[index], occurrence);
    const saves = createSaveQueue({ holdMs: Infinity });
    saves.add({
      team: PRODUCTION,
      services,
      hold: false,
      change: { action: 'assign', person: { personId: 999, name: 'New Member', initials: 'NM', hasPhoto: true, photoPlace: 'picker' }, to: at(2), others: 0 },
    });
    const onGrid = occurrence.cells.flatMap((c) => c.occupants).find((o) => o.name === 'Bea Villanueva')!;
    saves.add({ team: PRODUCTION, services, hold: false, change: { action: 'move', subject: subjectOf(onGrid), from: at(0), to: at(5) } });
    const put = saves.opsFor(PRODUCTION.groupId, 0).flatMap((op) => (op.op === 'put' ? [op.occupant] : []));
    expect(put.find((o) => o.personId === 999)).toMatchObject({ initials: 'NM', hasPhoto: true, photoPlace: 'picker' });
    const moved = put.find((o) => o.personId === onGrid.personId)!;
    expect(moved.hasPhoto).toBe(true);
    expect(moved.photoPlace).toBeUndefined();
  });
});
