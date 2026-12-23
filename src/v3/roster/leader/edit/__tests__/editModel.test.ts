import type { GridOccurrence, PickerCandidate, PickerConflict, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import type { LeaderWriteFailure } from '@/lib/v3/roster/leader/write/writeTypes';
import { CLIENT_REQUEST_ID } from '@/lib/v3/roster/leader/write/writeRules';
import { fixtureGrid, personIdOf, PRODUCTION } from '../../fixtureData';
import {
  actionsFor,
  availabilityOf,
  conflictText,
  destinationLabel,
  destinationsFor,
  newRequestId,
  outcomeOf,
  pickerRows,
  placeLine,
  placeOf,
  savedMessage,
} from '../editModel';
import type { ShownOccupant } from '../../saves/gridOps';
import type { Change } from '../editTypes';

const grid: TeamGrid = fixtureGrid(PRODUCTION);
const DAY = '2026-12-20';
const nine = grid.occurrences.find((o) => o.date === DAY && o.startTime === '09:00') as GridOccurrence;
const positionId = (name: string) => grid.positions.find((p) => p.name === name)?.locationId as number;

const candidate = (over: Partial<PickerCandidate> & { personId: number; name: string }): PickerCandidate => ({
  campus: 'MNL',
  source: 'team-member',
  roles: [],
  blackout: null,
  unassignable: false,
  unassignableReason: null,
  conflicts: [],
  ...over,
});
const conflict = (over: Partial<PickerConflict> = {}): PickerConflict => ({
  attendanceId: 1,
  sameService: true,
  sameTeam: true,
  team: 'Production',
  role: 'Director',
  service: 'Sunday AM',
  campus: 'MNL',
  date: DAY,
  startTime: '09:00',
  endTime: null,
  status: 'confirmed',
  ...over,
});

describe('actionsFor', () => {
  it('offers each status exactly its own actions, in the stamped order', () => {
    expect(actionsFor('needs-response')).toEqual(['mark-accepted', 'resend', 'move', 'remove']);
    expect(actionsFor('confirmed')).toEqual(['move', 'remove']);
    expect(actionsFor('declined')).toEqual(['mark-accepted', 'move', 'remove']);
  });
});

describe('destinationsFor', () => {
  it('lists open cells before occupied ones and keeps the grid order inside each group', () => {
    const found = destinationsFor(grid, DAY, null);
    const firstOccupied = found.findIndex((d) => d.assigned > 0);
    expect(found.slice(0, firstOccupied).every((d) => d.assigned === 0)).toBe(true);
    expect(found.slice(firstOccupied).every((d) => d.assigned > 0)).toBe(true);
    expect(found.every((d) => d.place.date === DAY)).toBe(true);
  });

  it('leaves out the cell a person holds, and the cell they are moving from, but not other times in that position', () => {
    const bea = personIdOf(0);
    const director = positionId('Director');
    const found = destinationsFor(grid, DAY, bea, { except: { locationId: director, scheduleId: nine.scheduleId } });
    expect(found.some((d) => d.place.locationId === director && d.place.scheduleId === nine.scheduleId)).toBe(false);
    expect(found.some((d) => d.place.locationId === director && d.place.scheduleId !== nine.scheduleId)).toBe(true);
  });

  it('keeps a cell where the person only has a declined entry', () => {
    const tess = personIdOf(3);
    const screens = positionId('Screens');
    const found = destinationsFor(grid, DAY, tess, { onlyScheduleId: nine.scheduleId });
    expect(found.some((d) => d.place.locationId === screens)).toBe(true);
  });

  it('keeps to one service when asked, and to the grid’s own date', () => {
    const found = destinationsFor(grid, DAY, null, { onlyScheduleId: nine.scheduleId });
    expect(new Set(found.map((d) => d.place.scheduleId))).toEqual(new Set([nine.scheduleId]));
    expect(destinationsFor(grid, '2030-01-06', null)).toEqual([]);
  });

  it('skips a position that is not rostered at a service', () => {
    const trimmed: TeamGrid = { ...grid, occurrences: [{ ...nine, cells: nine.cells.slice(1) }] };
    expect(destinationsFor(trimmed, DAY, null).some((d) => d.place.locationId === grid.positions[0].locationId)).toBe(false);
  });

  it('labels a destination with its position, time and who is there', () => {
    const [open] = destinationsFor(grid, DAY, null, { onlyScheduleId: nine.scheduleId });
    expect(destinationLabel(open)).toBe(`${open.place.position} · 9AM · Open`);
    const shared = destinationsFor(grid, DAY, null, { onlyScheduleId: nine.scheduleId }).find((d) => d.assigned === 2);
    expect(shared && destinationLabel(shared)).toMatch(/^Camera 1 · 9AM · 2 assigned$/);
  });
});

describe('pickerRows', () => {
  const occupied = [{ personId: 102 }, { personId: null }];

  it('leaves out everyone already in the cell and anyone Rock marks as already assigned', () => {
    const rows = pickerRows(
      {
        candidates: [
          candidate({ personId: 101, name: 'Bea' }),
          candidate({ personId: 102, name: 'Jun' }),
          candidate({ personId: 103, name: 'Hannah', unassignable: true, unassignableReason: 'already-assigned' }),
        ],
      },
      occupied,
    );
    expect(rows.team.map((r) => r.candidate.name)).toEqual(['Bea']);
  });

  it('keeps a blackout, subdued, with Rock’s reason, and marks it blocked', () => {
    const { team } = pickerRows(
      {
        candidates: [
          candidate({
            personId: 103,
            name: 'Hannah',
            blackout: { reason: 'Family trip' },
            unassignable: true,
            unassignableReason: 'blackout',
          }),
        ],
      },
      [],
    );
    expect(team[0]).toMatchObject({ blocked: true, note: { tone: 'blackout', text: 'Unavailable · Family trip' } });
  });

  it('notes a conflict without blocking it, and counts the rest', () => {
    const { team } = pickerRows(
      {
        candidates: [candidate({ personId: 105, name: 'Paolo', conflicts: [conflict(), conflict({ attendanceId: 2, role: 'Camera 1' })] })],
      },
      [],
    );
    expect(team[0].blocked).toBe(false);
    expect(team[0].note).toEqual({ tone: 'conflict', text: 'Conflict · Director at 9AM (+1 more)' });
  });

  it('puts team members before guests and gives a free person no note', () => {
    const rows = pickerRows(
      { candidates: [candidate({ personId: 110, name: 'Nico', source: 'guest' }), candidate({ personId: 101, name: 'Bea' })] },
      [],
    );
    expect(rows.team.map((r) => r.candidate.name)).toEqual(['Bea']);
    expect(rows.guests.map((r) => r.candidate.name)).toEqual(['Nico']);
    expect(rows.team[0].note).toBeNull();
  });
});

describe('conflicts and availability', () => {
  it('names your own team’s position, or the other team and its role, with the time', () => {
    expect(conflictText(conflict())).toBe('Director at 9AM');
    expect(conflictText(conflict({ sameTeam: false, team: 'Kids', role: 'Check-in' }))).toBe('Kids · Check-in at 9AM');
    expect(conflictText(conflict({ sameTeam: false, team: 'Kids check-in', role: '' }))).toBe('Kids check-in at 9AM');
    expect(conflictText(conflict({ startTime: null, role: '' }))).toBe('Sunday AM');
  });

  it('reads a person’s warnings and blackout from a picker read', () => {
    const read = {
      candidates: [
        candidate({ personId: 105, name: 'Paolo', conflicts: [conflict()] }),
        candidate({ personId: 103, name: 'H', blackout: { reason: 'Away' } }),
      ],
    };
    expect(availabilityOf(read, 105)).toEqual({ warnings: ['Conflict · Director at 9AM'], blocked: null });
    expect(availabilityOf(read, 103)).toEqual({ warnings: [], blocked: 'Unavailable · Away' });
    expect(availabilityOf(read, 999)).toEqual({ warnings: [], blocked: null });
  });

  it('does not count the assignment being moved as a conflict with its own move', () => {
    const read = {
      candidates: [
        candidate({
          personId: 105,
          name: 'Paolo',
          conflicts: [conflict({ attendanceId: 7 }), conflict({ attendanceId: 8, role: 'Audio' })],
        }),
      ],
    };
    expect(availabilityOf(read, 105, 7).warnings).toEqual(['Conflict · Audio at 9AM']);
  });
});

describe('someone on the way out of a cell', () => {
  const director = positionId('Director');
  const [bea] = nine.cells.find((c) => c.locationId === director)!.occupants;
  const leaving: ShownOccupant = { ...bea, saving: { key: 1, undo: false, leaving: true } };
  const shown: TeamGrid = {
    ...grid,
    occurrences: [{ ...nine, cells: nine.cells.map((c) => (c.locationId === director ? { ...c, occupants: [leaving] } : c)) }],
  };

  it('can be put back: the picker still lists them', () => {
    const result = { candidates: [candidate({ personId: bea.personId as number, name: bea.name })] };
    expect(pickerRows(result, [bea]).team).toEqual([]);
    expect(pickerRows(result, [leaving]).team.map((r) => r.candidate.name)).toEqual([bea.name]);
  });

  it('leaves the cell open to them, and not counted, for Move and Assign', () => {
    const cellFor = (from: TeamGrid) => destinationsFor(from, DAY, bea.personId).find((d) => d.place.locationId === director);
    expect(cellFor({ ...grid, occurrences: [nine] })).toBeUndefined();
    expect(cellFor(shown)).toMatchObject({ assigned: 0 });
  });
});

describe('outcomeOf', () => {
  const failure = (f: Partial<LeaderWriteFailure> & { kind: LeaderWriteFailure['kind'] }): LeaderWriteFailure =>
    ({ ok: false, error: 'Words from the server.', ...f }) as LeaderWriteFailure;

  it.each([401, 403])('offers no retry for a %s from Rock, and says who can help without naming the call', (status) => {
    expect(outcomeOf(failure({ kind: 'refused', call: 'POST /Attendances', status } as never))).toEqual({
      kind: 'blocked',
      title: 'Rock refused this change',
      message: 'Rock doesn’t allow this change. Message the app’s admin.',
    });
  });

  it('offers no retry either when a move was refused before anything was added', () => {
    const move = { added: false, originalRemoved: false, addedAttendanceId: null };
    expect(outcomeOf(failure({ kind: 'refused', call: 'POST /Attendances', status: 403, move } as never)).kind).toBe('blocked');
  });

  it('lets a failed write or read be tried again under the same request', () => {
    expect(outcomeOf(failure({ kind: 'write-failed' }))).toMatchObject({ kind: 'retry' });
    expect(outcomeOf(failure({ kind: 'read-failed' }))).toMatchObject({ kind: 'retry', title: 'Couldn’t reach Rock' });
  });

  it('never offers a blind retry when part of a move applied', () => {
    const move = { added: true, originalRemoved: false, addedAttendanceId: 9 };
    expect(outcomeOf(failure({ kind: 'partial', move } as never)).kind).toBe('stale');
    expect(outcomeOf(failure({ kind: 'refused', call: 'DELETE /Attendances/1', status: 403, move } as never)).kind).toBe('stale');
    expect(outcomeOf(failure({ kind: 'write-failed', move } as never)).kind).toBe('stale');
  });

  it('sends changes that may have applied, or a roster that moved on, to a fresh read', () => {
    for (const kind of ['unconfirmed', 'duplicate', 'stale', 'past', 'not-running'] as const) {
      expect(outcomeOf(failure({ kind } as never)).kind).toBe('stale');
    }
  });

  it('turns a conflict into the lines for the review, and a blackout into a block', () => {
    expect(outcomeOf(failure({ kind: 'conflict', conflicts: [conflict()] } as never))).toEqual({
      kind: 'conflict',
      lines: ['Conflict · Director at 9AM'],
    });
    expect(outcomeOf(failure({ kind: 'blackout', reason: 'Away' } as never))).toMatchObject({ kind: 'blocked', title: 'Unavailable' });
  });

  it('keeps an unsent confirmation apart from a failure, with the saved assignment', () => {
    const saved = { action: 'assign', attendanceId: 42, personId: 107, status: 'needs-response' };
    expect(outcomeOf(failure({ kind: 'confirmation-not-sent', reason: 'failed', call: 'POST /x', saved } as never))).toEqual({
      kind: 'unsent',
      message: 'Words from the server.',
      attendanceId: 42,
    });
    expect(outcomeOf(failure({ kind: 'confirmation-not-sent', reason: 'refused', call: 'PUT /x', saved } as never))).toMatchObject({
      message: 'Rock doesn’t allow the confirmation request to be sent. Message the app’s admin.',
    });
  });
});

describe('copy and ids', () => {
  const place = placeOf(grid.positions[2], nine);

  it('writes a place as position, day and service time', () => {
    expect(placeLine(place)).toBe('Camera 2 · Sun 20 Dec · Sunday AM 9AM');
  });

  it('tells the leader what each confirmed change did', () => {
    const subject = { attendanceId: 1, personId: 102, name: 'Jun Dela Cruz' };
    const changes: Change[] = [
      { action: 'assign', person: { personId: 107, name: 'Migs' }, to: place, others: 0 },
      { action: 'move', subject, from: place, to: place },
      { action: 'resend', subject, at: place },
      { action: 'mark-accepted', subject, at: place },
      { action: 'remove', subject, at: place },
    ];
    expect(changes.map(savedMessage)).toEqual([
      'Migs added. Pending until they respond.',
      'Moved Jun Dela Cruz to Camera 2 · Sunday AM 9AM. Pending until they respond.',
      'Confirmation sent',
      'Jun Dela Cruz marked accepted',
      'Jun Dela Cruz removed',
    ]);
  });

  it('mints request ids the server accepts, never twice the same', () => {
    const ids = Array.from({ length: 50 }, newRequestId);
    expect(new Set(ids).size).toBe(50);
    for (const id of ids) expect(id).toMatch(CLIENT_REQUEST_ID);
  });
});
