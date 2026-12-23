'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { GridCell, GridOccupant, GridOccurrence, GridPosition, PickerResult, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import {
  anchorFor,
  blackedOut,
  campusTeams,
  dateGroups,
  gridWindow,
  rosterPeople,
  serviceDates,
  shownDates,
  startDate,
  startOptions,
  teamMembers,
  type DateGroup,
  type RosterPerson,
} from './leaderModel';
import { appSaves } from './saves/appSaves';
import { applyOps } from './saves/gridOps';
import type { SaveQueue } from './saves/saveQueue';
import { useSaves } from './saves/SaveStatus';
import type { LeaderInitial, LeaderLoaders, LeaderScope, LeaderTeam, LeaderView, OnLeaderEdit } from './types';

export type GridState =
  | { status: 'loading' }
  | { status: 'ready'; grid: TeamGrid }
  | { status: 'error'; refused: { call: string } | null };

type PeopleState = { status: 'loading' } | { status: 'ready'; result: PickerResult } | { status: 'error' };

export interface UseLeaderRosterInput {
  /** Null until the scope is read, and for anyone who leads no team: then nothing shows. */
  scope: LeaderScope | null;
  loaders: LeaderLoaders | undefined;
  /** Campus-local today. */
  today: string;
  online: boolean;
  /** The person's home campus: the first campus shown when they lead there. */
  homeCampus?: RunsheetCampusCode | null;
  onEdit?: OnLeaderEdit;
  initial?: LeaderInitial;
  /** Changes on their way to Rock, laid over every grid read here. */
  saves?: SaveQueue;
  /** When the page was read. A later one means the grid is due again. */
  version?: string;
}

/** A grid as read, with how many of the team's changes had finished when the read started. */
type ReadState = Exclude<GridState, { status: 'ready' }> | { status: 'ready'; grid: TeamGrid; since: number };

const peopleKey = (groupId: number, date: string, query: string) => `${groupId}|${date}|${query}`;

function firstCampus(scope: LeaderScope | null, home: RunsheetCampusCode | null | undefined): RunsheetCampusCode | null {
  if (!scope) return null;
  if (home && scope.campuses.includes(home)) return home;
  return scope.campuses[0] ?? null;
}

const NO_TEAMS: LeaderTeam[] = [];

/**
 * State and reads of the leader views: campus, team, start date, Past, Edit and member, and the
 * team grid each view draws from. It lives above the views, so switching between My roster, Team
 * grid and Member schedule keeps the team, date and grid already read.
 */
export function useLeaderRoster({ scope, loaders, today, online, homeCampus, onEdit, initial = {}, saves = appSaves, version }: UseLeaderRosterInput) {
  const snapshot = useSaves(saves);
  const active = Boolean(scope && loaders && scope.isLeader && scope.teams.length > 0);
  const span = useMemo(() => gridWindow(today), [today]);
  const [view, setView] = useState<LeaderView>(initial.view ?? 'mine');
  // Campus and team default from the scope once it is read; a choice overrides them.
  const [chosenCampus, setChosenCampus] = useState<RunsheetCampusCode | null>(initial.campus ?? null);
  const campus = chosenCampus ?? firstCampus(scope, homeCampus);
  const allTeams = scope?.teams ?? NO_TEAMS;
  const teams = useMemo(() => campusTeams(allTeams, campus), [allTeams, campus]);
  const [chosenGroup, setChosenGroup] = useState<number | null>(initial.groupId ?? null);
  const groupId = teams.find((t) => t.groupId === chosenGroup)?.groupId ?? teams[0]?.groupId ?? null;
  const [chosenStart, setChosenStart] = useState<string | null>(initial.start ?? null);
  const [past, setPast] = useState(initial.past ?? false);
  const [edit, setEdit] = useState(initial.edit ?? false);
  const [chosenPerson, setChosenPerson] = useState<number | null>(initial.personId ?? null);
  const [grids, setGrids] = useState<Record<number, ReadState>>({});
  const [people, setPeople] = useState<Record<string, PeopleState>>({});
  const requests = useRef<Record<number, number>>({});
  /** The page version each team's grid was last asked for under. */
  const askedUnder = useRef<Record<number, string | undefined>>({});
  const asked = useRef(new Set<string>());
  const peopleRequests = useRef<Record<string, number>>({});

  const team: LeaderTeam | null = teams.find((t) => t.groupId === groupId) ?? null;

  /**
   * Reads a team's grid. One already on screen stays there while it is read again, and a read that
   * a save finished after is older than what is shown, so it is dropped.
   */
  const loadGrid = useCallback(
    (id: number) => {
      const request = (requests.current[id] ?? 0) + 1;
      requests.current[id] = request;
      askedUnder.current[id] = version;
      const since = saves.seq(id);
      setGrids((g) => (g[id]?.status === 'ready' ? g : { ...g, [id]: { status: 'loading' } }));
      const settle = (state: ReadState) => {
        // A slower, older read never replaces a newer one.
        if (requests.current[id] !== request) return;
        const finishedSince = saves.seq(id) !== since;
        setGrids((g) => {
          if (g[id]?.status !== 'ready') return { ...g, [id]: state };
          if (state.status === 'ready') return finishedSince ? g : { ...g, [id]: state };
          // A failed read leaves the roster up; a refusal does not.
          return state.status === 'error' && state.refused ? { ...g, [id]: state } : g;
        });
      };
      if (!loaders) return;
      loaders.grid({ groupId: id, ...span }).then(
        (result) =>
          settle(
            result.ok
              ? { status: 'ready', grid: result.data, since }
              : { status: 'error', refused: result.kind === 'refused' ? { call: result.call } : null },
          ),
        () => settle({ status: 'error', refused: null }),
      );
    },
    [loaders, span, saves, version],
  );

  useEffect(() => {
    if (!active || groupId === null || view === 'mine') return;
    if (!grids[groupId] || askedUnder.current[groupId] !== version) loadGrid(groupId);
  }, [active, groupId, view, grids, version, loadGrid]);

  // Leaving a team, by its picker, the campus switch or Back, sends what was held for it.
  const shownGroup = useRef(groupId);
  useEffect(() => {
    if (shownGroup.current !== null && shownGroup.current !== groupId) saves.endHolds();
    shownGroup.current = groupId;
  }, [groupId, saves]);

  const read = groupId === null ? null : (grids[groupId] ?? { status: 'loading' as const });
  const grid = useMemo(
    () => (read?.status === 'ready' ? applyOps(read.grid, saves.opsFor(read.grid.team.groupId, read.since)) : null),
    // The queue's snapshot moves whenever what it lays over a grid changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [read?.status === 'ready' ? read.grid : null, saves, snapshot],
  );
  const gridState: GridState | null = read === null ? null : read.status === 'ready' ? { status: 'ready', grid: grid as TeamGrid } : read;

  const dates = useMemo(() => (grid ? serviceDates(grid) : []), [grid]);
  const options = useMemo(() => startOptions(dates, today), [dates, today]);
  const start = startDate(options, chosenStart);
  const groups: DateGroup[] = useMemo(
    () => (grid ? dateGroups(grid, shownDates(dates, today, start, past)) : []),
    [grid, dates, today, start, past],
  );

  // Member schedule: team members and blackouts come from the picker read, one per shown date.
  const requestPeople = useCallback(
    (key: string, input: { groupId: number; locationId: number; scheduleId: number; date: string; query: string }) => {
      if (!loaders?.people || asked.current.has(key)) return;
      asked.current.add(key);
      const request = (peopleRequests.current[key] ?? 0) + 1;
      peopleRequests.current[key] = request;
      setPeople((p) => ({ ...p, [key]: { status: 'loading' } }));
      const settle = (state: PeopleState) => {
        // A read from before a reload never replaces a newer one.
        if (peopleRequests.current[key] !== request) return;
        // A failed read is asked again the next time the view needs it.
        if (state.status === 'error') asked.current.delete(key);
        setPeople((p) => ({ ...p, [key]: state }));
      };
      loaders.people(input).then(
        (result) => settle(result.ok ? { status: 'ready', result: result.data } : { status: 'error' }),
        () => settle({ status: 'error' }),
      );
    },
    [loaders],
  );

  // Team members come from the first upcoming date that has a rostered position to anchor the read on.
  const membersDate = grid ? (options.find((d) => anchorFor(grid, d) !== null) ?? null) : null;
  const membersKey = groupId !== null && membersDate ? peopleKey(groupId, membersDate, '') : null;
  const membersState = membersKey ? people[membersKey] : undefined;
  const members = useMemo(
    () => (membersState?.status === 'ready' ? teamMembers(membersState.result) : []),
    [membersState],
  );
  const roster: RosterPerson[] = useMemo(() => rosterPeople(grid, members), [grid, members]);
  const person = roster.find((p) => p.personId === chosenPerson) ?? roster[0] ?? null;
  const isMember = person !== null && members.some((m) => m.personId === person.personId);

  useEffect(() => {
    if (view !== 'member' || !grid || groupId === null || !membersKey || !membersDate) return;
    const anchor = anchorFor(grid, membersDate);
    if (anchor) requestPeople(membersKey, { groupId, ...anchor, date: membersDate, query: '' });
  }, [view, grid, groupId, membersKey, membersDate, requestPeople]);

  const blackoutQuery = person && !isMember ? person.name : '';
  const membersSettled = !loaders?.people || !membersKey || (membersState !== undefined && membersState.status !== 'loading');
  useEffect(() => {
    if (view !== 'member' || !grid || groupId === null || !person || !membersSettled) return;
    for (const g of groups) {
      if (g.past) continue;
      const anchor = anchorFor(grid, g.date);
      if (anchor) requestPeople(peopleKey(groupId, g.date, blackoutQuery), { groupId, ...anchor, date: g.date, query: blackoutQuery });
    }
  }, [view, grid, groupId, person, membersSettled, groups, blackoutQuery, requestPeople]);

  // A failed members or blackout read is said, with Try again, rather than shown as a free day.
  const peopleFailed =
    membersState?.status === 'error' ||
    (person !== null &&
      groupId !== null &&
      groups.some((g) => !g.past && people[peopleKey(groupId, g.date, blackoutQuery)]?.status === 'error'));

  const isBlackedOut = (date: string): boolean => {
    if (!person || groupId === null) return false;
    const state = people[peopleKey(groupId, date, blackoutQuery)];
    return state?.status === 'ready' && blackedOut(state.result, person.personId);
  };

  /** Re-reads the team grid and drops its people reads, so members and blackouts are read afresh. */
  const reload = useCallback(() => {
    if (groupId === null) return;
    const prefix = `${groupId}|`;
    for (const key of Object.keys(peopleRequests.current)) {
      if (!key.startsWith(prefix)) continue;
      asked.current.delete(key);
      peopleRequests.current[key] += 1;
    }
    setPeople((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !k.startsWith(prefix))));
    loadGrid(groupId);
  }, [groupId, loadGrid]);

  const resetTeam = () => {
    setChosenStart(null);
    setPast(false);
    setEdit(false);
    setChosenPerson(null);
  };

  const editable = Boolean(onEdit) && online;
  const fire = (target: Parameters<OnLeaderEdit>[0], origin: HTMLElement | null) => {
    if (editable && onEdit) onEdit(target, { origin, reload });
  };

  return {
    active,
    view,
    setView: (next: LeaderView) => {
      setView(next);
      if (next === 'mine') setEdit(false);
    },
    campuses: scope?.campuses ?? [],
    campus,
    setCampus: (next: RunsheetCampusCode) => {
      if (next === campus) return;
      setChosenCampus(next);
      setChosenGroup(null);
      resetTeam();
    },
    teams,
    team,
    setTeam: (id: number) => {
      setChosenGroup(id);
      resetTeam();
    },
    gridState,
    grid,
    retry: reload,
    reload,
    undo: (key: number) => saves.undo(key),
    options,
    start,
    setStart: (date: string) => {
      setChosenStart(date);
      setPast(false);
    },
    past,
    togglePast: () => setPast((p) => !p),
    /** Edit cues show only where editing is possible: a picker is wired and the device is online. */
    edit: edit && editable,
    editable,
    /** A picker is wired, whatever the connection: offline keeps Edit, disabled. */
    canEdit: Boolean(onEdit),
    online,
    toggleEdit: () => setEdit((e) => !e),
    groups,
    roster,
    person,
    setPerson: (id: number) => setChosenPerson(id),
    isBlackedOut,
    peopleFailed,
    openCell: (occurrence: GridOccurrence, position: GridPosition, cell: GridCell, origin: HTMLElement | null) =>
      team && fire({ kind: 'cell', team, occurrence, position, occupants: cell.occupants }, origin),
    openDuty: (occurrence: GridOccurrence, position: GridPosition, occupant: GridOccupant, origin: HTMLElement | null) =>
      team && fire({ kind: 'duty', team, occurrence, position, occupant }, origin),
    openDay: (group: DateGroup, origin: HTMLElement | null) =>
      team && person && fire({ kind: 'member-day', team, date: group.date, person, occurrences: group.occurrences }, origin),
  };
}

export type LeaderRoster = ReturnType<typeof useLeaderRoster>;