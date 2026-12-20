'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import type { MyAssignment } from '../model';
import type { ViewerInitial, ViewerLoaders, ViewerScope, ViewerTeam, ViewerView } from './types';
import { defaultTeam, landing, teamGroups, teamsOnCampus, windowEnd, windowLabel, windowStart } from './viewerModel';

export type ViewerGridState =
  | { status: 'loading' }
  | { status: 'ready'; grid: TeamGrid }
  | { status: 'error' };

export interface UseViewerRosterInput {
  /** Null until the scope is read, and for anyone who reads no team: then nothing shows. */
  scope: ViewerScope | null;
  loaders: ViewerLoaders | undefined;
  /** Campus-local today. */
  today: string;
  online: boolean;
  /** The person's home campus: the first campus shown to a volunteer whose teams span two. */
  homeCampus?: RunsheetCampusCode | null;
  /**
   * The person's own assignments, null while they are still being read. The Team grid waits for
   * them: it opens on the team of the next one.
   */
  assignments: MyAssignment[] | null;
  initial?: ViewerInitial;
}

const NO_TEAMS: ViewerTeam[] = [];

/**
 * State and reads of the viewer's Team grid: view, campus, team and window, and the grid each
 * window is drawn from. It reads and never writes: the only loader is the team grid read.
 */
export function useViewerRoster({ scope, loaders, today, online, homeCampus, assignments, initial = {} }: UseViewerRosterInput) {
  const active = Boolean(scope && loaders && scope.kind !== 'none' && scope.teams.length > 0);
  const [view, setView] = useState<ViewerView>(initial.view ?? 'mine');
  // The landing is decided from the assignments as first read: answering a decline never moves the team.
  const [seed, setSeed] = useState<MyAssignment[] | null>(null);
  if (seed === null && assignments !== null) setSeed(assignments);
  const allTeams = scope?.teams ?? NO_TEAMS;
  const land = useMemo(() => (scope && active && seed ? landing(scope, seed, today, homeCampus) : null), [scope, active, seed, today, homeCampus]);

  // Only a volunteer whose teams span campuses gets the campus menu. Staff read their own campus.
  const campusMenu = scope !== null && scope.kind !== 'staff' && scope.campuses.length > 1;
  const [chosenCampus, setChosenCampus] = useState<RunsheetCampusCode | null>(initial.campus ?? null);
  const fallbackCampus = scope && homeCampus && scope.campuses.includes(homeCampus) ? homeCampus : (scope?.campuses[0] ?? null);
  const campus = campusMenu ? (chosenCampus ?? land?.campus ?? fallbackCampus) : null;
  const teams = useMemo(() => teamsOnCampus(allTeams, campus), [allTeams, campus]);
  const [chosenGroup, setChosenGroup] = useState<number | null>(initial.groupId ?? null);
  const ready = active && (seed !== null || initial.groupId !== undefined);
  const team: ViewerTeam | null = ready
    ? (teams.find((t) => t.groupId === chosenGroup) ??
      teams.find((t) => t.groupId === land?.groupId) ??
      defaultTeam(teams))
    : null;

  const [offset, setOffset] = useState(initial.offset ?? 0);
  const from = windowStart(today, offset);
  const to = windowEnd(from);
  const [grids, setGrids] = useState<Record<string, ViewerGridState>>({});
  const requests = useRef<Record<string, number>>({});
  const key = team ? `${team.groupId}|${from}` : null;

  const loadGrid = useCallback(
    (groupId: number, start: string, end: string) => {
      const id = `${groupId}|${start}`;
      const request = (requests.current[id] ?? 0) + 1;
      requests.current[id] = request;
      setGrids((g) => ({ ...g, [id]: { status: 'loading' } }));
      const settle = (state: ViewerGridState) => {
        // A slower, older read never replaces a newer one.
        if (requests.current[id] === request) setGrids((g) => ({ ...g, [id]: state }));
      };
      if (!loaders) return;
      loaders.grid({ groupId, from: start, to: end }).then(
        (result) => settle(result.ok ? { status: 'ready', grid: result.data } : { status: 'error' }),
        () => settle({ status: 'error' }),
      );
    },
    [loaders],
  );

  useEffect(() => {
    if (active && team && key && view === 'team' && !grids[key]) loadGrid(team.groupId, from, to);
  }, [active, team, key, view, grids, from, to, loadGrid]);

  const gridState: ViewerGridState | null = key ? (grids[key] ?? { status: 'loading' }) : null;

  return {
    active,
    ready,
    view,
    setView,
    kind: scope?.kind ?? 'none',
    /** The signed-in person, so their own entries read "You". */
    personId: scope?.personId ?? 0,
    campusMenu,
    campuses: scope?.campuses ?? [],
    campus,
    setCampus: (next: RunsheetCampusCode) => {
      if (next === campus) return;
      setChosenCampus(next);
      setChosenGroup(null);
    },
    teams,
    team,
    teamGroups: teamGroups(teams, scope?.kind === 'staff'),
    setTeam: (id: number) => setChosenGroup(id),
    online,
    from,
    to,
    label: windowLabel(from),
    away: offset !== 0,
    prev: () => setOffset((o) => o - 1),
    next: () => setOffset((o) => o + 1),
    /** Campus-local today, which splits past services from the rest. */
    todayDate: today,
    goToday: () => setOffset(0),
    gridState,
    grid: gridState?.status === 'ready' ? gridState.grid : null,
    retry: () => team && loadGrid(team.groupId, from, to),
  };
}

export type ViewerRoster = ReturnType<typeof useViewerRoster>;
