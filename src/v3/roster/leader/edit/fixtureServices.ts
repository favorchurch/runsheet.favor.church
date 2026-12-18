/**
 * Fixture reads and writes for the leader editor: the sample Production team in a small in-memory
 * store. A write changes the store, so the views read the change back the way they read Rock. Nothing
 * here calls a server action or Rock.
 */
import type {
  GridOccupant,
  GridOccurrence,
  LeaderReadResult,
  PickerCandidate,
  PickerConflict,
  TeamGrid,
} from '@/lib/v3/roster/leader/leaderTypes';
import type {
  AssignResult,
  LeaderWriteFailure,
  LeaderWriteResult,
  MarkAcceptedResult,
  MoveResult,
  RemoveResult,
  ResendResult,
} from '@/lib/v3/roster/leader/write/writeTypes';
import { dateOption } from '../leaderModel';
import { fixtureGrid, fixtureLoaders, PEOPLE, personIdOf, PRODUCTION, WELCOME_BNE, WELCOME_MNL } from '../fixtureData';
import type { LeaderEditServices } from './editTypes';

const TEAMS = [PRODUCTION, WELCOME_BNE, WELCOME_MNL];

export interface FixtureStoreOptions {
  /** The first write is refused by Rock; the next goes through. */
  refuseFirstWrite?: boolean;
}

export interface FixtureStore {
  services: LeaderEditServices;
  /** Puts a person in a cell without asking, to render the roster after a change. */
  place(input: {
    groupId?: number;
    date: string;
    scheduleId: number;
    locationId: number;
    personId: number;
    status?: GridOccupant['status'];
  }): void;
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Rock's answer for one request, as the server actions would give it. */
const ok = <T>(data: T): LeaderWriteResult<never> & { ok: true } => ({ ok: true, replayed: false, data }) as never;

function conflictsFor(grid: TeamGrid, occurrence: GridOccurrence | undefined, locationId: number, personId: number): PickerConflict[] {
  const found: PickerConflict[] = [];
  if (!occurrence) return found;
  for (const cell of occurrence.cells) {
    if (cell.locationId === locationId) continue;
    const held = cell.occupants.find((o) => o.personId === personId && o.status !== 'declined');
    if (!held) continue;
    found.push({
      attendanceId: held.attendanceId,
      sameService: true,
      sameTeam: true,
      team: grid.team.name,
      role: grid.positions.find((p) => p.locationId === cell.locationId)?.name ?? '',
      service: occurrence.service,
      campus: grid.team.campus,
      date: occurrence.date,
      startTime: occurrence.startTime,
      endTime: occurrence.endTime,
      status: held.status as 'needs-response' | 'confirmed',
    });
  }
  // Paolo also has Kids check-in at 9:00 AM on 20 December, on another team.
  if (personId === personIdOf(4) && occurrence.date === '2026-12-20' && occurrence.startTime === '09:00') {
    found.push({
      attendanceId: 990001,
      sameService: false,
      sameTeam: false,
      team: 'Kids check-in',
      role: '',
      service: 'Kids Sunday AM',
      campus: grid.team.campus,
      date: occurrence.date,
      startTime: '09:00',
      endTime: null,
      status: 'confirmed',
    });
  }
  return found;
}

export function createFixtureStore({ refuseFirstWrite = false }: FixtureStoreOptions = {}): FixtureStore {
  const grids = new Map<number, TeamGrid>();
  const gridOf = (groupId: number): TeamGrid => {
    const existing = grids.get(groupId);
    if (existing) return existing;
    const grid = fixtureGrid(TEAMS.find((t) => t.groupId === groupId) ?? PRODUCTION);
    grids.set(groupId, grid);
    return grid;
  };
  const loaders = fixtureLoaders();
  let attendance = 900_000;
  let refuse = refuseFirstWrite;

  const refresh = (occurrence: GridOccurrence) => {
    for (const cell of occurrence.cells) cell.gap = !cell.occupants.some((o) => o.status !== 'declined');
    occurrence.gapCount = occurrence.cells.filter((c) => c.gap).length;
  };
  const cellOf = (groupId: number, date: string, scheduleId: number, locationId: number) => {
    const occurrence = gridOf(groupId).occurrences.find((o) => o.date === date && o.scheduleId === scheduleId);
    return {
      occurrence,
      cell: occurrence?.cells.find((c) => c.locationId === locationId),
    };
  };
  const find = (groupId: number, attendanceId: number) => {
    for (const occurrence of gridOf(groupId).occurrences) {
      for (const cell of occurrence.cells) {
        const occupant = cell.occupants.find((o) => o.attendanceId === attendanceId);
        if (occupant) return { occurrence, cell, occupant };
      }
    }
    return null;
  };
  const put = (groupId: number, date: string, scheduleId: number, locationId: number, personId: number, status: GridOccupant['status']) => {
    const { occurrence, cell } = cellOf(groupId, date, scheduleId, locationId);
    if (!occurrence || !cell) return null;
    const occupant: GridOccupant = {
      attendanceId: ++attendance,
      personId,
      name: PEOPLE[personId - personIdOf(0)] ?? 'Guest',
      status,
      declineReasonId: null,
    };
    cell.occupants.push(occupant);
    refresh(occurrence);
    return occupant;
  };
  const refused = (): LeaderWriteFailure | null => {
    if (!refuse) return null;
    refuse = false;
    return {
      ok: false,
      kind: 'refused',
      call: 'POST /Attendances',
      status: 403,
      error: 'Rock refused POST /Attendances. Nothing changed. Message the app’s admin.',
    };
  };
  const gone: LeaderWriteFailure = {
    ok: false,
    kind: 'stale',
    error: 'That assignment has already changed. Refresh to see where it stands.',
    status: null,
  };

  const services: LeaderEditServices = {
    grid: ({ groupId }): Promise<LeaderReadResult<TeamGrid>> => Promise.resolve({ ok: true, data: clone(gridOf(groupId)) }),
    people: async (input) => {
      const read = await (loaders.people as NonNullable<typeof loaders.people>)(input);
      if (!read.ok) return read;
      const grid = gridOf(input.groupId);
      const occurrence = grid.occurrences.find((o) => o.date === input.date && o.scheduleId === input.scheduleId);
      const here = occurrence?.cells.find((c) => c.locationId === input.locationId);
      const candidates: PickerCandidate[] = read.data.candidates.map((c) => {
        const held = here?.occupants.some((o) => o.personId === c.personId) ?? false;
        return {
          ...c,
          // One reason for a fixture blackout, as the stamped renders word it.
          blackout: c.blackout ? { reason: `Blackout on ${dateOption(input.date)}` } : null,
          conflicts: conflictsFor(grid, occurrence, input.locationId, c.personId),
          unassignable: c.unassignable || held,
          unassignableReason: c.unassignableReason ?? (held ? 'already-assigned' : null),
        };
      });
      const position = grid.positions.find((p) => p.locationId === input.locationId);
      return {
        ok: true,
        data: {
          ...read.data,
          candidates,
          position: {
            locationId: input.locationId,
            name: position?.name ?? read.data.position.name,
          },
          occurrence: occurrence
            ? {
                scheduleId: occurrence.scheduleId,
                service: occurrence.service,
                date: occurrence.date,
                startTime: occurrence.startTime,
                endTime: null,
                timeZone: occurrence.timeZone,
              }
            : read.data.occurrence,
        },
      };
    },
    assign: async (input): Promise<LeaderWriteResult<AssignResult>> => {
      const no = refused();
      if (no) return no;
      const occupant = put(input.groupId, input.date, input.scheduleId, input.locationId, input.personId, 'needs-response');
      if (!occupant) return gone;
      return ok({
        action: 'assign',
        attendanceId: occupant.attendanceId,
        personId: input.personId,
        status: 'needs-response',
        confirmation: 'sent',
      } as const);
    },
    move: async (input): Promise<LeaderWriteResult<MoveResult>> => {
      const no = refused();
      if (no) return no;
      const from = find(input.groupId, input.attendanceId);
      if (!from || from.occupant.personId === null) return gone;
      const added = put(input.groupId, input.date, input.toScheduleId, input.toLocationId, from.occupant.personId, 'needs-response');
      if (!added) return gone;
      from.cell.occupants = from.cell.occupants.filter((o) => o.attendanceId !== input.attendanceId);
      refresh(from.occurrence);
      return ok({
        action: 'move',
        fromAttendanceId: input.attendanceId,
        attendanceId: added.attendanceId,
        status: 'needs-response',
        confirmation: 'sent',
      } as const);
    },
    remove: async (input): Promise<LeaderWriteResult<RemoveResult>> => {
      const no = refused();
      if (no) return no;
      const from = find(input.groupId, input.attendanceId);
      if (!from) return gone;
      from.cell.occupants = from.cell.occupants.filter((o) => o.attendanceId !== input.attendanceId);
      refresh(from.occurrence);
      return ok({
        action: 'remove',
        attendanceId: input.attendanceId,
      } as const);
    },
    resend: async (input): Promise<LeaderWriteResult<ResendResult>> => {
      const no = refused();
      if (no) return no;
      return find(input.groupId, input.attendanceId)
        ? ok({
            action: 'resend',
            attendanceId: input.attendanceId,
            status: 'needs-response',
            confirmation: 'sent',
          } as const)
        : gone;
    },
    markAccepted: async (input): Promise<LeaderWriteResult<MarkAcceptedResult>> => {
      const no = refused();
      if (no) return no;
      const held = find(input.groupId, input.attendanceId);
      if (!held) return gone;
      held.occupant.status = 'confirmed';
      refresh(held.occurrence);
      return ok({
        action: 'mark-accepted',
        attendanceId: input.attendanceId,
        status: 'confirmed',
        noop: false,
      } as const);
    },
  };

  return {
    services,
    place: ({ groupId = PRODUCTION.groupId, date, scheduleId, locationId, personId, status = 'needs-response' }) => {
      put(groupId, date, scheduleId, locationId, personId, status);
    },
  };
}
