'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GridOccurrence, PickerCandidate, PickerResult, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import type { LeaderWriteData, LeaderWriteFailure, LeaderWriteResult } from '@/lib/v3/roster/leader/write/writeTypes';
import type { AssignmentStatus } from '@/lib/v3/roster/rosterModel';
import type { LeaderEditTarget } from '../types';
import {
  availabilityOf,
  destinationsFor,
  FREE,
  LOST_ANSWER,
  newRequestId,
  outcomeOf,
  placeLine,
  placeOf,
  savedMessage,
  slotLine,
  subjectOf,
  type Availability,
  type Outcome,
} from './editModel';
import type { Change, Destination, LeaderEditServices, OccupantAction, Person, Place, Subject } from './editTypes';
import { dayLabel } from '../leaderModel';

type Failed = Exclude<Outcome, { kind: 'conflict' }>;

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
    }
  | { kind: 'saving'; change: Change; id: string; override: boolean }
  | {
      kind: 'failed';
      change: Change;
      id: string;
      override: boolean;
      outcome: Failed;
    };

export type GridLoad = { status: 'idle' | 'loading' | 'error' } | { status: 'ready'; grid: TeamGrid };

export interface PeopleLoad {
  /** The last read that landed. Kept on screen while the next one loads. */
  result: PickerResult | null;
  loading: boolean;
  failed: { refused: string | null } | null;
}

export interface EditDone {
  /** The roster changed, or may have: both views read it again. */
  reload: boolean;
  /** What to tell the leader after a confirmed change. */
  message?: string;
}

export interface UseEditFlowInput {
  target: LeaderEditTarget;
  services: LeaderEditServices;
  online: boolean;
  onDone: (done: EditDone) => void;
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
 * What the picker and its actions do. One change at a time: choose, review, then send once. The roster
 * on screen is never touched here: a confirmed change closes the editor and the views read Rock again.
 */
export function useEditFlow({ target, services, online, onDone, initialStep, initialQuery = '', makeId = newRequestId }: UseEditFlowInput) {
  const team = target.team;
  const [step, setStep] = useState<Step>(() => initialStep ?? firstStep(target));
  const inflight = useRef(false);
  /** Something may have been saved in Rock, so closing reads the roster again. */
  const applied = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // ---- who can be assigned (Team grid cells) ----
  const cell = target.kind === 'cell' ? target : null;
  const [query, setQuery] = useState(initialQuery);
  const asked = useDebounced(squash(query), SEARCH_DELAY_MS);
  const [people, setPeople] = useState<PeopleLoad>({
    result: null,
    loading: true,
    failed: null,
  });
  const [nonce, setNonce] = useState(0);
  const picking = step.kind === 'pick';
  useEffect(() => {
    if (!cell || !picking) return;
    let live = true;
    setPeople((p) => ({ ...p, loading: true, failed: null }));
    const { occurrence, position } = cell;
    services
      .people({
        groupId: team.groupId,
        locationId: position.locationId,
        scheduleId: occurrence.scheduleId,
        date: occurrence.date,
        query: asked,
      })
      .then(
        (read) => {
          if (!read.ok && read.kind === 'refused') console.error('[v3-roster-leader] refused', read.call, read.status, read.error);
          if (live)
            setPeople(
              read.ok
                ? { result: read.data, loading: false, failed: null }
                : { result: null, loading: false, failed: { refused: read.kind === 'refused' ? read.call : null } },
            );
        },
        () =>
          live &&
          setPeople({
            result: null,
            loading: false,
            failed: { refused: null },
          }),
      );
    return () => {
      live = false;
    };
  }, [cell, picking, asked, nonce, services, team.groupId]);

  // ---- the grid of the date, for Move and Member schedule's Assign ----
  const [grid, setGrid] = useState<GridLoad>({ status: 'idle' });
  const date = dateOf(target);
  const loadGrid = useCallback(() => {
    setGrid({ status: 'loading' });
    services.grid({ groupId: team.groupId, from: date, to: date }).then(
      (read) => alive.current && setGrid(read.ok ? { status: 'ready', grid: read.data } : { status: 'error' }),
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
        if (alive.current && checkSeq.current === seq) setStep({ kind: 'review', change, id, availability });
      };
      // A read that fails leaves the check to the server, which refuses a blackout and asks again for a conflict.
      services
        .people({
          groupId: team.groupId,
          locationId: to.locationId,
          scheduleId: to.scheduleId,
          date: to.date,
          query: mover.name,
        })
        .then(
          (read) =>
            settle(
              read.ok ? availabilityOf(read.data, personId, change.action === 'move' ? change.subject.attendanceId : undefined) : FREE,
            ),
          () => settle(FREE),
        );
    },
    [makeId, services, team.groupId],
  );

  const choosePerson = (candidate: PickerCandidate) => {
    if (!cell || candidate.blackout) return;
    const to = placeOf(cell.position, cell.occurrence);
    toReview(
      {
        action: 'assign',
        person: { personId: candidate.personId, name: candidate.name },
        to,
        others: cell.occupants.length,
      },
      availabilityOf({ candidates: [candidate] }, candidate.personId),
    );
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

  // ---- writing ----
  const run = (change: Change, id: string, override: boolean): Promise<LeaderWriteResult<LeaderWriteData>> => {
    const base = { clientRequestId: id, groupId: team.groupId };
    const ov = override ? { overrideConflicts: true } : {};
    switch (change.action) {
      case 'assign':
        return services.assign({
          ...base,
          locationId: change.to.locationId,
          scheduleId: change.to.scheduleId,
          date: change.to.date,
          personId: change.person.personId,
          ...ov,
        });
      case 'move':
        return services.move({
          ...base,
          attendanceId: change.subject.attendanceId,
          date: change.from.date,
          toLocationId: change.to.locationId,
          toScheduleId: change.to.scheduleId,
          ...ov,
        });
      case 'resend':
        return services.resend({
          ...base,
          attendanceId: change.subject.attendanceId,
          ...ov,
        });
      case 'mark-accepted':
        return services.markAccepted({
          ...base,
          attendanceId: change.subject.attendanceId,
          ...ov,
        });
      case 'remove':
        return services.remove({
          ...base,
          attendanceId: change.subject.attendanceId,
        });
    }
  };

  const land = (change: Change, id: string, override: boolean, failure: LeaderWriteFailure) => {
    // The words shown to the leader stay plain; the call and status stay here for whoever reads the logs.
    if (failure.kind === 'refused') console.error('[v3-roster-leader] refused', failure.call, failure.status, failure.error);
    const outcome = outcomeOf(failure);
    if (outcome.kind === 'conflict') {
      // A fresh id: the override changes what is asked.
      setStep({
        kind: 'review',
        change,
        id: makeId(),
        availability: { warnings: outcome.lines, blocked: null },
      });
      return;
    }
    // Anything that may have reached Rock means the views must read it again, whichever way the leader leaves.
    if (outcome.kind === 'stale' || outcome.kind === 'unsent' || (outcome.kind === 'retry' && outcome.maybeApplied)) applied.current = true;
    setStep({ kind: 'failed', change, id, override, outcome });
  };

  const send = async (change: Change, id: string, override: boolean) => {
    // One request at a time: a second tap on a saving button does nothing.
    if (inflight.current || !online) return;
    inflight.current = true;
    setStep({ kind: 'saving', change, id, override });
    try {
      const result = await run(change, id, override);
      if (!alive.current) return;
      if (result.ok) onDone({ reload: true, message: savedMessage(change) });
      else land(change, id, override, result);
    } catch {
      // No answer came back, so the change may have been saved: it is asked again under the same id.
      if (alive.current) {
        applied.current = true;
        setStep({ kind: 'failed', change, id, override, outcome: LOST_ANSWER });
      }
    } finally {
      inflight.current = false;
    }
  };

  const confirm = () => {
    if (step.kind !== 'review' || step.availability === 'checking' || step.availability.blocked) return;
    void send(step.change, step.id, step.availability.warnings.length > 0);
  };

  /** Ask again after a refusal: the same id, so a write that did land is never made twice. */
  const retry = () => {
    if (step.kind === 'failed' && step.outcome.kind === 'retry') void send(step.change, step.id, step.override);
  };

  /** The change applied but Rock did not send its confirmation request: ask Rock to send it. */
  const resendUnsent = () => {
    if (step.kind !== 'failed' || step.outcome.kind !== 'unsent') return;
    const { change, outcome } = step;
    const subject: Subject =
      change.action === 'assign'
        ? {
            attendanceId: outcome.attendanceId ?? 0,
            personId: change.person.personId,
            name: change.person.name,
          }
        : {
            ...change.subject,
            attendanceId: outcome.attendanceId ?? change.subject.attendanceId,
          };
    const at = change.action === 'assign' || change.action === 'move' ? change.to : change.at;
    void send({ action: 'resend', subject, at }, makeId(), false);
  };

  const busy = step.kind === 'saving';
  const close = () => {
    if (inflight.current) return;
    onDone({ reload: applied.current });
  };

  const { title, context } = useMemo(() => describe(step, target), [step, target]);

  return {
    step,
    title,
    context,
    busy,
    online,
    occupants: cell?.occupants ?? [],
    query,
    setQuery,
    people,
    retryPeople: () => setNonce((n) => n + 1),
    grid,
    retryGrid: loadGrid,
    destinations: (): Destination[] => {
      if (grid.status !== 'ready') return [];
      if (step.kind === 'move') {
        return destinationsFor(grid.grid, step.from.date, step.subject.personId, {
          except: {
            locationId: step.from.locationId,
            scheduleId: step.from.scheduleId,
          },
        });
      }
      if (step.kind === 'position')
        return destinationsFor(grid.grid, step.occurrence.date, step.person.personId, { onlyScheduleId: step.occurrence.scheduleId });
      return [];
    },
    manage,
    chooseAction,
    choosePerson,
    chooseTime,
    chooseDestination,
    confirm,
    retry,
    resendUnsent,
    close,
    timeOptions: target.kind === 'member-day' ? target.occurrences : [],
  };
}

export type EditFlow = ReturnType<typeof useEditFlow>;

/** The sheet's title and the line under it for each step. */
function describe(step: Step, target: LeaderEditTarget): { title: string; context: string } {
  switch (step.kind) {
    case 'pick':
      return {
        title: target.kind === 'cell' && target.occupants.length ? 'Add another person' : 'Assign someone',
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
        title: reviewTitle(step.change),
        context: changeContext(step.change),
      };
    case 'saving':
      return { title: 'Saving to Rock…', context: changeContext(step.change) };
    case 'failed':
      return {
        title: step.outcome.kind === 'unsent' ? 'Saved, not confirmed' : step.outcome.title,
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
