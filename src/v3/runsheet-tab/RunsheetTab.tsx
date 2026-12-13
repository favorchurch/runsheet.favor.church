'use client';

import { ChevronDownIcon, ChevronRightIcon, ClockIcon, SignalSlashIcon } from '@heroicons/react/24/outline';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CampusClock } from '@/lib/runsheetLiveProgress';
import type { PlanActivity, ServicePlan } from '@/lib/v3/plan/types';
import { PageHeader } from '@/v3/shell/PageHeader';
import { ActivityRow, Dot, Note } from '@/v3/ui';
import { ActivityBody } from '@/v3/workspace/ActivityBody';
import { ChangeBar, RecentChangesSection } from '@/v3/workspace/Changes';
import { KeyRolesDisclosure, KeyRolesSection } from '@/v3/workspace/KeyRoles';
import {
  collapsedLine,
  formatClock,
  formatDuration,
  isRelevant,
  peopleNames,
  teamView,
  type TeamViewId,
} from '@/v3/workspace/model';
import { PreacherNotesDisclosure, PreacherNotesSection } from '@/v3/workspace/PreacherNotes';
import { captureReadingAnchor, restoreReadingAnchor, type ReadingAnchor } from '@/v3/workspace/readingPosition';
import type { WorkspaceChange, WorkspaceChanges, WorkspaceSong } from '@/v3/workspace/types';
import { useOnline } from '@/v3/workspace/useOnline';
import { ViewSelector } from '@/v3/workspace/ViewSelector';
import { campusTimeLine, earlierSummary, elapsedCount, type TabService } from './schedule';
import { ServicePicker } from './ServicePicker';
import { useCampusClock } from './useCampusClock';

export interface RunsheetTabProps {
  plan: ServicePlan;
  /** The service open now, read from its runsheet name. */
  service: Pick<TabService, 'title' | 'time' | 'dateKey' | 'timeZone' | 'campusName'>;
  /** The campus clock as the server read it. The tab follows the device's clock from there. */
  clock: CampusClock;
  /** Every service dated today. The picker appears when there are several. */
  choices?: readonly Pick<TabService, 'id' | 'time' | 'title'>[];
  onPickService?: (id: number) => void;
  /** The campus date moved on from the service's date. */
  onNewDay?: (dateKey: string) => void;
  songs?: Readonly<Record<number, readonly WorkspaceSong[]>>;
  changes?: WorkspaceChanges;
  /** Forces the connection state (fixtures). Defaults to the browser's. */
  offline?: boolean;
  /** Keeps the clock still (fixtures). */
  frozenClock?: boolean;
  /** Scrolls the campus time line into view once on open (fixtures that show a service in progress). */
  revealNow?: boolean;
  /** Initial UI state (fixtures). */
  initial?: {
    expanded?: number[];
    view?: TeamViewId;
    disclosures?: Array<'roles' | 'notes'>;
    hideEarlier?: boolean;
  };
}

function toggled<T>(set: ReadonlySet<T>, key: T): Set<T> {
  const next = new Set(set);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

function changeLine(change: WorkspaceChange): string {
  return change.shift ? change.text : `Changed ${change.when}: ${change.text}`;
}

/** Where on screen the campus time line lands when a fixture reveals it, as a share of the viewport. */
const REVEAL_AT = 0.54;

/**
 * The Runsheet tab (SPEC "Runsheet tab"): today's service, read first. It is the service timeline
 * and team views without add, reorder or edit controls. Activities whose planned end has passed
 * are muted on the sunk band under an "Earlier" header that hides or shows them, with one thin
 * campus-time line between them and the rest. The current activity is not highlighted and nothing
 * is marked done: the tab shows plans, not progress.
 */
export function RunsheetTab(props: RunsheetTabProps) {
  const { plan, service, songs, changes, initial } = props;
  const online = useOnline();
  const offline = props.offline ?? !online;

  const clock = useCampusClock({
    initial: props.clock,
    timeZone: service.timeZone,
    frozen: props.frozenClock,
    onNewDay: props.onNewDay,
  });

  const [expanded, setExpanded] = useState<Set<number>>(() => new Set(initial?.expanded ?? []));
  const [viewId, setViewId] = useState<TeamViewId>(initial?.view ?? 'all');
  const [disclosures, setDisclosures] = useState(() => new Set(initial?.disclosures ?? []));
  // Held here, above the view, so it survives switching team views and services.
  const [hideEarlier, setHideEarlier] = useState(initial?.hideEarlier ?? false);

  const rowRefs = useRef(new Map<number, HTMLButtonElement>());
  const pendingAnchor = useRef<ReadingAnchor | null>(null);
  const nowRef = useRef<HTMLLIElement>(null);

  const rows = plan.activities;
  const elapsed = elapsedCount(rows, service.dateKey, clock);
  const earlier = rows.slice(0, elapsed);
  const view = teamView(viewId);

  const changeByItem = useMemo(() => {
    const map = new Map<number, WorkspaceChange>();
    for (const change of changes?.items ?? []) if (change.itemId !== undefined && !map.has(change.itemId)) map.set(change.itemId, change);
    return map;
  }, [changes]);

  useLayoutEffect(() => {
    const anchor = pendingAnchor.current;
    pendingAnchor.current = null;
    if (!anchor) return;
    restoreReadingAnchor(anchor, rowRefs.current.get(anchor.id)?.closest('li'), (dy) => window.scrollBy(0, dy));
  }, [viewId]);

  const revealNow = props.revealNow;
  useEffect(() => {
    const line = nowRef.current;
    if (!revealNow || !line) return;
    window.scrollBy(0, line.getBoundingClientRect().top - window.innerHeight * REVEAL_AT);
    // Once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeView = (next: TeamViewId) => {
    if (next === viewId) return;
    pendingAnchor.current = captureReadingAnchor(
      rows.map((row) => ({ id: row.id, el: rowRefs.current.get(row.id)?.closest('li') })),
      0,
    );
    setViewId(next);
  };

  const toggle = (id: number) => setExpanded((prev) => toggled(prev, id));
  const toggleDisclosure = (key: 'roles' | 'notes') => setDisclosures((prev) => toggled(prev, key));

  const renderRow = (activity: PlanActivity, past: boolean) => {
    const activitySongs = songs?.[activity.id] ?? [];
    // Elapsed activities go quiet like activities with nothing for the team, but keep the team's
    // note and the songs: only the detail preview is dropped.
    let line = collapsedLine(activity, view, activitySongs.map((song) => song.title));
    if (past && line?.kind === 'detail') line = null;
    const open = expanded.has(activity.id);
    const change = changeByItem.get(activity.id);
    const names = peopleNames(activity);
    const title = activity.titleText ? activity.titleText : <span className="v3-muted">Untitled activity</span>;
    return (
      <ActivityRow
        key={activity.id}
        ref={(el) => {
          if (el) rowRefs.current.set(activity.id, el);
          else rowRefs.current.delete(activity.id);
        }}
        start={formatClock(activity.plannedStartMinutes)}
        duration={formatDuration(activity.durationMinutes)}
        title={
          open && change ? (
            <span className="v3-ws-ttl">
              <Dot />
              {title}
            </span>
          ) : (
            title
          )
        }
        people={names.length > 0 ? names.join(', ') : undefined}
        sub={
          line?.kind === 'team' ? (
            <span className="v3-ws-lens">
              <b>{line.label}:</b> {line.text}
            </span>
          ) : (
            line?.text
          )
        }
        change={!open && change ? changeLine(change) : undefined}
        expanded={open}
        onToggle={() => toggle(activity.id)}
        past={past}
        quiet={past || !isRelevant(activity, view)}
      >
        <ActivityBody activity={activity} view={view} songs={activitySongs} change={change} />
      </ActivityRow>
    );
  };

  const plannedEnd = rows.length > 0 ? rows[rows.length - 1].plannedEndMinutes : plan.serviceStartMinutes;
  const allElapsed = rows.length > 0 && elapsed === rows.length;
  const roleProps = { roles: plan.keyRoles, canEdit: false, offline, campus: service.campusName };
  const entitledNotes = plan.preacherNotes;

  const sub = [service.title, service.time, `${service.campusName} time ${formatClock(clock.minutes)}`].filter(Boolean).join(' · ');
  const picker =
    props.choices && props.onPickService ? (
      <ServicePicker services={props.choices} selectedId={plan.channelId} onPick={props.onPickService} />
    ) : null;

  const earlierHeader =
    elapsed > 0 ? (
      <li className="v3-rt-earlier">
        <button type="button" aria-expanded={!hideEarlier} onClick={() => setHideEarlier((hidden) => !hidden)}>
          {hideEarlier ? (
            <ChevronRightIcon aria-hidden="true" className="v3-ic-s" />
          ) : (
            <ChevronDownIcon aria-hidden="true" className="v3-ic-s" />
          )}
          <span>
            <b>Earlier</b> · {earlierSummary(earlier)}
          </span>
          <span className="v3-rt-tog">{hideEarlier ? 'Show' : 'Hide'}</span>
        </button>
      </li>
    ) : null;

  const nowLine =
    elapsed > 0 && !allElapsed ? (
      <li className="v3-rt-now" ref={nowRef}>
        <ClockIcon aria-hidden="true" className="v3-ic-s" />
        <span>{campusTimeLine(clock.minutes, service.campusName)}</span>
      </li>
    ) : null;

  return (
    <div className="v3-ws v3-rt">
      <PageHeader title="Runsheet" sub={sub} actions={picker} />
      {offline ? (
        <div className="v3-rt-offline" role="status">
          <Note tone="warn" icon={<SignalSlashIcon aria-hidden="true" className="v3-ic" />}>
            <b>Offline.</b> Showing the last confirmed runsheet. Team views still work.
          </Note>
        </div>
      ) : null}
      <div className="v3-svc-body v3-ws-body">
        <section className="v3-tl v3-ws-tl" aria-label="Timeline">
          <div className="v3-ws-inline">
            <KeyRolesDisclosure {...roleProps} open={disclosures.has('roles')} onToggle={() => toggleDisclosure('roles')} />
            {entitledNotes ? (
              <PreacherNotesDisclosure
                channelId={plan.channelId}
                notes={entitledNotes}
                open={disclosures.has('notes')}
                onToggle={() => toggleDisclosure('notes')}
              />
            ) : null}
          </div>
          {changes ? <ChangeBar changes={changes} /> : null}
          {rows.length === 0 ? (
            <div className="v3-ws-empty">
              <p className="v3-ws-empty-t">This runsheet has no activities yet.</p>
              <p>The planner has not added the service flow yet.</p>
            </div>
          ) : (
            <ul className="v3-ws-list" aria-label="Service flow">
              {earlierHeader}
              {hideEarlier ? null : earlier.map((activity) => renderRow(activity, true))}
              {nowLine}
              {rows.slice(elapsed).map((activity) => renderRow(activity, false))}
            </ul>
          )}
          <p className="v3-ws-end">
            Planned end {formatClock(plannedEnd)}
            {allElapsed ? '. All activities were planned for earlier than now.' : ''}
          </p>
        </section>

        <aside className="v3-svc-side v3-ws-side" aria-label="Service context">
          <KeyRolesSection {...roleProps} />
          {entitledNotes ? <PreacherNotesSection channelId={plan.channelId} notes={entitledNotes} /> : null}
          {changes ? <RecentChangesSection changes={changes} /> : null}
        </aside>
      </div>

      <ViewSelector value={viewId} onChange={changeView} />
    </div>
  );
}
