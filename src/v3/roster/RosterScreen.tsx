'use client';

import { XMarkIcon } from '@heroicons/react/24/outline';
import { useId, useState } from 'react';
import { PageHeader } from '@/v3/shell/PageHeader';
import { Button, MiniLoading, Streamed, VisuallyHidden, type Streamable } from '@/v3/ui';
import { AssignmentSheets, useAssignmentActions, type SheetState } from './AssignmentSheets';
import { AssignmentTip, SwipeScope, useAssignmentSwiping } from './AssignmentTip';
import { LoadError } from './LoadError';
import {
  addMonths,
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
import { AssignmentItem, OfflineReason } from './parts';
import { useAssignmentResponses, type RespondFn } from './useAssignmentResponses';
import { useOnline } from './useOnline';

export type RosterData = { state: 'ready'; assignments: MyAssignment[] } | { state: 'error' };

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

export function RosterScreen(props: RosterScreenProps) {
  const online = useOnline(props.online);
  return (
    <>
      {online ? null : <OfflineStrip loadedAt={props.loadedAt} />}
      <PageHeader title="Roster" sub={ROSTER_SUB} />
      <div className="v3-page">
        <Streamed value={props.data} fallback={<MiniLoading label="Loading your roster" rows={6} />}>
          {(data) =>
            data.state === 'error' ? (
              <div className="v3-asg-sec">
                <LoadError what="Your roster" onRetry={props.onReload} />
              </div>
            ) : (
              <RosterBody {...props} assignments={data.assignments} offline={!online} />
            )
          }
        </Streamed>
      </div>
    </>
  );
}

function RosterBody({
  today,
  assignments: initial,
  respond,
  months,
  offline,
  initial: start = {},
}: RosterScreenProps & { assignments: MyAssignment[]; offline: boolean }) {
  const responses = useAssignmentResponses(initial, respond, start.ui, start.toast);
  const actions = useAssignmentActions(responses, start.sheet ?? null);
  const { assignments, ui } = responses;
  const [filter, setFilter] = useState<RosterFilter>(start.filter ?? { status: 'all', day: null });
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

  return (
    <SwipeScope host={swiping.host}>
      <div className="v3-roster">
        <div className="v3-roster-side">
          <div className="v3-roster-cal">
            <MonthGrid
              month={month}
              today={today}
              assignments={assignments}
              selected={filter.day}
              onSelect={(day) => setFilter((f) => ({ ...f, day }))}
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
