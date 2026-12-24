'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GridOccurrence, PickerCandidate, PickerResult, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import type { AssignmentStatus } from '@/lib/v3/roster/rosterModel';
import type { LeaderEditTarget } from '../types';
import { appSaves } from '../saves/appSaves';
import { applyOps, applyToCell, savingOf, staying } from '../saves/gridOps';
import { borrowedPeople, markPeople, PEOPLE_FRESH_MS, type PeopleEntry, type PeopleKey } from '../saves/peopleCache';
import type { SaveQueue } from '../saves/saveQueue';
import { useSaves } from '../saves/SaveStatus';
import {
  availabilityOf,
  destinationsFor,
  FREE,
  newRequestId,
  placeLine,
  placeOf,
  slotLine,
  subjectOf,
  type Availability,
} from './editModel';
import { sheetClosed } from './historyStep';
import type { Change, Destination, LeaderEditServices, OccupantAction, Person, Place, Subject } from './editTypes';
import { dayLabel } from '../leaderModel';

export type Step =
  /** Team grid cell: who to add. Current assignees sit above the search. */
  | { kind: 'pick' }
  /** Member schedule, Assign on a date: which service time. */
  | { kind: 'time'; person: Person }
  /** One assignee's actions. */
  | { kind: 'manage'; subject: Subject; status: AssignmentStatus; at: Place }
  /** Move: which other position or time on the same date. */
  | { kind: 'move'; subject: Subject; status: AssignmentStatus; from: Place }
  /** Member schedule: which position at the chosen time. */
  | { kind: 'position'; person: Person; occurrence: GridOccurrence }
  | {
      kind: 'review';
      change: Change;
      id: string;
      availability: Availability | 'checking';
    };

export type GridLoad = { status: 'idle' | 'loading' | 'error' } | { status: 'ready'; grid: TeamGrid };

export interface PeopleLoad {
  /** The last read that landed. Kept on screen while the next one loads. */
  result: PickerResult | null;
  loading: boolean;
  failed: { refused: string | null } | null;
}

export interface UseEditFlowInput {
  target: LeaderEditTarget;
  services: LeaderEditServices;
  online: boolean;
  /** Where a confirmed change goes to be sent. */
  saves?: SaveQueue;
  /** The editor is done with: closed, or its change handed on to be saved. */
  onDone: () => void;
  /** Fixtures: open on a step, with a search typed. */
  initialStep?: Step;
  initialQuery?: string;
  makeId?: () => string;
}

const SEARCH_DELAY_MS = 250;

function useDebounced(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    // An emptied search answers at once with the team, and forgets what was typed before it.
    if (value === '') {
      setSettled('');
      return;
    }
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return value === '' ? '' : settled;
}

const squash = (q: string) => q.trim().replace(/\s+/g, ' ');

function firstStep(target: LeaderEditTarget): Step {
  if (target.kind === 'cell') return { kind: 'pick' };
  if (target.kind === 'duty') {
    return {
      kind: 'manage',
      subject: subjectOf(target.occupant),
      status: target.occupant.status,
      at: placeOf(target.position, target.occurrence),
    };
  }
  return { kind: 'time', person: target.person };
}

/** The date a target is on. */
const dateOf = (target: LeaderEditTarget) => (target.kind === 'member-day' ? target.date : target.occurrence.date);

/**
 * What the picker and its actions do. One change at a time. A tapped person with nothing against them
 * goes straight to the save queue, which holds it so it can be undone; every other change is reviewed
 * first. The editor closes as soon as the change is handed on.
 */
export function useEditFlow({ target, services, online, saves = appSaves, onDone, initialStep, initialQuery = '', makeId = newRequestId }: UseEditFlowInput) {
  const team = target.team;
  const [step, setStep] = useState<Step>(() => initialStep ?? firstStep(target));
  const alive = useRef(true);
  /** The change has been handed on: a second tap on the closing sheet asks for nothing. */
  const handed = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const snapshot = useSaves(saves);
  /** Changes finished before the editor opened: its target already reads with them. */
  const [openedAt] = useState(() => saves.seq(team.groupId));
  // The queue is outside React: its snapshot moving is what makes these stale.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ops = useMemo(() => saves.opsFor(team.groupId, openedAt), [saves, team.groupId, openedAt, snapshot]);

  const commit = useCallback(
    (change: Change, id: string, override: boolean, hold: boolean) => {
      if (handed.current) return;
      handed.current = true;
      saves.add({ team, change, services, override, hold, after: hold ? undefined : sheetClosed(), id });
      onDone();
    },
    [saves, team, services, onDone],
  );
  // Read when an availability check answers, which may be renders later.
  const latest = useRef({ commit, online });
  latest.current = { commit, online };

  // ---- who can be assigned (Team grid cells) ----
  const cell = target.kind === 'cell' ? target : null;
  const [query, setQuery] = useState(initialQuery);
  const asked = useDebounced(squash(query), SEARCH_DELAY_MS);
  const key: PeopleKey | null = useMemo(
    () =>
      cell && {
        groupId: team.groupId,
        locationId: cell.position.locationId,
        scheduleId: cell.occurrence.scheduleId,
        date: cell.occurrence.date,
        query: asked,
      },
    [cell, team.groupId, asked],
  );
  const [read, setRead] = useState<{ entry: PeopleEntry | null; loading: boolean; failed: PeopleLoad['failed'] }>({
    entry: null,
    loading: true,
    failed: null,
  });
  const [nonce, setNonce] = useState(0);
  const picking = step.kind === 'pick';
  useEffect(() => {
    if (!key || !picking) return;
    const kept = saves.people.get(key);
    if (kept) {
      setRead({ entry: kept, loading: false, failed: null });
      if (saves.now() - kept.readAt < PEOPLE_FRESH_MS && nonce === 0) return;
    } else {
      // The team's names show at once, from another cell's list, while this one's marks are read.
      const names = borrowedPeople(saves.people.entries(), key);
      // Pending changes are marked against this cell's service, not the one the names were read for.
      const here = cell && names && { ...names, position: { locationId: key.locationId, name: cell.position.name }, occurrence: cell.occurrence };
      setRead((p) => ({ entry: here ? { ...key, result: here, readAt: 0 } : p.entry, loading: true, failed: null }));
    }
    let live = true;
    const fail = (refused: string | null) => {
      // A kept list that cannot be read again stays, unless Rock now refuses it.
      if (kept && !refused) return;
      saves.people.drop(key);
      if (live) setRead({ entry: null, loading: false, failed: { refused } });
    };
    const since = saves.seq(key.groupId);
    services.people({ ...key }).then(
      (answer) => {
        if (!answer.ok) {
          if (answer.kind === 'refused') console.error('[v3-roster-leader] refused', answer.call, answer.status, answer.error);
          fail(answer.kind === 'refused' ? answer.call : null);
          return;
        }
        const entry = saves.people.put(key, answer.data, since);
        if (live) setRead({ entry, loading: false, failed: null });
      },
      () => fail(null),
    );
    return () => {
      live = false;
    };
  }, [cell, key, picking, nonce, services, saves]);

  const people: PeopleLoad = useMemo(() => {
    const entry = read.entry && ((!read.loading && saves.people.get(read.entry)) || read.entry);
    return { result: entry ? markPeople(entry, saves.pendingMarks()) : null, loading: read.loading, failed: read.failed };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read, saves, snapshot]);

  // ---- the grid of the date, for Move and Member schedule's Assign ----
  const [grid, setGrid] = useState<GridLoad>({ status: 'idle' });
  const date = dateOf(target);
  const loadGrid = useCallback(() => {
    setGrid({ status: 'loading' });
    services.grid({ groupId: team.groupId, from: date, to: date }).then(
      (answer) => alive.current && setGrid(answer.ok ? { status: 'ready', grid: answer.data } : { status: 'error' }),
      () => alive.current && setGrid({ status: 'error' }),
    );
  }, [services, team.groupId, date]);
  useEffect(() => {
    if (target.kind !== 'cell') loadGrid();
    // Once per open: the editor is mounted fresh for each target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- steps ----
  const checkSeq = useRef(0);
  const toReview = useCallback(
    (change: Change, known?: Availability) => {
      const id = makeId();
      const seq = ++checkSeq.current;
      const mover = change.action === 'assign' ? change.person : change.action === 'move' ? change.subject : null;
      if (known || !mover || mover.personId === null || change.action === 'resend') {
        setStep({ kind: 'review', change, id, availability: known ?? FREE });
        return;
      }
      setStep({ kind: 'review', change, id, availability: 'checking' });
      const to = change.action === 'assign' || change.action === 'move' ? change.to : null;
      const personId = mover.personId;
      if (!to) return;
      const settle = (availability: Availability) => {
        if (!alive.current || checkSeq.current !== seq) return;
        // Nothing against an add: there is no "Assign?" to answer.
        if (change.action === 'assign' && latest.current.online && !availability.blocked && !availability.warnings.length) {
          latest.current.commit(change, id, false, true);
        } else setStep({ kind: 'review', change, id, availability });
      };
      // A read that fails leaves the check to the server, which refuses a blackout and asks again for a conflict.
      const asked = { groupId: team.groupId, locationId: to.locationId, scheduleId: to.scheduleId, date: to.date, query: mover.name };
      // The read runs alongside the writes: a removal that lands during it may not be in the answer.
      const leaving = saves.pendingMarks().filter((mark) => mark.type === 'remove');
      services.people(asked).then(
        (answer) => {
          if (!answer.ok) return settle(FREE);
          // Changes still on their way count as the picker counts them: a place being left does not warn.
          const result = markPeople({ ...asked, result: answer.data, readAt: 0 }, [...leaving, ...saves.pendingMarks()]);
          settle(availabilityOf(result, personId, change.action === 'move' ? change.subject.attendanceId : undefined));
        },
        () => settle(FREE),
      );
    },
    [makeId, services, team.groupId, saves],
  );

  const choosePerson = (candidate: PickerCandidate) => {
    if (!cell || candidate.blackout) return;
    const change: Change = {
      action: 'assign',
      person: { personId: candidate.personId, name: candidate.name, initials: candidate.initials, hasPhoto: candidate.hasPhoto, photoPlace: 'picker' },
      to: placeOf(cell.position, cell.occurrence),
      others: staying(occupants).length,
    };
    const availability = availabilityOf({ candidates: [candidate] }, candidate.personId);
    // Offline, or with a conflict, the leader is shown why first. Otherwise the name goes straight in.
    if (online && !availability.warnings.length) commit(change, makeId(), false, true);
    else toReview(change, availability);
  };

  const manage = (subject: Subject, status: AssignmentStatus) => {
    if (target.kind === 'member-day') return;
    setStep({
      kind: 'manage',
      subject,
      status,
      at: placeOf(target.position, target.occurrence),
    });
  };

  const chooseAction = (action: OccupantAction) => {
    if (step.kind !== 'manage') return;
    const { subject, status, at } = step;
    if (action === 'move') {
      if (grid.status === 'idle') loadGrid();
      setStep({ kind: 'move', subject, status, from: at });
      return;
    }
    toReview({ action, subject, at });
  };

  const chooseTime = (occurrence: GridOccurrence) => {
    if (step.kind === 'time') setStep({ kind: 'position', person: step.person, occurrence });
  };

  const chooseDestination = (destination: Destination) => {
    if (step.kind === 'move')
      toReview({
        action: 'move',
        subject: step.subject,
        from: step.from,
        to: destination.place,
      });
    else if (step.kind === 'position')
      toReview({
        action: 'assign',
        person: step.person,
        to: destination.place,
        others: destination.assigned,
      });
  };

  const confirm = () => {
    if (step.kind !== 'review' || step.availability === 'checking' || step.availability.blocked || !online) return;
    commit(step.change, step.id, step.availability.warnings.length > 0, false);
  };

  /** The people in the tapped cell, as it reads now: one still saving may have landed since it opened. */
  const occupants = useMemo(() => {
    if (!cell) return [];
    const slot = { scheduleId: cell.occurrence.scheduleId, locationId: cell.position.locationId, date: cell.occurrence.date };
    // The saving mark is the queue's to lay on: one the cell carried when it was opened may be over.
    const opened = cell.occupants.filter((o) => (savingOf(o) ? o.attendanceId > 0 : true)).map((o) => ({ ...o, saving: undefined }));
    const shown = applyToCell({ locationId: slot.locationId, occupants: opened, gap: false }, slot, ops).occupants;
    return shown;
  }, [cell, ops]);

  const occupied = staying(occupants).length;
  const { title, context } = useMemo(() => describe(step, target, occupied), [step, target, occupied]);

  return {
    groupId: team.groupId,
    step,
    title,
    context,
    online,
    occupants,
    query,
    setQuery,
    people,
    retryPeople: () => setNonce((n) => n + 1),
    grid,
    retryGrid: loadGrid,
    destinations: (): Destination[] => {
      if (grid.status !== 'ready') return [];
      const shown = applyOps(grid.grid, ops);
      if (step.kind === 'move') {
        return destinationsFor(shown, step.from.date, step.subject.personId, {
          except: {
            locationId: step.from.locationId,
            scheduleId: step.from.scheduleId,
          },
        });
      }
      if (step.kind === 'position')
        return destinationsFor(shown, step.occurrence.date, step.person.personId, { onlyScheduleId: step.occurrence.scheduleId });
      return [];
    },
    manage,
    chooseAction,
    choosePerson,
    chooseTime,
    chooseDestination,
    confirm,
    close: onDone,
    timeOptions: target.kind === 'member-day' ? target.occurrences : [],
  };
}

export type EditFlow = ReturnType<typeof useEditFlow>;

/** The sheet's title and the line under it for each step. */
function describe(step: Step, target: LeaderEditTarget, occupied: number): { title: string; context: string } {
  switch (step.kind) {
    case 'pick':
      return {
        title: occupied ? 'Add another person' : 'Assign someone',
        context: target.kind === 'member-day' ? dayLabel(target.date) : placeLine(placeOf(target.position, target.occurrence)),
      };
    case 'time':
      return {
        title: `Assign ${step.person.name}`,
        context: dayLabel(dateOf(target)),
      };
    case 'manage':
      return { title: step.subject.name, context: placeLine(step.at) };
    case 'move':
      return {
        title: `Move ${step.subject.name}`,
        context: placeLine(step.from),
      };
    case 'position':
      return {
        title: `Assign ${step.person.name}`,
        context: slotLine(step.occurrence),
      };
    case 'review':
      return {
        title:
          step.change.action === 'assign' && step.availability === 'checking'
            ? `Assign ${step.change.person.name}`
            : reviewTitle(step.change),
        context: changeContext(step.change),
      };
  }
}

const REVIEW_TITLES = {
  assign: 'Assign?',
  move: 'Move?',
  remove: 'Remove?',
  'mark-accepted': 'Mark accepted?',
  resend: 'Resend confirmation?',
} as const;
export const reviewTitle = (change: Change) => REVIEW_TITLES[change.action];

/** A move reads from where the person is now; everything else from where it lands. */
export function changeContext(change: Change): string {
  if (change.action === 'assign') return placeLine(change.to);
  if (change.action === 'move') return placeLine(change.from);
  return placeLine(change.at);
}