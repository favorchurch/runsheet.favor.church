'use client';

import { useEffect, useMemo, useState } from 'react';
import type { GridOccupant, GridOccurrence, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import { CONFIRMATION_NOT_SENT_SAVED, WRITE_CONFLICT, WRITE_READ_FAILED, WRITE_UNCONFIRMED } from '@/lib/v3/roster/leader/write/writeMessages';
import type { LeaderWriteFailure } from '@/lib/v3/roster/leader/write/writeTypes';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/ui/campus-menu/campus-menu.css';
import { assignment, FIXTURE_LOADED_AT, FIXTURE_TODAY, fixtureRespond } from '../../fixtureData';
import { fixtureTeamPhotos, photoFlags, withPhotoReads } from '../../photoFixtures/sample';
import '../../roster.css';
import { RosterScreen } from '../../RosterScreen';
import { fixtureGrid, fixtureScope, LEADER_TODAY, LEADER_USER, personIdOf, PRODUCTION } from '../fixtureData';
import '../leader.css';
import { useLeaderEditing } from '../LeaderWorkspace';
import { TeamPhotosContext } from '../photos';
import { createSaveQueue, HOLD_MS } from '../saves/saveQueue';
import type { LeaderEditTarget, LeaderInitial } from '../types';
import './edit.css';
import { destinationsFor, placeOf, subjectOf } from './editModel';
import type { Change, LeaderEditServices } from './editTypes';
import { createFixtureStore, type FixtureStore } from './fixtureServices';
import type { Step } from './useEditFlow';

const DAY = '2026-12-20';

const assignments = () => [
  assignment({
    attendanceId: 201,
    date: '2026-12-13',
    service: 'Sunday Service',
    startTime: '09:00',
    role: 'Service Producer',
    team: 'Production',
    status: 'confirmed',
  }),
  assignment({
    attendanceId: 202,
    date: DAY,
    service: 'Sunday Service',
    startTime: '09:00',
    role: 'Service Producer',
    team: 'Production',
    status: 'needs-response',
  }),
];

// ---- targets drawn from the sample Production grid ----

const sample = () => fixtureGrid(PRODUCTION);

function occurrenceAt(grid: TeamGrid, time: string): GridOccurrence {
  const found = grid.occurrences.find((o) => o.date === DAY && o.startTime === time);
  if (!found) throw new Error(`No ${time} service on ${DAY}`);
  return found;
}
const positionNamed = (grid: TeamGrid, name: string) => {
  const found = grid.positions.find((p) => p.name === name);
  if (!found) throw new Error(`No position ${name}`);
  return found;
};

/** One position at one service, on 20 December. */
function cellOn(position: string, time = '09:00') {
  const grid = sample();
  const occurrence = occurrenceAt(grid, time);
  const place = positionNamed(grid, position);
  const occupants = occurrence.cells.find((c) => c.locationId === place.locationId)?.occupants ?? [];
  return {
    grid,
    occurrence,
    position: place,
    occupants,
    place: placeOf(place, occurrence),
  };
}

const cellTarget = (position: string, time = '09:00'): LeaderEditTarget => {
  const { occurrence, position: place, occupants } = cellOn(position, time);
  return {
    kind: 'cell',
    team: PRODUCTION,
    occurrence,
    position: place,
    occupants,
  };
};

/** The first person in the cell whose name starts with `who`: their duty. */
function dutyOn(position: string, who: string, time = '09:00') {
  const { occurrence, position: place, occupants } = cellOn(position, time);
  const occupant = occupants.find((o) => o.name.startsWith(who));
  if (!occupant) throw new Error(`${who} is not in ${position}`);
  return {
    target: {
      kind: 'duty',
      team: PRODUCTION,
      occurrence,
      position: place,
      occupant,
    } as LeaderEditTarget,
    occupant,
    at: placeOf(place, occurrence),
  };
}

const dayTarget = (index: number): LeaderEditTarget => {
  const grid = sample();
  return {
    kind: 'member-day',
    team: PRODUCTION,
    date: DAY,
    person: {
      personId: personIdOf(index),
      name: ['Bea Villanueva', 'Jun Dela Cruz', 'Hannah Lim', 'Tess Navarro-Villaseñor', 'Paolo Reyes', 'Ana Lopez', 'Migs Fernandez'][
        index
      ],
    },
    occurrences: grid.occurrences.filter((o) => o.date === DAY),
  };
};

const MIGS = { personId: personIdOf(6), name: 'Migs Fernandez' };

interface Setup {
  view?: 'team' | 'member';
  personId?: number;
  /** Edit mode on (a Done button) or off (an Edit button, cells read "Open"). On unless named. */
  edit?: boolean;
  online?: boolean;
  /** Pre-applied changes: the roster as it reads after a confirmed write. */
  place?: Parameters<FixtureStore['place']>[0][];
  refuseFirstWrite?: boolean;
  open?: { target: LeaderEditTarget; step?: Step; query?: string };
  /** `Infinity` keeps a held add held, for pictures. */
  holdMs?: number;
  /** Every write waits for ever: what is sent stays saving. */
  stall?: boolean;
  /** The reads carry initials and photo flags, answered by the drawn sample faces (issue 453). */
  photos?: boolean;
  /** How long this fake Rock takes to answer. */
  delayMs?: number;
  /** Changes made before anything is tapped. `answer`: what Rock says to that one, when it is an add. */
  preload?: { change: Change; hold?: boolean; answer?: LeaderWriteFailure }[];
}

/** Services whose Rock gives this answer to an add, and cannot be read back. */
const answering = (services: LeaderEditServices, answer: LeaderWriteFailure): LeaderEditServices => ({
  ...services,
  assign: () => Promise.resolve(answer),
  grid: () => Promise.resolve({ ok: false, kind: 'read-failed', error: WRITE_READ_FAILED }),
});

/** The fixture store's reads and writes, slowed or never answering. */
function slowed(services: LeaderEditServices, { stall, delayMs }: Setup): LeaderEditServices {
  if (!stall && !delayMs) return services;
  const later = <A, R>(call: (input: A) => Promise<R>) => {
    return (input: A) => new Promise<R>((resolve) => setTimeout(() => resolve(call(input)), delayMs));
  };
  const write = <A, R>(call: (input: A) => Promise<R>) => (stall ? () => new Promise<R>(() => undefined) : later(call));
  return {
    grid: stall ? services.grid : later(services.grid),
    people: stall ? services.people : later(services.people),
    assign: write(services.assign),
    remove: write(services.remove),
    move: write(services.move),
    resend: write(services.resend),
    markAccepted: write(services.markAccepted),
  };
}

/** The leader Roster with the editor wired in, on the sample Production team. */
function EditScreen({ setup }: { setup: Setup }) {
  const [store] = useState(() => {
    const created = createFixtureStore({
      refuseFirstWrite: setup.refuseFirstWrite,
    });
    for (const placed of setup.place ?? []) created.place(placed);
    return { ...created, services: slowed(setup.photos ? withPhotoReads(created.services) : created.services, setup) };
  });
  // Each fixture has its own queue, so nothing carries over from one render to the next.
  const [saves] = useState(() => createSaveQueue({ holdMs: setup.holdMs ?? HOLD_MS }));
  useEffect(() => {
    // The queue ignores a change it already holds, so running twice adds nothing.
    for (const { change, hold, answer } of setup.preload ?? []) {
      saves.add({ team: PRODUCTION, change, services: answer ? answering(store.services, answer) : store.services, hold });
    }
  }, [saves, store, setup.preload]);
  const editing = useLeaderEditing({
    services: store.services,
    online: setup.online,
    initial: setup.open,
    saves,
  });
  // Stable across the editor's own renders: a new scope or data object would restart the leader views.
  const stable = useMemo(
    () => ({
      initial: { view: setup.view ?? 'team', edit: setup.edit ?? true, personId: setup.personId } satisfies LeaderInitial,
      data: { state: 'ready', assignments: assignments() } as const,
      scope: { ok: true, data: fixtureScope([PRODUCTION]) } as const,
      loaders: { grid: store.services.grid, people: store.services.people },
    }),
    [setup.view, setup.personId, setup.edit, store],
  );
  const { initial, data, scope, loaders } = stable;
  return (
    <AppShell user={LEADER_USER} rosterCount={1} current="roster">
      <RosterScreen
        today={FIXTURE_TODAY}
        data={data}
        respond={fixtureRespond}
        loadedAt={FIXTURE_LOADED_AT}
        online={setup.online}
        leader={{
          scope,
          loaders,
          onEdit: editing.onEdit,
          homeCampus: 'MNL',
          today: LEADER_TODAY,
          initial,
          saves,
        }}
      />
      {editing.sheet}
    </AppShell>
  );
}

const screen = (setup: Setup) => {
  const Fixture = () => (
    // Asked only for a person flagged as having a photo, so it does nothing without `photos`.
    <TeamPhotosContext.Provider value={fixtureTeamPhotos}>
      <EditScreen setup={setup} />
    </TeamPhotosContext.Provider>
  );
  return Fixture;
};

// ---- picker ----

/** picker, desktop-picker, quick-picker: an open position, team members first. */
export const PickerOpen = screen({ open: { target: cellTarget('Camera 2') } });
/** quick-picker: one tap on an open cell with Edit off opens the picker. */
export const QuickPicker = screen({ edit: false, open: { target: cellTarget('Camera 2') } });
/** quick-actions: one tap on an occupied cell with Edit off lists who is in it, each with their actions. */
export const QuickActions = screen({ edit: false, open: { target: cellTarget('Director') } });
/** midday: the 11:30 AM service's picker; the 9:00 AM column stays as it was. */
export const MiddayPicker = screen({ open: { target: cellTarget('Camera 1', '11:30') } });
/** shared, add: an occupied cell lists who is in it above the search. */
export const PickerShared = screen({
  open: { target: cellTarget('Camera 1') },
});
/** guest: a search finds someone in Rock. */
export const PickerGuest = screen({
  open: { target: cellTarget('Camera 2'), query: 'nico' },
});
/** none: nobody matches. */
export const PickerNone = screen({
  open: { target: cellTarget('Camera 2'), query: 'xyz' },
});

// ---- review ----

const screens = cellOn('Screens');
const camera1 = cellOn('Camera 1');
const paolo: Change = {
  action: 'assign',
  person: { personId: personIdOf(4), name: 'Paolo Reyes' },
  to: screens.place,
  others: screens.occupants.length,
};
/** warning: a conflict asks for an explicit override. */
export const ReviewConflict = screen({
  open: {
    target: cellTarget('Screens'),
    step: {
      kind: 'review',
      change: paolo,
      id: 'fixture-conflict',
      availability: {
        warnings: ['Conflict · Kids check-in at 9:00 AM'],
        blocked: null,
      },
    },
  },
});
/** confirm-add: adding to an occupied position leaves the others. */
export const ReviewAdd = screen({
  open: {
    target: cellTarget('Camera 1'),
    step: {
      kind: 'review',
      change: {
        action: 'assign',
        person: MIGS,
        to: camera1.place,
        others: camera1.occupants.length,
      },
      id: 'fixture-add',
      availability: { warnings: [], blocked: null },
    },
  },
});

// ---- a person's actions ----

const jun = dutyOn('Camera 1', 'Jun');
const carlo = dutyOn('Camera 1', 'Carlo');
const tess = dutyOn('Screens', 'Tess');
/** actions, pending, quick-actions: Pending offers all four. */
export const ActionsPending = screen({ open: { target: jun.target } });
export const ActionsAccepted = screen({ open: { target: carlo.target } });
export const ActionsDeclined = screen({ open: { target: tess.target } });
/** move: another position or time that day, open ones first. */
export const MoveWhere = screen({
  open: {
    target: jun.target,
    step: {
      kind: 'move',
      subject: subjectOf(jun.occupant),
      status: jun.occupant.status,
      from: jun.at,
    },
  },
});
/** The option the Move step has selected (the first, an open position), so the review names the same place and time. */
const [moveChoice] = destinationsFor(sample(), DAY, jun.occupant.personId, {
  except: { locationId: jun.at.locationId, scheduleId: jun.at.scheduleId },
});
/** review: the move is confirmed before it is sent. */
export const MoveReview = screen({
  open: {
    target: jun.target,
    step: {
      kind: 'review',
      change: {
        action: 'move',
        subject: subjectOf(jun.occupant),
        from: jun.at,
        to: moveChoice.place,
      },
      id: 'fixture-move',
      availability: { warnings: [], blocked: null },
    },
  },
});
/** remove: only this person goes. */
export const RemoveReview = screen({
  open: {
    target: jun.target,
    step: {
      kind: 'review',
      change: {
        action: 'remove',
        subject: subjectOf(jun.occupant),
        at: jun.at,
      },
      id: 'fixture-remove',
      availability: { warnings: [], blocked: null },
    },
  },
});

// ---- writing ----

const addMigs: Change = {
  action: 'assign',
  person: MIGS,
  to: camera1.place,
  others: camera1.occupants.length,
};
const addTo = (person: { personId: number; name: string }, position: string): Change => {
  const { place, occupants } = cellOn(position);
  return { action: 'assign', person, to: place, others: occupants.length };
};

/** saving: Bea is on the way to Rock; Migs is still held, with Undo. Both are frozen for pictures. */
export const WriteSaving = screen({
  stall: true,
  holdMs: Infinity,
  preload: [
    { change: addTo({ personId: personIdOf(0), name: 'Bea Villanueva' }, 'Camera 1') },
    { change: addTo(MIGS, 'Camera 2'), hold: true },
  ],
});
/** refused: the name is out again and the message stays, with Try again. */
export const WriteRefused = screen({
  refuseFirstWrite: true,
  preload: [{ change: addMigs }],
});
/* Changes that take someone out of a cell, frozen on their way: they stay there, marked leaving. */
/** As the sheet takes it from a grid that was read with photo flags. */
const pictured = (occupant: GridOccupant) => subjectOf({ ...occupant, ...photoFlags(occupant.name) });
const removeCarlo: Change = { action: 'remove', subject: pictured(carlo.occupant), at: carlo.at };
const moveJun: Change = { action: 'move', subject: pictured(jun.occupant), from: jun.at, to: cellOn('Camera 2').place };
const juns11 = dutyOn('Director', 'Jun', '11:30');

/** removing: Carlo is on the way out of Camera 1. */
export const Removing = screen({ photos: true, stall: true, preload: [{ change: removeCarlo }] });
/** moving: Jun is leaving Camera 1 and joining Camera 2. */
export const Moving = screen({ photos: true, stall: true, preload: [{ change: moveJun }] });
/** Member schedule for Jun: that move, and a removal from Director at 11:30 AM. */
export const MemberLeaving = screen({
  view: 'member',
  personId: jun.occupant.personId as number,
  photos: true,
  stall: true,
  preload: [{ change: moveJun }, { change: { action: 'remove', subject: pictured(juns11.occupant), at: juns11.at } }],
});

/** saving, Member schedule: Migs has one duty on the way to Rock and one still held, with Undo. */
export const MemberSaving = screen({
  view: 'member',
  personId: MIGS.personId,
  stall: true,
  holdMs: Infinity,
  preload: [
    { change: addTo(MIGS, 'Camera 2') },
    { change: { action: 'assign', person: MIGS, to: cellOn('Camera 1', '11:30').place, others: 0 }, hold: true },
  ],
});

const person = (index: number, name: string) => ({ personId: personIdOf(index), name });

/** Four changes that did not land, or may not have: each way a failure is answered, listed together. */
export const WriteFailures = screen({
  preload: [
    {
      change: addTo(MIGS, 'Camera 2'),
      answer: {
        ok: false,
        kind: 'refused',
        call: 'PUT /Attendances/ScheduledPersonAddPending',
        status: 403,
        error: 'Rock refused PUT /Attendances/ScheduledPersonAddPending. Message the app’s admin.',
      },
    },
    {
      change: addTo(person(4, 'Paolo Reyes'), 'Screens'),
      answer: {
        ok: false,
        kind: 'conflict',
        error: WRITE_CONFLICT,
        conflicts: [
          {
            attendanceId: 990001,
            sameService: false,
            sameTeam: false,
            team: 'Kids check-in',
            role: '',
            service: 'Kids Sunday AM',
            campus: PRODUCTION.campus,
            date: DAY,
            startTime: '09:00',
            endTime: null,
            status: 'confirmed',
          },
        ],
      },
    },
    { change: addTo(person(5, 'Ana Lopez'), 'Camera 1'), answer: { ok: false, kind: 'unconfirmed', error: WRITE_UNCONFIRMED } },
    {
      change: addTo(person(0, 'Bea Villanueva'), 'Camera 2'),
      answer: {
        ok: false,
        kind: 'confirmation-not-sent',
        reason: 'failed',
        call: 'PUT /Attendances/ScheduledPersonSendConfirmationCommunication',
        error: CONFIRMATION_NOT_SENT_SAVED,
        saved: { action: 'assign', attendanceId: 990002, personId: personIdOf(0), status: 'needs-response' },
      },
    },
  ],
});

/** A live grid whose Rock takes two seconds, for adding three people in a row. */
export const ThreeInARow = screen({ delayMs: 2000 });
/** offline: nothing can be saved and nothing is queued. */
export const WriteOffline = screen({
  online: false,
  open: {
    target: cellTarget('Camera 1'),
    step: {
      kind: 'review',
      change: addMigs,
      id: 'fixture-offline',
      availability: { warnings: [], blocked: null },
    },
  },
});

// ---- the editor closed, for captures that tap through a whole change ----

/** The Team grid in edit mode, no sheet open. */
export const TeamEditing = screen({});
/** Member schedule for Migs in edit mode, no sheet open. */
export const MemberEditing = screen({ view: 'member', personId: MIGS.personId });
/** Member schedule for Hannah Lim (blacked out on 20 December), in edit mode. */
export const MemberBlackedOut = screen({ view: 'member', personId: personIdOf(2) });

// ---- Member schedule ----

/** member-assign: the date, then the time. */
export const MemberTime = screen({
  view: 'member',
  personId: personIdOf(0),
  open: { target: dayTarget(0) },
});
const bea = dayTarget(0);
/** The position at the chosen time, open positions first. */
export const MemberPosition = screen({
  view: 'member',
  personId: personIdOf(0),
  open: {
    target: bea,
    step: {
      kind: 'position',
      person: { personId: personIdOf(0), name: 'Bea Villanueva' },
      occurrence: occurrenceAt(sample(), '11:30'),
    },
  },
});

// ---- after a confirmed change ----

const migsAt = (position: string, time: string) => {
  const { occurrence, position: place } = cellOn(position, time);
  return {
    date: DAY,
    scheduleId: occurrence.scheduleId,
    locationId: place.locationId,
    personId: MIGS.personId,
  };
};
/** added: Camera 1 at 9:00 AM keeps Jun and Carlo and gains Migs, pending. */
export const AfterAdd = screen({ place: [migsAt('Camera 1', '09:00')] });
/** independent: an 11:30 AM assignment changes only that column. */
export const AfterMidday = screen({ place: [migsAt('Camera 1', '11:30')] });
/** person-save: the same change in Member schedule. */
export const AfterMemberSave = screen({
  view: 'member',
  personId: MIGS.personId,
  place: [migsAt('Camera 1', '11:30')],
});