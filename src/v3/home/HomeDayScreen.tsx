'use client';

import { ArrowPathIcon, ArrowRightIcon, ExclamationTriangleIcon, UserGroupIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import type { HomeDay, HomeServiceCard } from '@/lib/v3/home/nextServiceDay';
import { LoadError } from '@/v3/roster/LoadError';
import { OfflineStrip } from '@/v3/roster/OfflineStrip';
import { useOnline } from '@/v3/roster/useOnline';
import { GlobalMark } from '@/v3/global-mark/GlobalMark';
import { NoRunsheetMark } from '@/v3/services/awaiting/NoRunsheetMark';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { PageHeader } from '@/v3/shell/PageHeader';
import { useLiveServiceIds, useShellLiveNavScope } from '@/v3/shell/ShellContext';
import { Button, Spinner, VisuallyHidden } from '@/v3/ui';
import { takeHistoryStep } from './homeReturn';

export { markHistoryStep } from './homeReturn';

/** The card whose runsheet was opened last, so Back can put focus and scroll where they were. */
export const HOME_RETURN_KEY = 'v3-home-return';

/** Whether this document's first Home mount has happened; later mounts are in-app navigations. */
let firstMountDone = false;

/**
 * A full page load of Home reached by Back or Forward (the page was not kept in memory). Only the
 * document's first Home mount counts, since the navigation entry keeps its type for the document's life.
 */
function loadedByHistory(): boolean {
  if (firstMountDone) return false;
  firstMountDone = true;
  try {
    const nav = window.performance?.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
    return nav?.type === 'back_forward' && new URL(nav.name).pathname === '/';
  } catch {
    return false;
  }
}

function readReturn(): { id: number; y: number } | null {
  try {
    const raw = window.sessionStorage.getItem(HOME_RETURN_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(HOME_RETURN_KEY);
    const value = JSON.parse(raw) as { id?: unknown; y?: unknown };
    return typeof value.id === 'number' && typeof value.y === 'number' ? { id: value.id, y: value.y } : null;
  } catch {
    return null;
  }
}

function rememberReturn(id: number) {
  try {
    window.sessionStorage.setItem(HOME_RETURN_KEY, JSON.stringify({ id, y: window.scrollY }));
  } catch {
    // Storage can be unavailable (private mode); Back then lands at the top as before.
  }
}

function Rundown({ card }: { card: HomeServiceCard }) {
  const { rundown } = card;
  if (rundown.state === 'error') return <p className="v3-hd-none">Couldn&rsquo;t load this rundown.</p>;
  if (rundown.state === 'awaiting') return null;
  if (rundown.state === 'empty') return <p className="v3-hd-none">No rundown yet.</p>;
  const timed = rundown.cues.some((cue) => cue.time);
  return (
    <ol className={timed ? 'v3-hd-cues' : 'v3-hd-cues v3-hd-untimed'}>
      {rundown.cues.map((cue) => (
        <li key={cue.id} className="v3-hd-cue">
          {timed ? <span className="v3-hd-time">{cue.time}</span> : null}
          <span className="v3-hd-cue-t">{cue.title}</span>
        </li>
      ))}
    </ol>
  );
}

/** What shows is the copy kept on this device (issue 624). */
export interface SavedMarks {
  /** When the copy was read, e.g. "9:41 AM". */
  time: string;
  /** The read of the current day failed. */
  failed?: boolean;
  retrying?: boolean;
  onRetry?: () => void;
}

/** A saved copy that is not being replaced: says so, and offers another read. */
function NotCurrent({ saved, offline }: { saved: SavedMarks; offline: boolean }) {
  return (
    <div className="v3-note v3-note-warn v3-hd-stale" role="status">
      <ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />
      <div>
        <b>This copy is not current.</b>
        <p>
          {offline ? 'You are offline.' : 'The latest could not be loaded.'} It is from {saved.time}.
        </p>
        <Button
          className="v3-asg-gap-s"
          busy={saved.retrying}
          busyLabel="Trying again"
          icon={<ArrowPathIcon aria-hidden="true" className="v3-ic" />}
          onClick={saved.onRetry}
        >
          Try again
        </Button>
      </div>
    </div>
  );
}

function ServiceCard({ card, live, updating }: { card: HomeServiceCard; live: boolean; updating: boolean }) {
  const liveId = `v3-hd-live-${card.id}`;
  const titleId = `v3-hd-title-${card.id}`;
  const metaId = `v3-hd-meta-${card.id}`;
  const openId = `v3-hd-open-${card.id}`;
  const count = card.rundown.state === 'ready' ? card.rundown.cues.length : 0;
  return (
    <article
      className={card.global ? 'v3-hd-card v3-hd-global' : 'v3-hd-card'}
      aria-labelledby={live ? `${titleId} ${metaId} ${liveId}` : `${titleId} ${metaId}`}
    >
      <div className={card.global ? 'v3-hd-top v3-gm-ground' : 'v3-hd-top'}>
        <div className="v3-hd-whenrow">
          <h3 id={titleId} className="v3-hd-when v3-date-num">
            {card.heading}
          </h3>
          {live ? (
            <p id={liveId} className="v3-hd-live">
              <i className="v3-hd-live-dot" aria-hidden="true" />
              Live
            </p>
          ) : null}
          {card.global ? <GlobalMark /> : null}
        </div>
        <p id={metaId} className="v3-hd-meta">
          {card.meta}
          {card.global?.manila ? (
            <span className="v3-hd-mnl">
              {card.meta ? ' · ' : ''}
              <b>{card.global.manila}</b>
            </span>
          ) : null}
        </p>
      </div>
      {card.serving ? (
        <p className="v3-hd-role">
          <UserGroupIcon aria-hidden="true" className="v3-ic-s" />
          <strong>You&rsquo;re serving</strong>
          {card.serving.role ? <span>· {card.serving.role}</span> : null}
        </p>
      ) : null}
      <div className="v3-hd-sec">
        <p className="v3-hd-sub">
          {card.rundown.state === 'awaiting' ? <NoRunsheetMark /> : <span>Rundown</span>}
          {count || updating ? (
            <span className="v3-hd-count">
              {count ? (count === 1 ? '1 cue' : `${count} cues`) : null}
              {updating ? (
                <span className="v3-hd-busy">
                  <Spinner />
                </span>
              ) : null}
            </span>
          ) : null}
        </p>
        <Rundown card={card} />
      </div>
      {card.href ? (
      <Link
        id={`v3-hd-go-${card.id}`}
        className="v3-hd-go"
        href={card.href}
        aria-labelledby={`${titleId} ${metaId} ${openId}`}
        data-card={card.id}
        onClick={() => rememberReturn(card.id)}
      >
        <span id={openId}>Open full runsheet</span>
        <ArrowRightIcon aria-hidden="true" className="v3-ic-s" />
      </Link>
      ) : null}
    </article>
  );
}

/**
 * Home R1: the next service day for the person's campus. Every visible service that day is one
 * card with its whole rundown in runsheet order; anywhere on a card opens the existing full runsheet
 * route. Later dates live in Services and later assignments in Roster. Like the other pages, the
 * offline strip, the page bar and the page are direct children of the shell's main.
 */
export function HomeDayScreen({
  day,
  loadedAt,
  onReload,
  online: forcedOnline,
  campus = null,
  liveIds: forcedLive,
  saved,
}: {
  day: HomeDay;
  /** Set while the day shown is the copy kept on this device. */
  saved?: SavedMarks;
  /** Campus-local clock of this read, for the offline strip. */
  loadedAt?: string;
  onReload?: () => void;
  /** Fixtures and tests pin the connection; the app follows the browser. */
  online?: boolean;
  /** The person's campus: lets the shell watch for a running service and show its Runsheet tab. */
  campus?: RunsheetCampusCode | null;
  /** Fixtures and tests pin the running services; the app reads the shell's. */
  liveIds?: readonly number[];
}) {
  useShellLiveNavScope(usePathname() ?? '/', day.state === 'ready' ? campus : null, undefined, true);
  const shellLive = useLiveServiceIds();
  const liveIds = forcedLive ?? shellLive;
  const anyLive = day.state === 'ready' && day.cards.some((card) => liveIds.includes(card.id));
  const router = useRouter();
  const online = useOnline(forcedOnline);
  const grid = useRef<HTMLDivElement>(null);
  // While the current day is on its way the saved copy carries small marks; when it is not coming, a line says so.
  const updating = Boolean(saved) && !saved?.failed && online;

  useEffect(() => {
    const viaHistory = takeHistoryStep() || loadedByHistory();
    const back = readReturn();
    if (!back || !viaHistory) return;
    const link = grid.current?.querySelector<HTMLAnchorElement>(`[data-card="${back.id}"]`);
    if (!link) return;
    window.scrollTo(0, back.y);
    link.focus({ preventScroll: true });
  }, []);

  return (
    <>
      {online ? null : <OfflineStrip loadedAt={loadedAt} />}
      <PageHeader
        title={
          <>
            <span className="v3-hd-t-mob">Runsheet</span>
            <span className="v3-hd-t-desk">Home</span>
          </>
        }
      />
      <div className="v3-page v3-hd-page">
        {saved && !updating ? <NotCurrent saved={saved} offline={!online} /> : null}
        <section aria-labelledby="v3-hd-day">
          <p className="v3-hd-eyebrow" aria-hidden={day.state === 'error' ? true : undefined}>
            {anyLive ? 'Today' : 'Next service day'}
            {saved ? (
              <span className="v3-hd-from" role="status">
                From {saved.time}
                {updating ? (
                  <>
                    <Spinner />
                    <VisuallyHidden>Getting the latest</VisuallyHidden>
                  </>
                ) : null}
              </span>
            ) : null}
          </p>
          {day.state === 'ready' ? (
            <>
              <h2 className="v3-page-title v3-hd-date" id="v3-hd-day">
                {day.heading}
              </h2>
              <p className="v3-hd-daymeta">
                {day.meta.map((part) => (
                  <span key={part}>{part}</span>
                ))}
              </p>
              <div className="v3-hd-grid" ref={grid}>
                {day.cards.map((card) => (
                  <ServiceCard key={card.id} card={card} live={liveIds.includes(card.id)} updating={updating} />
                ))}
              </div>
            </>
          ) : day.state === 'none' ? (
            <>
              <h2 className="v3-page-title v3-hd-date" id="v3-hd-day">
                No upcoming service
              </h2>
              {day.campusName ? (
                <p className="v3-hd-daymeta">
                  <span>{day.campusName}</span>
                </p>
              ) : null}
              <div className="v3-hd-panel">
                <p>When a service is scheduled for this campus, it&rsquo;ll show here.</p>
                <Link className="v3-hd-plain" href="/services">
                  Browse Services
                </Link>
              </div>
            </>
          ) : (
            <>
              <h2 className="v3-vh" id="v3-hd-day">
                Next service day
              </h2>
              <div className="v3-hd-err">
                <LoadError what="Your next service day" onRetry={onReload ?? (() => router.refresh())} />
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}
