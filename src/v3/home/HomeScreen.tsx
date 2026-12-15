'use client';

import { ChevronRightIcon, ClockIcon, ListBulletIcon, MapPinIcon, QuestionMarkCircleIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import { useId } from 'react';
import { PageHeader } from '@/v3/shell/PageHeader';
import { Button, cx } from '@/v3/ui';
import {
  AssignmentSheets,
  runsheetHref,
  useAssignmentActions,
  type AssignmentActions,
  type SheetState,
} from '@/v3/roster/AssignmentSheets';
import { AssignmentTip, SwipeScope, useAssignmentSwiping, type AssignmentSwiping } from '@/v3/roster/AssignmentTip';
import { LoadError } from '@/v3/roster/LoadError';
import {
  clockLabel,
  homeServing,
  longDate,
  placeLabel,
  roleLine,
  serviceName,
  shortDate,
  type MyAssignment,
  type ResponseUi,
} from '@/v3/roster/model';
import { OfflineStrip } from '@/v3/roster/OfflineStrip';
import { AssignmentItem, NotSentNote, OfflineReason, StatusTag } from '@/v3/roster/parts';
import type { RosterData } from '@/v3/roster/RosterScreen';
import { useAssignmentResponses, type AssignmentResponses, type RespondFn } from '@/v3/roster/useAssignmentResponses';
import { useOnline } from '@/v3/roster/useOnline';
import type { ScreenEvents } from '@/v3/events/types';
import { ChangesSection, ServicesSection } from './HomeServices';
import type { HomeChange, HomeService, SectionData } from './types';

export interface HomeScreenProps {
  /** Campus-local today, `YYYY-MM-DD`. */
  today: string;
  /** Home campus name for the sub line, e.g. "Manila". */
  campusName: string;
  /** Runsheet editors plan services: their Home leads with planning (SPEC section 5). */
  canPlan: boolean;
  roster: RosterData;
  respond: RespondFn;
  services: SectionData<HomeService>;
  changes: SectionData<HomeChange>;
  newServiceHref?: string;
  loadedAt?: string;
  onReload?: () => void;
  /** Fixtures: pin online or offline. */
  online?: boolean;
  /** #149 event entries: Suggest an event for viewers, pending suggestions for editors. Fixtures omit it. */
  events?: ScreenEvents | null;
  /** Fixtures: start with a sheet open or a response in flight, or draw rows part way through a swipe. */
  initial?: {
    sheet?: SheetState;
    ui?: Record<number, ResponseUi>;
    pose?: Record<number, number>;
    /** Show or hide the first-use tip line and never play the real hint. */
    tip?: boolean;
    toast?: string;
  };
}

function whenLabel(a: MyAssignment, today: string): string {
  const time = clockLabel(a.startTime);
  const day = a.date === today ? 'Today' : shortDate(a.date);
  return time ? `${day} · ${time}` : day;
}

/** The next assignment, with one primary action (SPEC section 6, Home). */
function NextCard({
  a,
  today,
  responses,
  actions,
  offlineId,
}: {
  a: MyAssignment;
  today: string;
  responses: AssignmentResponses;
  actions: AssignmentActions;
  offlineId?: string;
}) {
  const ui = responses.ui[a.attendanceId];
  const sending = ui?.phase === 'sending';
  const needs = a.status === 'needs-response';
  // Accept and Decline while a response is needed or one of them is in flight; a cancel in flight
  // ("I can no longer serve") keeps the confirmed layout, with the tag reading Sending to Rock.
  const responding = needs || (sending && ui.response !== 'cancel');
  const call = clockLabel(a.callTime);
  const place = placeLabel(a);
  const offline = Boolean(offlineId);
  return (
    <article className="v3-next" aria-label="Your next assignment" aria-busy={sending || undefined}>
      <div className="v3-next-k">
        <b>{whenLabel(a, today)}</b>
        <StatusTag status={a.status} sending={sending} />
      </div>
      <h3>{serviceName(a)}</h3>
      <p className="v3-next-role">{roleLine(a)}</p>
      {call || place ? (
        <div className="v3-next-meta">
          {call ? (
            <span>
              <ClockIcon aria-hidden="true" className="v3-ic-s" />
              Call time {call}
            </span>
          ) : null}
          {place ? (
            <span>
              <MapPinIcon aria-hidden="true" className="v3-ic-s" />
              {place}
            </span>
          ) : null}
        </div>
      ) : null}
      {ui?.phase === 'failed' ? (
        <NotSentNote status={a.status} disabled={offline} describedBy={offlineId} onRetry={() => actions.retry(a.attendanceId)} />
      ) : null}
      {offlineId && responding ? <OfflineReason id={offlineId} className="v3-asg-gap-s" /> : null}
      <div className="v3-btns v3-next-btns">
        {responding ? (
          <>
            <Button
              variant="primary"
              busy={sending && ui.response === 'accept'}
              busyLabel="Sending to Rock"
              disabled={offline || (sending && ui.response !== 'accept')}
              aria-describedby={offlineId}
              onClick={() => actions.accept(a.attendanceId)}
            >
              Accept
            </Button>
            <Button
              busy={sending && ui.response !== 'accept'}
              busyLabel="Sending to Rock"
              disabled={offline || (sending && ui.response === 'accept')}
              aria-describedby={offlineId}
              onClick={() => actions.askDecline(a.attendanceId)}
            >
              Decline
            </Button>
          </>
        ) : a.runsheet ? (
          <Link className="v3-btn v3-btn-primary" href={runsheetHref(a.runsheet.channelId)}>
            <ListBulletIcon aria-hidden="true" className="v3-ic" />
            Open runsheet
          </Link>
        ) : null}
        <Button variant="quiet" aria-haspopup="dialog" onClick={() => actions.openDetail(a.attendanceId)}>
          Details
        </Button>
      </div>
    </article>
  );
}

/** Planners who serve, under 900: one compact line to Roster before planning (M02). */
function ServingStrip({ next, pending, today }: { next: MyAssignment; pending: number; today: string }) {
  return (
    <Link className="v3-panel v3-serve-strip v3-only-mob" href="/roster">
      <span>
        <span className="v3-asg-small">Your serving · {whenLabel(next, today).replace(' · ', ' ')}</span>
        <span className="v3-serve-strip-l">
          <b>{next.role}</b> <StatusTag status={next.status} />
        </span>
        {pending ? (
          <span className="v3-tag v3-tag-warn">
            <QuestionMarkCircleIcon aria-hidden="true" className="v3-ic-s" />
            <span>{pending === 1 ? '1 more needs your response' : `${pending} more need your response`}</span>
          </span>
        ) : null}
      </span>
      <ChevronRightIcon aria-hidden="true" className="v3-ic v3-row-chev" />
    </Link>
  );
}

function ServingSection({
  roster,
  today,
  canPlan,
  responses,
  actions,
  offline,
  hint,
  onReload,
  className,
}: {
  roster: RosterData;
  today: string;
  canPlan: boolean;
  responses: AssignmentResponses;
  actions: AssignmentActions;
  offline: boolean;
  hint: AssignmentSwiping['hint'];
  onReload?: () => void;
  className?: string;
}) {
  const serving = homeServing(responses.assignments, today, (id) => responses.ui[id]?.phase === 'failed');
  const cardOfflineId = useId();
  const listOfflineId = useId();
  const rowProps = {
    today,
    offlineReasonId: offline ? listOfflineId : undefined,
    onOpen: actions.openDetail,
    onAccept: actions.accept,
    onDecline: (id: number) => actions.askDecline(id),
    onRetry: actions.retry,
  };

  let body;
  if (roster.state === 'error') {
    body = <LoadError what="Your roster" onRetry={onReload} />;
  } else if (!serving.next && !serving.needsResponse.length) {
    body = (
      <div className="v3-empty">
        <p className="v3-empty-t">No upcoming assignments.</p>
        <p>When a team leader schedules you in Rock, the assignment shows here and in Roster.</p>
      </div>
    );
  } else {
    body = (
      <>
        {serving.next ? (
          <NextCard
            a={serving.next}
            today={today}
            responses={responses}
            actions={actions}
            offlineId={offline ? cardOfflineId : undefined}
          />
        ) : null}
        {serving.needsResponse.length ? (
          <>
            <AssignmentTip hint={hint} />
            <h3 className="v3-group-h">Needs your response ({serving.needsResponse.length})</h3>
            {offline ? <OfflineReason id={listOfflineId} className="v3-asg-offline-list" /> : null}
            <ul className="v3-rows v3-asg-rows">
              {serving.needsResponse.map((a) => (
                <AssignmentItem key={a.attendanceId} assignment={a} ui={responses.ui[a.attendanceId]} {...rowProps} />
              ))}
            </ul>
          </>
        ) : null}
        {!canPlan && serving.comingUp.length ? (
          <>
            <h3 className="v3-group-h">Coming up</h3>
            <ul className="v3-rows v3-asg-rows">
              {serving.comingUp.map((a) => (
                <AssignmentItem key={a.attendanceId} assignment={a} ui={responses.ui[a.attendanceId]} withActions={false} {...rowProps} />
              ))}
            </ul>
          </>
        ) : null}
      </>
    );
  }

  return (
    <section className={cx('v3-asg-sec', className)} aria-labelledby="home-serving">
      <div className="v3-sec-h">
        <h2 id="home-serving">Your serving</h2>
        <Link className="v3-sec-link" href="/roster">
          Roster
        </Link>
      </div>
      {body}
    </section>
  );
}

/**
 * Home (SPEC sections 5 and 6). Planners lead with the services they plan and keep serving in the
 * side column (a compact strip first on phones); everyone else leads with their serving, then
 * changes, with the services they can view at the side.
 */
export function HomeScreen({
  today,
  campusName,
  canPlan,
  roster,
  respond,
  services,
  changes,
  newServiceHref = '/services?new=1',
  loadedAt,
  onReload,
  online: forcedOnline,
  initial = {},
  events = null,
}: HomeScreenProps) {
  const online = useOnline(forcedOnline);
  const responses = useAssignmentResponses(roster.state === 'ready' ? roster.assignments : [], respond, initial.ui, initial.toast);
  const actions = useAssignmentActions(responses, initial.sheet ?? null);
  const sub = campusName ? `${longDate(today)} · ${campusName}` : longDate(today);

  const serving = homeServing(responses.assignments, today, (id) => responses.ui[id]?.phase === 'failed');
  const swiping = useAssignmentSwiping(responses, {
    hasEligible:
      roster.state === 'ready' &&
      serving.needsResponse.some((a) => a.status === 'needs-response' && responses.ui[a.attendanceId]?.phase !== 'sending'),
    overlayOpen: actions.sheet !== null,
    poses: initial.pose,
    fixedTip: initial.tip,
  });
  const servingSection = (className?: string) => (
    <ServingSection
      roster={roster}
      today={today}
      canPlan={canPlan}
      responses={responses}
      actions={actions}
      offline={!online}
      hint={swiping.hint}
      onReload={onReload}
      className={className}
    />
  );
  const planning = (
    <ServicesSection services={services} canPlan={canPlan} today={today} newServiceHref={newServiceHref} onReload={onReload} />
  );
  const changed = <ChangesSection changes={changes} onReload={onReload} />;
  const stripNext = canPlan && roster.state === 'ready' ? serving.next : null;

  return (
    <SwipeScope host={swiping.host}>
      <div className="v3-home-screen">
        {online ? null : <OfflineStrip loadedAt={loadedAt} />}
        <PageHeader title="Home" sub={sub} />
        <div className="v3-page">
          {events && (events.permissions.suggestCampuses.length || events.permissions.reviewCampuses.length) ? (
            <div className="v3-home-events">
              <events.ui.SuggestEventEntry permissions={events.permissions} />
              <events.ui.PendingSuggestionsLink permissions={events.permissions} />
            </div>
          ) : null}
          {stripNext ? <ServingStrip next={stripNext} pending={serving.needsResponse.length} today={today} /> : null}
          <div className="v3-cols">
            {canPlan ? (
              <>
                <div>
                  {planning}
                  {changed}
                </div>
                <div className="v3-side">{servingSection(stripNext ? 'v3-only-desk' : undefined)}</div>
              </>
            ) : (
              <>
                <div>
                  {servingSection()}
                  {changed}
                </div>
                <div className="v3-side">{planning}</div>
              </>
            )}
          </div>
        </div>
      </div>
      <AssignmentSheets responses={responses} actions={actions} offline={!online} />
    </SwipeScope>
  );
}
