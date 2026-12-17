'use client';

import {
  ChevronRightIcon,
  ExclamationCircleIcon,
  LockClosedIcon,
  PlusIcon,
  UserIcon,
} from '@heroicons/react/24/outline';
import Link from 'next/link';
import { Dot, MiniLoading, Streamed, Tag, type Streamable } from '@/v3/ui';
import { LoadError } from '@/v3/roster/LoadError';
import { AssignmentDate } from '@/v3/roster/parts';
import {
  LATER_LIMIT,
  isEventCard,
  type HomeChange,
  type HomeEventCard,
  type HomeEventSession,
  type HomeService,
  type HomeServiceItem,
  type SectionData,
} from './types';

type Flagged = Pick<HomeService, 'youServe' | 'changed' | 'unfilled' | 'teamOnly'>;

function serviceFlags(s: Flagged) {
  return [
    s.youServe !== undefined ? (
      <Tag key="serve" tone="quiet" icon={<UserIcon aria-hidden="true" className="v3-ic-s" />}>
        {s.youServe ? `You serve: ${s.youServe}` : 'You serve'}
      </Tag>
    ) : null,
    s.changed ? (
      <span key="chg" className="v3-home-chg">
        <Dot />
        {s.changed}
      </span>
    ) : null,
    s.unfilled ? (
      <Tag key="unf" tone="warn" icon={<ExclamationCircleIcon aria-hidden="true" className="v3-ic-s" />}>
        {s.unfilled === true
          ? 'Key roles unfilled'
          : s.unfilled === 1
            ? '1 key role unfilled'
            : `${s.unfilled} key roles unfilled`}
      </Tag>
    ) : null,
    s.teamOnly ? (
      <Tag key="lock" tone="quiet" icon={<LockClosedIcon aria-hidden="true" className="v3-ic-s" />}>
        {s.teamOnly} team only
      </Tag>
    ) : null,
  ].filter(Boolean);
}

/** One event, one card: each session time is its own link, with the flags of that session. */
function EventCard({ card, today }: { card: HomeEventCard; today: string }) {
  return (
    <li className="v3-evt">
      <div className="v3-evt-row">
        <AssignmentDate date={card.date} today={today} />
        <span className="v3-asg-body">
          <span className="v3-row-t">{card.title}</span>
          <ul className="v3-evt-sessions">
            {card.sessions.map((session) => (
              <EventSession key={session.id} session={session} title={card.title} />
            ))}
          </ul>
        </span>
      </div>
    </li>
  );
}

function EventSession({ session, title }: { session: HomeEventSession; title: string }) {
  const flags = serviceFlags(session);
  return (
    <li>
      <Link className="v3-evt-link" href={session.href}>
        <span className="v3-evt-main">
          <span className="v3-evt-time">
            <span className="v3-vh">{title}, </span>
            {session.time}
          </span>
          {flags.length ? <span className="v3-home-flags">{flags}</span> : null}
        </span>
        <ChevronRightIcon aria-hidden="true" className="v3-ic v3-row-chev" />
      </Link>
    </li>
  );
}


function ServiceRow({ service: s, today }: { service: HomeService; today: string }) {
  const flags = serviceFlags(s);
  return (
    <li>
      <Link className="v3-row v3-row-link" href={s.href}>
        <AssignmentDate date={s.date} today={today} />
        <span className="v3-asg-body">
          <span className="v3-row-t">{s.title}</span>
          {s.meta ? <span className="v3-row-m">{s.meta}</span> : null}
          {flags.length ? <span className="v3-home-flags">{flags}</span> : null}
        </span>
        <ChevronRightIcon aria-hidden="true" className="v3-ic v3-row-chev" />
      </Link>
    </li>
  );
}

const entryKey = (item: HomeServiceItem) => (isEventCard(item) ? item.key : item.id);

function ServiceEntry({ item, today }: { item: HomeServiceItem; today: string }) {
  return isEventCard(item) ? <EventCard card={item} today={today} /> : <ServiceRow service={item} today={today} />;
}

/** "Services you plan" (planners, with New service) or "Services you can view" (everyone else). */
export function ServicesSection({
  services,
  canPlan,
  today,
  newServiceHref,
  onReload,
}: {
  services: Streamable<SectionData<HomeServiceItem>>;
  canPlan: boolean;
  today: string;
  newServiceHref: string;
  onReload?: () => void;
}) {
  const heading = canPlan ? 'Services you plan' : 'Services you can view';
  return (
    <section className="v3-asg-sec" aria-labelledby="home-services">
      <div className="v3-sec-h">
        <h2 id="home-services">{heading}</h2>
        {canPlan ? (
          <Link className="v3-btn" href={newServiceHref}>
            <PlusIcon aria-hidden="true" className="v3-ic" />
            New service
          </Link>
        ) : (
          <Link className="v3-sec-link" href="/services">
            All services
          </Link>
        )}
      </div>
      <Streamed value={services} fallback={<MiniLoading label="Loading services" rows={4} />}>
        {(data) => <ServicesBody services={data} canPlan={canPlan} today={today} onReload={onReload} />}
      </Streamed>
    </section>
  );
}

function ServicesBody({
  services,
  canPlan,
  today,
  onReload,
}: {
  services: SectionData<HomeServiceItem>;
  canPlan: boolean;
  today: string;
  onReload?: () => void;
}) {
  const list = services.state === 'ready' ? services.items.filter((s) => s.date >= today) : [];
  const todays = list.filter((s) => s.date === today);
  const later = list.filter((s) => s.date > today).slice(0, LATER_LIMIT);

  let body;
  if (services.state === 'error') {
    body = <LoadError what="Services" onRetry={onReload} />;
  } else if (!list.length) {
    body = (
      <div className="v3-empty">
        <p className="v3-empty-t">No upcoming services.</p>
        <p>
          {canPlan
            ? 'Create one from a template to start planning.'
            : 'Runsheets for your campus show here when a planner creates them.'}
        </p>
      </div>
    );
  } else {
    body = (
      <>
        {todays.length ? (
          <>
            <h3 className="v3-group-h v3-group-first">Today</h3>
            <ul className="v3-rows v3-asg-rows">
              {todays.map((s) => <ServiceEntry key={entryKey(s)} item={s} today={today} />)}
            </ul>
          </>
        ) : null}
        {later.length ? (
          <>
            <h3 className={todays.length ? 'v3-group-h' : 'v3-group-h v3-group-first'}>Coming up</h3>
            <ul className="v3-rows v3-asg-rows">
              {later.map((s) => <ServiceEntry key={entryKey(s)} item={s} today={today} />)}
            </ul>
          </>
        ) : null}
      </>
    );
  }

  return body;
}

/**
 * "Changed since you last looked": shown when there is something unseen, or when the changes could
 * not all be read, so a failed read is never shown as "nothing changed".
 */
export function ChangesSection({ changes, onReload }: { changes: Streamable<SectionData<HomeChange>>; onReload?: () => void }) {
  // Most people have no changes, so the pending state is one line with no heading to take back.
  return (
    <Streamed value={changes} fallback={<MiniLoading label="Checking for changes" rows={1} />}>
      {(data) => <ChangesBody changes={data} onReload={onReload} />}
    </Streamed>
  );
}

function ChangesBody({ changes, onReload }: { changes: SectionData<HomeChange>; onReload?: () => void }) {
  const failed = changes.state === 'error' || changes.incomplete;
  const items = changes.state === 'ready' ? changes.items : [];
  if (!failed && items.length === 0) return null;
  return (
    <section className="v3-asg-sec" aria-labelledby="home-changes">
      <div className="v3-sec-h">
        <h2 id="home-changes">Changed since you last looked</h2>
      </div>
      {failed ? <LoadError what={items.length ? 'Changes for some services' : 'Changes'} onRetry={onReload} /> : null}
      {items.length ? (
        <ul className="v3-rows v3-asg-rows">
          {items.map((c) => (
            <li key={c.id}>
              <Link className="v3-row v3-row-link" href={c.href}>
                <span className="v3-home-chg-dot">
                  <Dot />
                </span>
                <span className="v3-asg-body">
                  <span className="v3-row-t">{c.title}</span>
                  <span className="v3-row-m">{c.summary}</span>
                </span>
                <ChevronRightIcon aria-hidden="true" className="v3-ic v3-row-chev" />
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
