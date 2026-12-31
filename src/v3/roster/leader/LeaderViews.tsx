'use client';

import {
  CheckCircleIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  ArrowPathIcon,
  ClockIcon,
  EllipsisHorizontalIcon,
  NoSymbolIcon,
  PencilSquareIcon,
  PlusIcon,
  XCircleIcon,
} from '@heroicons/react/24/outline';
import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { AssignmentStatus } from '@/lib/v3/roster/rosterModel';
import type { GridCell, GridOccupant, GridOccurrence, GridPosition, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import { Button, cx, Tag, VisuallyHidden, type Tone } from '@/v3/ui';
import { setUpLabel } from '@/lib/v3/roster/setUpTimes';
import { startLabel } from '../model';
import {
  cellAt,
  cellName,
  columnNote,
  dateOption,
  dayLabel,
  declinedLast,
  dutyNameStart,
  gapNote,
  isMuted,
  LEADER_STATUS,
  memberDuties,
  readsOpen,
  timeLabel,
  type DateGroup,
} from './leaderModel';
import { TeamDayLabel, useTeamDayRsvp } from '@/v3/bridge/teamDay';
import { TeamFace } from './photos';
import { cellId, isLeaving, savingOf } from './saves/gridOps';
import type { LeaderView } from './types';
import type { LeaderRoster } from './useLeaderRoster';

const VIEWS: [LeaderView, string][] = [
  ['mine', 'My roster'],
  ['team', 'Team grid'],
  ['member', 'Member schedule'],
];

/** My roster, Team grid and Member schedule: sibling views inside Roster, for leaders only. */
export function LeaderTabs({ view, onView }: { view: LeaderView; onView: (view: LeaderView) => void }) {
  return (
    <div className="v3-lr-tabs" role="group" aria-label="Roster views">
      {VIEWS.map(([id, label]) => (
        <button key={id} type="button" aria-pressed={view === id} onClick={() => onView(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}

const STATUS_TONE: Record<AssignmentStatus, Tone> = { confirmed: 'ok', 'needs-response': 'warn', declined: 'quiet' };
const STATUS_ICON = { confirmed: CheckCircleIcon, 'needs-response': ClockIcon, declined: XCircleIcon } as const;

/** Accepted, Pending or Declined: an icon and a word for each person. */
export function LeaderStatus({ status }: { status: AssignmentStatus }) {
  const Icon = STATUS_ICON[status];
  return (
    <Tag tone={STATUS_TONE[status]} icon={<Icon aria-hidden="true" className="v3-ic-s" />}>
      {LEADER_STATUS[status]}
    </Tag>
  );
}

/** In the status tag's place while Rock has not answered. `leaving`: they are being removed or moved out of here. */
export function SavingTag({ leaving = false }: { leaving?: boolean }) {
  return (
    <Tag tone="quiet" icon={<ArrowPathIcon aria-hidden="true" className="v3-ic-s v3-lr-spin" />}>
      {leaving ? 'Saving · leaving' : 'Saving'}
    </Tag>
  );
}

const EntryStatus = ({ occupant }: { occupant: GridOccupant }) =>
  savingOf(occupant) ? <SavingTag leaving={isLeaving(occupant)} /> : <LeaderStatus status={occupant.status} />;

/**
 * Takes a held add back before it is sent. When it goes (used, or the hold ends) while focused,
 * focus moves to the cell's or day's own control rather than being lost.
 */
function UndoButton({ label, onUndo }: { label: string; onUndo: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const button = ref.current;
    return () => {
      if (!button || document.activeElement !== button) return;
      button.closest('.v3-lr-slot, .v3-lr-day')?.querySelector<HTMLElement>('button:not(.v3-lr-undo)')?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <button ref={ref} type="button" className="v3-btn v3-lr-undo" aria-label={label} onClick={onUndo}>
      Undo
    </button>
  );
}

const Pencil = () => <PencilSquareIcon aria-hidden="true" className="v3-lr-pencil" />;

/** The team and member views: the compact filter row, the member picker and the board. */
export function LeaderWorkspace({ leader }: { leader: LeaderRoster }) {
  const L = leader;
  const state = L.gridState;
  const loaded = state?.status === 'ready';
  const upcoming = loaded && L.options.length > 0;
  let board: ReactNode;
  if (!state || state.status === 'loading') board = <BoardLoading />;
  else if (state.status === 'error') {
    board = (
      <div className="v3-lr-state">
        <p className="v3-lr-state-t">{state.refused ? 'Rock refused this roster' : 'Couldn’t load this roster'}</p>
        {state.refused ? <p>Rock did not allow {state.refused.call}. Nothing is shown rather than an empty roster.</p> : null}
        <Button onClick={L.retry}>Try again</Button>
      </div>
    );
  } else if (L.groups.length === 0) {
    board = (
      <div className="v3-lr-state">
        <p className="v3-lr-state-t">No upcoming services</p>
        <p>Services will appear when scheduled in Rock.</p>
      </div>
    );
  } else if (L.view === 'team') board = <TeamGridBoard leader={L} grid={state.grid} />;
  else board = <MemberBoard leader={L} grid={state.grid} />;

  return (
    <div className="v3-lr">
      <div className="v3-lr-filters">
        <select
          aria-label="Team"
          className="v3-inp v3-lr-team"
          value={L.team?.groupId ?? ''}
          onChange={(e) => L.setTeam(Number(e.target.value))}
        >
          {L.teams.map((t) => (
            <option key={t.groupId} value={t.groupId}>
              {t.name}
            </option>
          ))}
        </select>
        {upcoming ? (
          <select aria-label="Date" className="v3-inp v3-lr-date" value={L.start ?? ''} onChange={(e) => L.setStart(e.target.value)}>
              {L.options.map((d) => (
                <option key={d} value={d}>
                  {dateOption(d)}
                </option>
              ))}
          </select>
        ) : null}
        {/* Past stays on offer when only history is left, e.g. between seasons. */}
        {loaded ? (
          <button type="button" className="v3-btn v3-lr-past" aria-expanded={L.past} onClick={L.togglePast}>
            Past
            {L.past ? <ChevronUpIcon aria-hidden="true" className="v3-ic-s" /> : <ChevronDownIcon aria-hidden="true" className="v3-ic-s" />}
          </button>
        ) : null}
        {upcoming && L.canEdit ? (
          <Button
            variant={L.edit ? 'primary' : 'outline'}
            className="v3-lr-edit"
            aria-pressed={L.edit}
            disabled={!L.online}
            onClick={L.toggleEdit}
          >
            {L.edit ? 'Done' : 'Edit'}
          </Button>
        ) : null}
      </div>
      {loaded && L.view === 'member' ? (
        <div className="v3-lr-options">
          {L.team && L.person ? <TeamFace groupId={L.team.groupId} person={L.person} /> : null}
          <select
            aria-label="Member schedule"
            className="v3-inp v3-lr-who"
            value={L.person?.personId ?? ''}
            onChange={(e) => L.setPerson(Number(e.target.value))}
          >
            {L.roster.map((p) => (
              <option key={p.personId} value={p.personId}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <section className="v3-lr-board" aria-label={L.view === 'team' ? 'Team grid' : 'Member schedule'}>
        {board}
      </section>
      {state?.status === 'ready' && state.grid.unsupportedSchedules.length ? (
        <p className="v3-lr-note">
          Not listed here: {state.grid.unsupportedSchedules.map((s) => setUpLabel(s) ?? s.service).join(', ')}. Rock repeats{' '}
          {state.grid.unsupportedSchedules.length === 1 ? 'it' : 'them'} monthly or yearly, which this roster cannot show yet.
        </p>
      ) : null}
    </div>
  );
}

function BoardLoading() {
  return (
    <div role="status" aria-label="Loading roster" className="v3-lr-sk">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="v3-lr-sk-row" aria-hidden="true">
          <i />
          <span>
            <b />
            <b />
          </span>
        </div>
      ))}
    </div>
  );
}

interface Column {
  group: DateGroup;
  occurrence: GridOccurrence;
  first: boolean;
}

/** "Documentation/Maintenance": a slash is a place a long name may wrap, so it never has to break inside a word. */
export function breakAtSlashes(name: string): ReactNode {
  return name.split('/').map((part, i) => (i === 0 ? part : [<wbr key={i} />, '/' + part]));
}

/** One row per position, one column per service grouped under its date. Only the matrix scrolls sideways. */
function TeamGridBoard({ leader: L, grid }: { leader: LeaderRoster; grid: TeamGrid }) {
  const columns: Column[] = L.groups.flatMap((group) => group.occurrences.map((occurrence, i) => ({ group, occurrence, first: i === 0 })));
  const rsvp = useTeamDayRsvp(grid.occurrences, L.team?.campus ?? null, L.online);
  return (
    <div className="v3-lr-table" tabIndex={0} role="region" aria-label="Team by date and service time">
      <table>
        <colgroup>
          <col />
        </colgroup>
        {L.groups.map((g) => (
          <colgroup key={g.date} span={g.occurrences.length} />
        ))}
        <thead>
          <tr>
            <th scope="col" rowSpan={2}>
              Position
            </th>
            {L.groups.map((g) => (
              <th key={g.date} scope="colgroup" colSpan={g.occurrences.length} className={cx('v3-lr-group', g.past && 'v3-lr-old')}>
                <TeamDayLabel label={dayLabel(g.date)} href={rsvp?.date === g.date ? rsvp.href : undefined} />
              </th>
            ))}
          </tr>
          <tr>
            {columns.map(({ group, occurrence, first }) => (
              <th key={occurrence.key} scope="col" className={cx('v3-lr-time', first && 'v3-lr-start', group.past && 'v3-lr-old')}>
                {timeLabel(occurrence)}
                <span title={columnNote(occurrence, group.past ? 'Past' : gapNote(occurrence.gapCount))}>
                  {columnNote(occurrence, group.past ? 'Past' : gapNote(occurrence.gapCount))}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.positions.map((position) => (
            <tr key={position.locationId}>
              <th scope="row">{breakAtSlashes(position.name)}</th>
              {columns.map(({ group, occurrence, first }) => (
                <td key={occurrence.key} className={cx(first && 'v3-lr-start', group.past && 'v3-lr-old')}>
                  <GridCellView leader={L} position={position} occurrence={occurrence} cell={cellAt(occurrence, position.locationId)} past={group.past} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GridCellView({
  leader: L,
  position,
  occurrence,
  cell,
  past,
}: {
  leader: LeaderRoster;
  position: GridPosition;
  occurrence: GridOccurrence;
  cell: GridCell | null;
  past: boolean;
}) {
  if (!cell) {
    return (
      <div className="v3-lr-cell v3-lr-none">
        <span aria-hidden="true">–</span>
        <VisuallyHidden>Not rostered at this service</VisuallyHidden>
      </div>
    );
  }
  const active = !past && L.editable;
  const open = active && L.edit ? '+ Assign' : 'Open';
  // A place whose only people declined still reads as open, with them muted under it.
  const body = cell.occupants.length ? (
    <>
      {!past && readsOpen(cell) ? <span className="v3-lr-open">{open}</span> : null}
      {declinedLast(cell.occupants).map((o) => (
        <span key={o.attendanceId} className={cx('v3-lr-entry', isMuted(o) && 'v3-declined')}>
          <span className="v3-named">
            <TeamFace groupId={L.team!.groupId} person={o} />
            <span className={cx(isLeaving(o) && 'v3-lr-leaving')}>{o.name}</span>
          </span>
          <EntryStatus occupant={o} />
        </span>
      ))}
    </>
  ) : (
    open
  );
  const className = cx('v3-lr-cell', !past && cell.gap && 'v3-lr-gap');
  const held = past ? [] : cell.occupants.filter((o) => savingOf(o)?.undo);
  const control = active ? (
    <button
      type="button"
      className={className}
      aria-label={cellName(position, occurrence, cell)}
      onClick={(e) => L.openCell(occurrence, position, cell, e.currentTarget)}
    >
      {body}
      <Pencil />
    </button>
  ) : (
    // Out of the tab order, but focusable: a dismissed failure hands focus to its cell, even offline.
    <div className={className} tabIndex={-1}>
      {body}
    </div>
  );
  // The wrapper stays whether or not anything is held, so the cell keeps its element and its focus.
  return (
    <div className="v3-lr-slot" data-cell={cellId(L.team!.groupId, { locationId: position.locationId, scheduleId: occurrence.scheduleId, date: occurrence.date })}>
      {control}
      {held.map((o) => (
        <UndoButton
          key={o.attendanceId}
          label={`Undo adding ${o.name} to ${position.name}, ${dayLabel(occurrence.date)}, ${timeLabel(occurrence)}`}
          onUndo={() => L.undo(savingOf(o)!.key)}
        />
      ))}
    </div>
  );
}

/** One member across the weeks: duties grouped by date, a Not scheduled line or one blackout line. */
function MemberBoard({ leader: L, grid }: { leader: LeaderRoster; grid: TeamGrid }) {
  const person = L.person;
  const headId = useId();
  if (!person) {
    return (
      <div className="v3-lr-state">
        <p className="v3-lr-state-t">No one to show</p>
        <p>Team members and scheduled guests appear here.</p>
      </div>
    );
  }
  return (
    <>
      {L.peopleFailed ? (
        <div className="v3-lr-state" role="alert">
          <p className="v3-lr-state-t">Couldn’t check members and blackouts</p>
          <p>Days may show as free when they are not.</p>
          <Button onClick={L.retry}>Try again</Button>
        </div>
      ) : null}
      {L.groups.map((g, i) => {
        const duties = memberDuties(grid, person.personId, g.date);
        const blackout = !g.past && L.isBlackedOut(g.date);
        const can = !g.past && L.editable && !blackout;
        const label = dayLabel(g.date);
        return (
          <div key={g.date} className={cx('v3-lr-day', g.past && 'v3-lr-old')} role="group" aria-labelledby={`${headId}-${i}`}>
            <div className="v3-lr-head">
              <h2 id={`${headId}-${i}`}>{label}</h2>
              {can ? (
                <button
                  type="button"
                  className="v3-btn v3-lr-fill"
                  aria-label={`Assign ${person.name} on ${label}`}
                  onClick={(e) => L.openDay(g, e.currentTarget)}
                >
                  <PlusIcon aria-hidden="true" className="v3-ic" />
                  Assign
                </button>
              ) : null}
            </div>
            {duties.map(({ occurrence, position, occupant }) => {
              const saving = savingOf(occupant);
              const line = cx('v3-lr-line', isMuted(occupant) && 'v3-declined');
              const content = (
                <>
                  <span className="v3-lr-duty">
                    <strong className={cx(isLeaving(occupant) && 'v3-lr-leaving')}>{position.name}</strong>
                    <small>{[setUpLabel(occurrence) ?? occurrence.service, startLabel(occurrence)].filter(Boolean).join(' · ')}</small>
                  </span>
                  <EntryStatus occupant={occupant} />
                  {saving?.undo ? (
                    <UndoButton
                      label={`Undo adding ${person.name} to ${position.name}, ${label}, ${timeLabel(occurrence)}`}
                      onUndo={() => L.undo(saving.key)}
                    />
                  ) : null}
                  {can && !saving ? L.edit ? <EllipsisHorizontalIcon aria-hidden="true" className="v3-ic" /> : <Pencil /> : null}
                </>
              );
              // Nothing to manage until Rock answers.
              return can && !saving ? (
                <button
                  key={occupant.attendanceId}
                  type="button"
                  className={line}
                  aria-label={`${dutyNameStart(position, occurrence)}${LEADER_STATUS[occupant.status]}. Manage ${person.name}`}
                  onClick={(e) => L.openDuty(occurrence, position, occupant, e.currentTarget)}
                >
                  {content}
                </button>
              ) : (
                <div key={occupant.attendanceId} className={line}>
                  {content}
                </div>
              );
            })}
            {blackout ? (
              <div className="v3-lr-line v3-lr-blackout">
                <NoSymbolIcon aria-hidden="true" className="v3-ic" />
                Blackout · Unavailable all day
              </div>
            ) : duties.length === 0 ? (
              <p className="v3-lr-free">Not scheduled</p>
            ) : null}
          </div>
        );
      })}
    </>
  );
}