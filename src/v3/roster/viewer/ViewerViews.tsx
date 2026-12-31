'use client';

import { ChevronLeftIcon, ChevronRightIcon, EyeIcon, SignalSlashIcon } from '@heroicons/react/24/outline';
import { useState } from 'react';
import type { GridOccupant, GridOccurrence, GridPosition, TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';
import { viewerPhotoPath } from '@/lib/v3/roster/viewer/viewerRules';
import { Button, cx, IconButton, VisuallyHidden } from '@/v3/ui';
import { setUpLabel } from '@/lib/v3/roster/setUpTimes';
import { cellAt, columnNote, dayLabel, dateGroups, declinedLast, serviceDates, timeLabel } from '../leader/leaderModel';
import { LeaderStatus } from '../leader/LeaderViews';
import { TeamDayLabel, useTeamDayRsvp } from '@/v3/bridge/teamDay';
import type { PhotoSrc, ViewerView } from './types';
import { emptyWindowNote, isYou, openNote } from './viewerModel';
import type { ViewerRoster } from './useViewerRoster';

const VIEWS: [ViewerView, string][] = [
  ['mine', 'My roster'],
  ['team', 'Team grid'],
];

const RECONNECT = 'Reconnect to see other weeks';

/** My roster and Team grid, with a muted "View only" label on the Team grid. The label is not a control. */
export function ViewerTabs({ view, onView }: { view: ViewerView; onView: (view: ViewerView) => void }) {
  return (
    <div className="v3-lr-tabs pv-tabs" role="group" aria-label="Roster views">
      {VIEWS.map(([id, label]) => (
        <button key={id} type="button" aria-pressed={view === id} onClick={() => onView(id)}>
          {label}
        </button>
      ))}
      {view === 'team' ? (
        <span className="pv-ro">
          <EyeIcon aria-hidden="true" className="v3-ic-s" />
          View only
        </span>
      ) : null}
    </div>
  );
}

/** Strip above the page header while offline, for the Team grid: what was loaded, not confirmed. */
export function ViewerOfflineStrip({ loadedAt }: { loadedAt?: string }) {
  return (
    <div className="v3-offline-strip" role="status">
      <SignalSlashIcon aria-hidden="true" className="v3-ic-s" />
      <span>{loadedAt ? `Offline. Showing what was last loaded at ${loadedAt}.` : 'Offline. Showing what was last loaded.'}</span>
    </div>
  );
}

/** The team and window filters, and the board under them. Nothing here writes. */
export function ViewerWorkspace({ viewer: V, photoSrc = viewerPhotoPath }: { viewer: ViewerRoster; photoSrc?: PhotoSrc }) {
  const state = V.gridState;
  const grid = V.grid;
  let board;
  if (!V.team || !state || state.status === 'loading') board = <BoardLoading />;
  else if (state.status === 'error') {
    board = (
      <div className="v3-lr-state">
        <p className="v3-lr-state-t">Couldn’t load this roster</p>
        <p>Check your connection, then try again.</p>
        <Button onClick={V.retry}>Try again</Button>
      </div>
    );
  } else if (grid && grid.occurrences.length === 0) {
    board = (
      <div className="v3-lr-state">
        <p className="v3-lr-state-t">No services in these 6 weeks</p>
        <p>{emptyWindowNote(V.team.name, V.from)}</p>
      </div>
    );
  } else if (grid) board = <ViewerMatrix viewer={V} grid={grid} groupId={V.team.groupId} photoSrc={(groupId, personId) => photoSrc(groupId, personId, V.from)} />;

  const offline = !V.online;
  return (
    <div className="v3-lr">
      {V.team ? (
        <div className="v3-lr-filters">
          {V.teams.length > 1 ? (
            <select
              aria-label="Team"
              className="v3-inp v3-lr-team"
              value={V.team.groupId}
              disabled={offline}
              title={offline ? RECONNECT : undefined}
              onChange={(e) => V.setTeam(Number(e.target.value))}
            >
              {V.teamGroups.map((g) => {
                const options = g.teams.map((t) => (
                  <option key={t.groupId} value={t.groupId}>
                    {t.name}
                  </option>
                ));
                return g.label ? (
                  <optgroup key={g.label} label={g.label}>
                    {options}
                  </optgroup>
                ) : (
                  options
                );
              })}
            </select>
          ) : (
            <span className="pv-team-static">{V.team.name}</span>
          )}
          <div className="pv-pager" role="group" aria-label="Weeks">
            <IconButton
              label="Previous 6 weeks"
              title={offline ? RECONNECT : undefined}
              icon={<ChevronLeftIcon aria-hidden="true" className="v3-ic" />}
              disabled={offline}
              onClick={V.prev}
            />
            <span className="pv-win" aria-live="polite">
              {V.label}
            </span>
            <IconButton
              label="Next 6 weeks"
              title={offline ? RECONNECT : undefined}
              icon={<ChevronRightIcon aria-hidden="true" className="v3-ic" />}
              disabled={offline}
              onClick={V.next}
            />
          </div>
          {V.away && !offline ? (
            <Button className="pv-today" onClick={V.goToday}>
              Today
            </Button>
          ) : null}
        </div>
      ) : null}
      <section className="v3-lr-board" aria-label="Team grid">
        {board}
      </section>
      {grid && grid.unsupportedSchedules.length ? (
        <p className="v3-lr-note">
          Not listed here: {grid.unsupportedSchedules.map((s) => setUpLabel(s) ?? s.service).join(', ')}. Rock repeats{' '}
          {grid.unsupportedSchedules.length === 1 ? 'it' : 'them'} monthly or yearly, which this roster cannot show yet.
        </p>
      ) : null}
    </div>
  );
}

/** The leader's skeleton rows. */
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
  past: boolean;
  occurrence: GridOccurrence;
  first: boolean;
}

/**
 * The leader's matrix with no way to write: one row per position, one column per service under its
 * date. Cells are never buttons.
 */
function ViewerMatrix({ viewer: V, grid, groupId, photoSrc }: { viewer: ViewerRoster; grid: TeamGrid; groupId: number; photoSrc: PhotoSrc }) {
  const groups = dateGroups(
    grid,
    serviceDates(grid).map((date) => ({ date, past: date < V.todayDate })),
  );
  const columns: Column[] = groups.flatMap((g) => g.occurrences.map((occurrence, i) => ({ past: g.past, occurrence, first: i === 0 })));
  // A later window does not hold the next service day, so it has no link.
  const rsvp = useTeamDayRsvp(grid.occurrences, V.away ? null : (V.team?.campus ?? null), V.online);
  return (
    <div className="v3-lr-table pv-grid" tabIndex={0} role="region" aria-label="Team by date and service time">
      <table>
        <colgroup>
          <col />
        </colgroup>
        {groups.map((g) => (
          <colgroup key={g.date} span={g.occurrences.length} />
        ))}
        <thead>
          <tr>
            <th scope="col" rowSpan={2}>
              Position
            </th>
            {groups.map((g) => (
              <th key={g.date} scope="colgroup" colSpan={g.occurrences.length} className={cx('v3-lr-group', g.past && 'v3-lr-old')}>
                <TeamDayLabel label={dayLabel(g.date)} href={rsvp?.date === g.date ? rsvp.href : undefined} />
              </th>
            ))}
          </tr>
          <tr>
            {columns.map(({ past, occurrence, first }) => (
              <th key={occurrence.key} scope="col" className={cx('v3-lr-time', first && 'v3-lr-start', past && 'v3-lr-old')}>
                {timeLabel(occurrence)}
                <span>{columnNote(occurrence, past ? 'Past' : openNote(occurrence.gapCount))}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.positions.map((position) => (
            <tr key={position.locationId}>
              <th scope="row">{position.name}</th>
              {columns.map(({ past, occurrence, first }) => (
                <td key={occurrence.key} className={cx(first && 'v3-lr-start', past && 'v3-lr-old')}>
                  <ViewerCell viewer={V} position={position} occurrence={occurrence} past={past} groupId={groupId} photoSrc={photoSrc} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ViewerCell({
  viewer: V,
  position,
  occurrence,
  past,
  groupId,
  photoSrc,
}: {
  viewer: ViewerRoster;
  position: GridPosition;
  occurrence: GridOccurrence;
  past: boolean;
  groupId: number;
  photoSrc: PhotoSrc;
}) {
  const cell = cellAt(occurrence, position.locationId);
  if (!cell) {
    return (
      <div className="v3-lr-cell v3-lr-none">
        <span aria-hidden="true">–</span>
        <VisuallyHidden>Not rostered at this service</VisuallyHidden>
      </div>
    );
  }
  const open = !past && cell.gap;
  return (
    <div className={cx('v3-lr-cell', open && 'v3-lr-gap')}>
      {open ? <span className="pv-open">Open</span> : cell.occupants.length === 0 ? 'Open' : null}
      {declinedLast(cell.occupants).map((o) => (
        <ViewerEntry key={o.attendanceId} occupant={o} you={isYou(o, V.personId)} groupId={groupId} photoSrc={photoSrc} />
      ))}
    </div>
  );
}

/** One person in a cell: photo or initials, name ("You" for the viewer) and status. Declined stays, muted. */
function ViewerEntry({ occupant: o, you, groupId, photoSrc }: { occupant: GridOccupant; you: boolean; groupId: number; photoSrc: PhotoSrc }) {
  return (
    <span className={cx('v3-lr-entry pv-entry', o.status === 'declined' && 'pv-declined')}>
      <PersonAvatar occupant={o} groupId={groupId} photoSrc={photoSrc} />
      <span className="pv-name">
        {you ? (
          <>
            You<VisuallyHidden> ({o.name})</VisuallyHidden>
          </>
        ) : (
          o.name
        )}
      </span>
      <LeaderStatus status={o.status} />
    </span>
  );
}

/** 24px round: the profile photo when Rock holds one and the route serves it, otherwise initials. */
function PersonAvatar({ occupant: o, groupId, photoSrc }: { occupant: GridOccupant; groupId: number; photoSrc: PhotoSrc }) {
  const [failed, setFailed] = useState(false);
  const photo = o.hasPhoto && o.personId !== null && !failed;
  return (
    <span className="pv-av" aria-hidden="true">
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element -- a same-origin route that answers 404 when there is no picture
        <img alt="" loading="lazy" src={photoSrc(groupId, o.personId as number)} onError={() => setFailed(true)} />
      ) : (
        (o.initials ?? '?')
      )}
    </span>
  );
}

