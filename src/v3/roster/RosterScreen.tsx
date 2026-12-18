'use client';

import { XMarkIcon } from '@heroicons/react/24/outline';
import { useEffect, useId, useState, type ReactNode } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { LeaderReadResult } from '@/lib/v3/roster/leader/leaderTypes';
import { PageHeader } from '@/v3/shell/PageHeader';
import { Button, cx, MiniLoading, Streamed, VisuallyHidden, type Streamable } from '@/v3/ui';
import { CampusMenu } from '@/v3/ui/campus-menu';
import { AssignmentSheets, useAssignmentActions, type SheetState } from './AssignmentSheets';
import { AssignmentTip, SwipeScope, useAssignmentSwiping } from './AssignmentTip';
import { LoadError } from './LoadError';
import {
  addMonths,
  CAMPUS_NAMES,
  filterRoster,
  groupByMonth,
  isFiltered,
  isStatusFilter,
  monthLabel,
  monthOf,
  shortDate,
  type MyAssignment,
  type ResponseUi,
  type RosterFilter,
} from './model';
import { MonthGrid } from './MonthGrid';
import { OfflineStrip } from './OfflineStrip';
import { campusAssignments } from './leader/leaderModel';
import { LeaderTabs, LeaderWorkspace } from './leader/LeaderViews';
import type { LeaderInitial, LeaderLoaders, LeaderScope, OnLeaderEdit } from './leader/types';
import { useLeaderRoster, type LeaderRoster } from './leader/useLeaderRoster';
import { AssignmentItem, OfflineReason } from './parts';
import { useAssignmentResponses, type RespondFn } from './useAssignmentResponses';
import { useOnline } from './useOnline';

export type RosterData = { state: 'ready'; assignments: MyAssignment[] } | { state: 'error' };

/** The leader views: who leads which teams (a read that may still be in flight) and the reads they make. */
export interface RosterLeaderProps {
  scope: Streamable<LeaderReadResult<LeaderScope> | null>;
  loaders: LeaderLoaders;
  /** The picker's hook point. Without it the leader views are read-only. */
  onEdit?: OnLeaderEdit;
  /** The person's home campus, shown first when they lead teams there. */
  homeCampus?: RunsheetCampusCode | null;
  /** Fixtures: start in a given view and state. */
  initial?: LeaderInitial;
  /**
   * Fixtures: the leader views' campus-local today when it differs from My roster's, so the stamped
   * renders can show a Sunday as Past while My roster still marks it Today. Defaults to `today`.
   */
  today?: string;
}

export interface RosterScreenProps {
  /** Campus-local today, `YYYY-MM-DD`. */
  today: string;
  /** The roster, or the read still in flight: the page bar shows at once and the body streams in. */
  data: Streamable<RosterData>;
  respond: RespondFn;
  /** Months the grid may show, `YYYY-MM`; defaults to today's month and the next twelve. */
  months?: { first: string; last: string };
  /** When the data was read, e.g. "9:46 AM", for the offline strip. */
  loadedAt?: string;
  onReload?: () => void;
  /** Fixtures: pin online or offline. */
  online?: boolean;
  /** Team leaders get My roster, Team grid and Member schedule. Everyone else sees My roster alone. */
  leader?: RosterLeaderProps;
  /** Fixtures: start in a given state. */
  initial?: {
    filter?: RosterFilter;
    month?: string;
    sheet?: SheetState;
    ui?: Record<number, ResponseUi>;
    /** Fixtures: draw these rows part way through a swipe (px, right is positive). */
    pose?: Record<number, number>;
    /** Fixtures: show the first-use tip line, or hide it, and never play the real hint. */
    tip?: boolean;
    /** Fixtures: the confirmation toast. */
    toast?: string;
  };
}

export const ROSTER_SUB = 'Your Rock roster assignments';

/** A streamed value once it has resolved, or null while it is in flight or if it failed. */
function useResolved<T>(value: Streamable<T> | undefined): T | null {
  const [resolved, setResolved] = useState<{ from: Streamable<T> | undefined; value: T | null }>(() => ({
    from: value,
    value: value instanceof Promise || value === undefined ? null : value,
  }));
  useEffect(() => {
    let live = true;
    Promise.resolve(value).then(
      (v) => live && setResolved({ from: value, value: v ?? null }),
      () => live && setResolved({ from: value, value: null }),
    );
    return () => {
      live = false;
    };
  }, [value]);
  return resolved.from === value ? resolved.value : null;
}

export function RosterScreen(props: RosterScreenProps) {
  const online = useOnline(props.online);
  const scope = useResolved(props.leader?.scope);
  const leader = useLeaderRoster({
    scope: scope?.ok ? scope.data : null,
    loaders: props.leader?.loaders,
    today: props.leader?.today ?? props.today,
    online,
    homeCampus: props.leader?.homeCampus,
    onEdit: props.leader?.onEdit,
    initial: props.leader?.initial,
  });
  const lead = leader.active;
  const teamView = lead && leader.view !== 'mine';
  const campusAction =
    // Every leader sees the campus switch next to the avatar, as on every stamped phone render (A10).
    lead && leader.campus ? (
      <CampusMenu campuses={leader.campuses} value={leader.campus} onChange={leader.setCampus} names={CAMPUS_NAMES} />
    ) : null;
  const workspace = <LeaderSplit leader={leader} aside={null} />;
  return (
    <>
      {online ? null : <OfflineStrip loadedAt={props.loadedAt} />}
      <PageHeader title="Roster" sub={lead ? undefined : ROSTER_SUB} actions={campusAction} />
      <div className={cx('v3-page', lead && 'v3-roster-lead')}>
        {lead ? <LeaderTabs view={leader.view} onView={leader.setView} /> : null}
        <Streamed value={props.data} fallback={teamView ? workspace : <MiniLoading label="Loading your roster" rows={6} />}>
          {(data) =>
            data.state === 'error' ? (
              teamView ? (
                workspace
              ) : (
                <div className="v3-asg-sec">
                  <LoadError what="Your roster" onRetry={props.onReload} />
                </div>
              )
            ) : (
              <RosterBody {...props} assignments={data.assignments} offline={!online} leader={lead ? leader : null} />
            )
          }
        </Streamed>
      </div>
    </>
  );
}

/** At 1180 and up the personal calendar stays beside the team and member views. */
function LeaderSplit({ leader, aside }: { leader: LeaderRoster; aside: ReactNode }) {
  return (
    <div className="v3-lr-layout">
      <LeaderWorkspace leader={leader} />
      {aside ? (
        <aside className="v3-lr-cal" aria-label="My roster">
          <h2>My roster</h2>
          {aside}
        </aside>
      ) : null}
    </div>
  );
}

function RosterBody({
  today,
  assignments: initial,
  respond,
  months,
  offline,
  initial: start = {},
  leader,
}: Omit<RosterScreenProps, 'leader'> & { assignments: MyAssignment[]; offline: boolean; leader: LeaderRoster | null }) {
  const responses = useAssignmentResponses(initial, respond, start.ui, start.toast);
  const actions = useAssignmentActions(responses, start.sheet ?? null);
  const { ui } = responses;
  // A leader with teams on several campuses sees the chosen campus's assignments.
  const assignments = leader ? campusAssignments(responses.assignments, leader.campus, leader.campuses) : responses.assignments;
  const [filter, setFilter] = useState<RosterFilter>(start.filter ?? { status: 'all', day: null });
  const [campus, setCampus] = useState(leader?.campus ?? null);
  const leaderCampus = leader?.campus ?? null;
  if (leaderCampus !== campus) {
    setCampus(leaderCampus);
    // Switching campus clears the personal filters too; the scope landing after the roster does not.
    if (campus !== null && leaderCampus !== null) setFilter({ status: 'all', day: null });
  }
  const first = months?.first ?? monthOf(today);
  const last = months?.last ?? addMonths(first, 12);
  const [month, setMonth] = useState(start.month ?? (filter.day ? monthOf(filter.day) : first));
  const offlineId = useId();
  const selectId = useId();

  const filteredIds = new Set(filterRoster(assignments, filter, today).map((a) => a.attendanceId));
  const list = assignments.filter((a) => filteredIds.has(a.attendanceId) || ui[a.attendanceId]?.phase === 'failed');
  const swiping = useAssignmentSwiping(responses, {
    hasEligible: list.some((a) => a.status === 'needs-response' && ui[a.attendanceId]?.phase !== 'sending'),
    overlayOpen: actions.sheet !== null,
    poses: start.pose,
    fixedTip: start.tip,
  });
  const needsCount = filterRoster(assignments, { status: 'needs-response', day: null }, today).length;
  const clear = () => setFilter({ status: 'all', day: null });

  let agenda;
  if (assignments.length === 0) {
    agenda = (
      <div className="v3-empty">
        <p className="v3-empty-t">No roster assignments yet.</p>
        <p>When a team leader schedules you in Rock, the assignment shows here. You can accept or decline it from this page.</p>
      </div>
    );
  } else if (list.length === 0 && isFiltered(filter)) {
    agenda = (
      <div className="v3-empty">
        <p className="v3-empty-t">No assignments match this filter.</p>
        <Button onClick={clear}>Show all assignments</Button>
      </div>
    );
  } else if (list.length === 0) {
    agenda = (
      <div className="v3-empty">
        <p className="v3-empty-t">No upcoming assignments.</p>
        <p>When a team leader schedules you in Rock, the assignment shows here.</p>
      </div>
    );
  } else {
    agenda = groupByMonth(list).map((group) => (
      <section key={group.month} aria-label={monthLabel(group.month)}>
        <h2 className="v3-group-h">{monthLabel(group.month)}</h2>
        <ul className="v3-rows v3-asg-rows">
          {group.items.map((a) => (
            <AssignmentItem
              key={a.attendanceId}
              assignment={a}
              announceFailure={false}
              today={today}
              ui={ui[a.attendanceId]}
              offlineReasonId={offline ? offlineId : undefined}
              onOpen={actions.openDetail}
              onAccept={actions.accept}
              onDecline={(id) => actions.askDecline(id)}
              onRetry={actions.retry}
            />
          ))}
        </ul>
      </section>
    ));
  }

  const calendar = (
    <div className="v3-roster-cal">
      <MonthGrid
        month={month}
        today={today}
        assignments={assignments}
        selected={filter.day}
        onSelect={(day) => {
          setFilter((f) => ({ ...f, day }));
          // A marked day beside the team views opens My roster filtered to it.
          if (day && leader && leader.view !== 'mine') leader.setView('mine');
        }}
        onMonth={(delta) => {
          const next = addMonths(month, delta);
          setMonth(next);
          // A tapped day in another month would filter the list with nothing pressed in view.
          setFilter((f) => (f.day && monthOf(f.day) !== next ? { ...f, day: null } : f));
        }}
        canPrev={month > first}
        canNext={month < last}
      />
    </div>
  );

  if (leader && leader.view !== 'mine') {
    return (
      <>
        <LeaderSplit leader={leader} aside={calendar} />
        <AssignmentSheets responses={responses} actions={actions} offline={offline} />
      </>
    );
  }

  return (
    <SwipeScope host={swiping.host}>
      <div className="v3-roster">
        <div className="v3-roster-side">
          {calendar}
          <div className="v3-filterbar">
            <label htmlFor={selectId} className="v3-vh">
              Show
            </label>
            <select
              id={selectId}
              className="v3-inp v3-filter-select"
              value={filter.status}
              onChange={(event) => {
                const status = event.target.value;
                if (isStatusFilter(status)) setFilter((f) => ({ ...f, status }));
              }}
            >
              <option value="all">All assignments</option>
              <option value="needs-response">Needs response ({needsCount})</option>
              <option value="confirmed">Confirmed</option>
              <option value="declined">Declined</option>
            </select>
            {filter.day ? (
              <Button
                icon={<XMarkIcon aria-hidden="true" className="v3-ic-s" />}
                className="v3-day-chip"
                onClick={() => setFilter((f) => ({ ...f, day: null }))}
              >
                {shortDate(filter.day)}
                <VisuallyHidden>, clear day</VisuallyHidden>
              </Button>
            ) : null}
          </div>
        </div>
        <div className="v3-roster-main">
          {offline ? <OfflineReason id={offlineId} className="v3-asg-sec" /> : null}
          <AssignmentTip hint={swiping.hint} />
          {agenda}
          <p className="v3-asg-small v3-asg-foot">
            Rock is the roster. Team leaders see your response there. To swap or change a role, talk to your team leader.
          </p>
        </div>
        <AssignmentSheets responses={responses} actions={actions} offline={offline} />
      </div>
    </SwipeScope>
  );
}
