'use client';

import { XMarkIcon } from '@heroicons/react/24/outline';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { LeaderReadResult } from '@/lib/v3/roster/leader/leaderTypes';
import { needsResponseCount, type RosterCount } from '@/lib/v3/roster/rosterModel';
import type { ViewerScope } from '@/lib/v3/roster/viewer/viewerTypes';
import { PageHeader } from '@/v3/shell/PageHeader';
import { useShell } from '@/v3/shell/ShellContext';
import { Button, cx, MiniLoading, PanelRightIcon, Streamed, useSettled, VisuallyHidden, type Streamable } from '@/v3/ui';
import { CampusMenu } from '@/v3/ui/campus-menu';
import { AssignmentSheets, useAssignmentActions, type SheetState } from './AssignmentSheets';
import { AssignmentTip, SwipeScope, useAssignmentSwiping } from './AssignmentTip';
import { calendarStartsHidden, saveCalendarHidden } from './calendarPreference';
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
import { myRosterRsvpHref } from '@/lib/v3/bridge/rsvpLink';
import { RsvpCheckInLink } from '@/v3/bridge/RsvpCheckInLink';
import { useRsvpLink } from '@/v3/bridge/RsvpLinkContext';
import { appSaves } from './leader/saves/appSaves';
import type { SaveQueue } from './leader/saves/saveQueue';
import { SaveStatus } from './leader/saves/SaveStatus';
import { useRosterParam } from './leader/rosterParam';
import type { LeaderInitial, LeaderLoaders, LeaderScope, OnLeaderEdit } from './leader/types';
import { useLeaderRoster } from './leader/useLeaderRoster';
import { AssignmentItem, OfflineReason } from './parts';
import { useAssignmentResponses, type RespondFn } from './useAssignmentResponses';
import { useOnline } from './useOnline';
import type { PhotoSrc, ViewerInitial, ViewerLoaders } from './viewer/types';
import { useViewerRoster } from './viewer/useViewerRoster';
import { ViewerOfflineStrip, ViewerTabs, ViewerWorkspace } from './viewer/ViewerViews';

export type RosterData = { state: 'ready'; assignments: MyAssignment[] } | { state: 'error' };

/** The leader views: who leads which teams (a read that may still be in flight) and the reads they make. */
export interface RosterLeaderProps {
  scope: Streamable<LeaderReadResult<LeaderScope> | null>;
  loaders: LeaderLoaders;
  /** The picker's hook point. Without it the leader views are read-only. */
  onEdit?: OnLeaderEdit;
  /** Changes on their way to Rock. The app's one queue unless a fixture or test brings its own. */
  saves?: SaveQueue;
  /** When the page was read: a refresh reads the grid again behind what is shown. */
  version?: string;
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

/** The read-only Team grid: who may read which teams (a read that may still be in flight) and the one read it makes. */
export interface RosterViewerProps {
  scope: Streamable<LeaderReadResult<ViewerScope> | null>;
  loaders: ViewerLoaders;
  /** The person's home campus, shown first to a volunteer whose teams span two campuses. */
  homeCampus?: RunsheetCampusCode | null;
  /** Fixtures: start in a given view and state. */
  initial?: ViewerInitial;
  /** Fixtures: the Team grid's campus-local today when it differs from My roster's. Defaults to `today`. */
  today?: string;
  /** Fixtures: where a person's picture comes from. Defaults to the signed-in photo route. */
  photoSrc?: PhotoSrc;
}

export interface RosterScreenProps {
  /** viewerStamp of the request that read this. */
  stamp?: string | null;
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
  /** Whose roster this is and when it was read: the Roster badge then follows it (issue 654). */
  counted?: Pick<RosterCount, 'personId' | 'readAt'>;
  /** This person hid the calendar on this device; read from the cookie on the server, so the first paint is right. */
  calendarHidden?: boolean;
  /** Fixtures: pin online or offline. */
  online?: boolean;
  /** Team leaders get My roster, Team grid and Member schedule. */
  leader?: RosterLeaderProps;
  /** Everyone else who reads a team gets My roster and a read-only Team grid. Leaders never use it. */
  viewer?: RosterViewerProps;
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

/**
 * A streamed value once it has resolved, or null before the first one has (or if it failed). A newer
 * one still in flight leaves the last in place, so a page refresh never takes the views down, unless it was read
 * with other access (`stamp`).
 */
function useResolved<T>(value: Streamable<T> | undefined, stamp?: string | null): T | null {
  const [resolved, setResolved] = useState<{ is: T | null; stamp?: string | null }>(() => ({ is: value instanceof Promise || value === undefined ? null : value, stamp }));
  useEffect(() => {
    let live = true;
    Promise.resolve(value).then(
      (v) => live && setResolved({ is: v ?? null, stamp }),
      () => live && setResolved({ is: null, stamp }),
    );
    return () => {
      live = false;
    };
  }, [value, stamp]);
  return resolved.stamp === stamp ? resolved.is : null;
}

export function RosterScreen(props: RosterScreenProps) {
  const online = useOnline(props.online);
  const scope = useResolved(props.leader?.scope, props.stamp);
  const leaderSettled = useSettled(props.leader?.scope ?? null);
  const viewerScope = useResolved(props.viewer?.scope, props.stamp);
  const viewerSettled = useSettled(props.viewer?.scope ?? null);
  const mine = useResolved(props.data, props.stamp);
  const leader = useLeaderRoster({
    scope: scope?.ok ? scope.data : null,
    loaders: props.leader?.loaders,
    today: props.leader?.today ?? props.today,
    online,
    homeCampus: props.leader?.homeCampus,
    onEdit: props.leader?.onEdit,
    initial: props.leader?.initial,
    saves: props.leader?.saves,
    version: props.leader?.version,
  });
  const lead = leader.active;
  // A leader keeps the leader views. Anyone else who reads a team gets the read-only Team grid, once the leader read has settled.
  const viewer = useViewerRoster({
    scope: !lead && leaderSettled && viewerScope?.ok ? viewerScope.data : null,
    loaders: props.viewer?.loaders,
    today: props.viewer?.today ?? props.today,
    online,
    homeCampus: props.viewer?.homeCampus,
    assignments: mine === null ? null : mine.state === 'ready' ? mine.assignments : [],
    initial: props.viewer?.initial,
  });
  // The hook gets no scope while a leader is active, so it is only ever active for someone else.
  const viewing = viewer.active;
  // Issue 358: the tab, team, date and person are in the address, so Back returns to the previous tab.
  useRosterParam(leader);
  const teamView = lead ? leader.view !== 'mine' : viewing && viewer.view === 'team';
  // /roster?view=team waits for who the person is, so My roster never flashes before the Team grid.
  const opensTeam = (props.leader?.initial?.view ?? props.viewer?.initial?.view) === 'team';
  const holding = opensTeam && !(leaderSettled && (lead || viewerSettled));
  const campusAction =
    // Every leader sees the campus switch next to the avatar, as on every stamped phone render (A10).
    lead && leader.campus ? (
      <CampusMenu campuses={leader.campuses} value={leader.campus} onChange={leader.setCampus} names={CAMPUS_NAMES} />
    ) : viewing && viewer.campusMenu && viewer.campus ? (
      <CampusMenu campuses={viewer.campuses} value={viewer.campus} onChange={viewer.setCampus} names={CAMPUS_NAMES} />
    ) : null;
  const personId = props.counted?.personId;
  const [calendarHidden, setCalendarHidden] = useState(() => calendarStartsHidden(personId, props.calendarHidden ?? false));
  // Beside the read-only grid the calendar shows only with assignments to mark on it, so only then is there one to hide.
  const calendarBeside =
    mine?.state !== 'error' &&
    (!teamView || lead || (mine !== null && campusAssignments(mine.assignments, viewer.campus, viewer.campuses).length > 0));
  const calendarToggle = calendarBeside ? (
    <CalendarToggle
      hidden={calendarHidden}
      besideTeam={teamView}
      onToggle={() => {
        saveCalendarHidden(personId, !calendarHidden);
        setCalendarHidden(!calendarHidden);
      }}
    />
  ) : null;
  const board = lead ? (
    <LeaderWorkspace leader={leader} />
  ) : (
    <ViewerWorkspace viewer={viewer} photoSrc={props.viewer?.photoSrc} />
  );
  const workspace = <TeamSplit workspace={board} aside={null} calendarHidden={calendarHidden} />;
  const team: TeamViews | null = lead
    ? { views: leader, board, leads: true, calendarNeedsAssignments: false }
    : viewing
      ? { views: viewer, board, leads: false, calendarNeedsAssignments: true }
      : null;
  const Strip = viewing && viewer.view === 'team' ? ViewerOfflineStrip : OfflineStrip;
  return (
    <>
      {online ? null : <Strip loadedAt={props.loadedAt} />}
      {props.leader ? <SaveStatus saves={props.leader.saves ?? appSaves} gridShown={lead && leader.view === 'team'} online={online} /> : null}
      <PageHeader title="Roster" sub={lead || viewing ? undefined : ROSTER_SUB} actions={<>{campusAction}{calendarToggle}</>} />
      <div className={cx('v3-page', (lead || viewing) && 'v3-roster-lead')}>
        {lead ? <LeaderTabs view={leader.view} onView={leader.setView} /> : viewing ? <ViewerTabs view={viewer.view} onView={viewer.setView} /> : null}
        {holding ? (
          <MiniLoading label="Loading your roster" rows={6} />
        ) : (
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
                <RosterBody {...props} assignments={data.assignments} offline={!online} team={team} calendarHidden={calendarHidden} />
              )
            }
          </Streamed>
        )}
      </div>
    </>
  );
}

/** The views the person's own roster sits beside: a leader's three or a viewer's two. */
interface TeamViews {
  views: {
    view: string;
    campus: RunsheetCampusCode | null;
    campuses: RunsheetCampusCode[];
    setView: (view: 'mine') => void;
  };
  /** The Team grid (or Member schedule), without the calendar beside it. */
  board: ReactNode;
  /** The person leads these teams. */
  leads: boolean;
  /** Viewers get the calendar beside the grid only when they have assignments to mark on it. */
  calendarNeedsAssignments: boolean;
}

/**
 * Hides the calendar to the right and brings it back: the service page's panel toggle (its icon and look), last in
 * the page bar, so it stays in one place in both states. The stylesheet shows it only where there is a right
 * column: from 900 on My roster, from 1180 beside the team views.
 */
function CalendarToggle({ hidden, besideTeam, onToggle }: { hidden: boolean; besideTeam: boolean; onToggle: () => void }) {
  const name = hidden ? 'Show calendar' : 'Hide calendar';
  return (
    <button type="button" className="v3-cal-tog" data-team={besideTeam || undefined} aria-pressed={!hidden} aria-label={name} title={name} onClick={onToggle}>
      <PanelRightIcon className="v3-ic" />
    </button>
  );
}

/** At 1180 and up the personal calendar stays beside the team and member views, unless it is hidden. */
function TeamSplit({ workspace, aside, calendarHidden }: { workspace: ReactNode; aside: ReactNode; calendarHidden: boolean }) {
  return (
    <div className="v3-lr-layout" data-calendar={calendarHidden ? 'hidden' : undefined}>
      {workspace}
      {aside ? (
        <aside className="v3-lr-cal" aria-label="My roster">
          <h2>My roster</h2>
          {aside}
        </aside>
      ) : null}
    </div>
  );
}

/**
 * Keeps the Roster badge at what this screen shows. An answer on its way to Rock no longer counts; one that
 * failed counts again.
 */
function useReportCount(assignments: MyAssignment[], ui: Record<number, ResponseUi>, counted: RosterScreenProps['counted']) {
  const report = useShell()?.rosterCount?.report;
  const count = needsResponseCount(assignments.filter((a) => ui[a.attendanceId]?.phase !== 'sending'), new Date());
  const personId = counted?.personId;
  const readAt = counted?.readAt;
  const reported = useRef<string>(undefined);
  useEffect(() => {
    if (!report || personId === undefined || readAt === undefined) return;
    // The same read with another number: this person has just answered here, which is newer than any read.
    report({ personId, count, readAt }, reported.current === readAt);
    reported.current = readAt;
  }, [report, personId, readAt, count]);
}

function RosterBody({
  today,
  assignments: initial,
  respond,
  months,
  offline,
  initial: start = {},
  team,
  counted,
  calendarHidden = false,
}: Omit<RosterScreenProps, 'leader' | 'viewer'> & { assignments: MyAssignment[]; offline: boolean; team: TeamViews | null }) {
  const responses = useAssignmentResponses(initial, respond, start.ui, start.toast);
  const actions = useAssignmentActions(responses, start.sheet ?? null);
  const { ui } = responses;
  useReportCount(responses.assignments, ui, counted);
  // Someone with teams on several campuses sees the chosen campus's assignments.
  const views = team?.views ?? null;
  const assignments = views ? campusAssignments(responses.assignments, views.campus, views.campuses) : responses.assignments;
  const [filter, setFilter] = useState<RosterFilter>(start.filter ?? { status: 'all', day: null });
  const [campus, setCampus] = useState(views?.campus ?? null);
  const teamCampus = views?.campus ?? null;
  if (teamCampus !== campus) {
    setCampus(teamCampus);
    // Switching campus clears the personal filters too; the scope landing after the roster does not.
    if (campus !== null && teamCampus !== null) setFilter({ status: 'all', day: null });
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
  // runsheet#455: team leaders only, beside the first month heading.
  const rsvpLink = useRsvpLink();
  const rsvpHref = rsvpLink && !offline && team?.leads && views?.campus ? myRosterRsvpHref(list, views.campus, rsvpLink) : null;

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
    agenda = groupByMonth(list).map((group, index) => {
      const heading = <h2 className="v3-group-h">{monthLabel(group.month)}</h2>;
      return (
        <section key={group.month} aria-label={monthLabel(group.month)}>
          {rsvpHref && index === 0 ? (
            <div className="v3-group-row">
              {heading}
              <RsvpCheckInLink href={rsvpHref} className="v3-door-group" />
            </div>
          ) : (
            heading
          )}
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
      );
    });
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
          if (day && views && views.view !== 'mine') views.setView('mine');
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

  if (team && team.views.view !== 'mine') {
    return (
      <>
        <TeamSplit workspace={team.board} aside={team.calendarNeedsAssignments && assignments.length === 0 ? null : calendar} calendarHidden={calendarHidden} />
        <AssignmentSheets responses={responses} actions={actions} offline={offline} />
      </>
    );
  }

  return (
    <SwipeScope host={swiping.host}>
      <div className="v3-roster" data-calendar={calendarHidden ? 'hidden' : undefined}>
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