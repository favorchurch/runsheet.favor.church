import 'server-only';

import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { ServiceRow } from '@/lib/v3/services/serviceList';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import type { MyAssignment } from '@/lib/v3/roster/rosterModel';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { extractActorFromSession } from '@/server-actions/v3/internal/channelAccess';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import {
  fetchChannelChangeLog,
  fetchChannelsCurrentRevisions,
  fetchPersonSeenMarkers,
} from '@/server-actions/v3/internal/storeRepository';
import { listServices } from '@/server-actions/v3/services/listServices';
import { entryDate, entryRows, groupEventCards } from '@/lib/v3/services/eventCards';
import { entriesForReader } from '@/lib/v3/store/redaction';
import { changesOnly } from '@/v3/awareness/model';
import { readableSummary } from '@/v3/history/summary';
import { formatClock } from '@/v3/services/model';
import { LATER_LIMIT, type HomeChange, type HomeServiceItem, type SectionData } from './types';

/** Change summaries shown per service on Home; the service itself shows the rest. */
const SUMMARY_LIMIT = 3;

export interface HomeSections {
  services: SectionData<HomeServiceItem>;
  changes: SectionData<HomeChange>;
  /** From listServices: the person may plan on some campus. Null when the list failed. */
  canPlan: boolean | null;
}

/** "just now", "12 min ago", "3 hr ago", "2 days ago". */
export function agoLabel(iso: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(minutes) || minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

export function serviceRowTitle(row: Pick<ServiceRow, 'name' | 'time'>): string {
  return row.time ? `${row.name} · ${row.time}` : row.name;
}

/** "Sermon is now 45 min. Wrap-up starts 3 min later. Paolo Reyes, 12 min ago." */
export function changeSummary(entries: V3ChangeLogEntry[], now: Date): string {
  const latest = entries[0];
  const lines = entries
    .slice(0, SUMMARY_LIMIT)
    .map((e) => readableSummary(e).trim().replace(/\.$/, ''))
    .filter(Boolean);
  const more = entries.length > SUMMARY_LIMIT ? ` and ${entries.length - SUMMARY_LIMIT} more` : '';
  const who = latest ? ` ${latest.actorDisplayName}, ${agoLabel(latest.changedAt, now)}.` : '';
  return `${lines.join('. ')}${more}.${who}`.trim();
}

/**
 * Upcoming services Home lists: today's, then the next few. An event's card is one entry toward
 * the limit; every session it shows is returned, so their changes are read too.
 */
export function homeRows(rows: ServiceRow[], today: string): ServiceRow[] {
  const upcoming = groupEventCards(rows.filter((r) => r.date !== null && r.date >= today));
  const todays = upcoming.filter((e) => entryDate(e) === today);
  const later = upcoming.filter((e) => (entryDate(e) as string) > today).slice(0, LATER_LIMIT);
  return [...todays, ...later].flatMap(entryRows);
}

/** Home's services list: what the person may see, newest first, or the failure. */
export type HomeList = { ok: true; rows: ServiceRow[]; canPlan: boolean } | { ok: false };

/** What the seen markers and the change log say about the services Home shows. */
export interface HomeChangeReads {
  changed: Map<number, V3ChangeLogEntry[]>;
  /** Some read failed. */
  failed: boolean;
  /** How many services' reads succeeded. */
  readsOk: number;
}

/** The services Home lists for the home campus: today's, then the next few. Re-checks view access. */
export async function loadHomeList(input: { campus: RunsheetCampusCode | null; today: string }): Promise<HomeList> {
  const list = await listServices({ campus: input.campus });
  if (!list.ok) return { ok: false };
  return { ok: true, rows: homeRows(list.groups.flatMap((g) => g.services), input.today), canPlan: list.canPlan };
}

/** Change entries read per service with unseen changes; Home summarises the first few. */
const CHANGE_READ_LIMIT = 20;

/**
 * Unseen changes for the services Home shows, from the person's seen markers and the change log.
 * The rows come from listServices in this same request, which already decided this person may view
 * each one, so access is not checked again per row. Revisions and seen markers for every row are
 * two store reads in all; the change log is read only for the rows with something unseen. A store
 * that is not configured means no changes.
 * Server-only: it trusts its caller's rows, so it must never become a server action.
 */
export async function readHomeChanges(list: HomeList): Promise<HomeChangeReads> {
  const reads: HomeChangeReads = { changed: new Map(), failed: false, readsOk: 0 };
  if (!list.ok || list.rows.length === 0) return reads;

  const config = getV3StoreConfig();
  if (!config) {
    reads.readsOk = list.rows.length;
    return reads;
  }

  let revisions: Map<number, number>;
  let markers: Awaited<ReturnType<typeof fetchPersonSeenMarkers>>;
  try {
    const actor = extractActorFromSession(await getRockSession());
    if (!actor) throw new Error('No Rock person for this session.');
    const ids = list.rows.map((row) => row.id);
    [revisions, markers] = await Promise.all([
      fetchChannelsCurrentRevisions(config, ids),
      fetchPersonSeenMarkers(config, ids, actor.personId),
    ]);
  } catch (error) {
    console.warn('[v3/home] change reads failed', error instanceof Error ? error.message : error);
    reads.failed = true;
    return reads;
  }

  await Promise.all(
    list.rows.map(async (row) => {
      const lastSeen = markers.get(row.id)?.lastSeenRevision ?? 0;
      if ((revisions.get(row.id) ?? 0) <= lastSeen) {
        reads.readsOk += 1;
        return;
      }
      try {
        const entries = await fetchChannelChangeLog(config, row.id, { sinceRevision: lastSeen, limit: CHANGE_READ_LIMIT });
        reads.readsOk += 1;
        // An apply's own records are not changes: what it applied has entries of its own. Nor is a reset that was given up.
        // Home shows only the summary, so it takes what a viewer gets, for everyone.
        const changes = entriesForReader(changesOnly(entries), false);
        if (changes.length) reads.changed.set(row.id, changes);
      } catch (error) {
        console.warn('[v3/home] change log read failed', error instanceof Error ? error.message : error);
        reads.failed = true;
      }
    }),
  );
  return reads;
}

/** The services section: the list, the person's role on each from their roster, and what changed. */
export function homeServicesSection(
  list: HomeList,
  reads: HomeChangeReads,
  assignments: MyAssignment[],
  now: Date,
): SectionData<HomeServiceItem> {
  // No change was read: the services error is the one failure Home reports.
  if (!list.ok) return { state: 'error' };
  const roleFor = new Map<number, string>();
  for (const a of assignments) {
    if (a.runsheet && a.status !== 'declined' && !roleFor.has(a.runsheet.channelId)) roleFor.set(a.runsheet.channelId, a.role);
  }
  const flagsOf = (row: ServiceRow) => {
    const entries = reads.changed.get(row.id);
    const role = roleFor.get(row.id);
    return {
      youServe: role ?? (row.flags.youServe ? '' : undefined),
      changed: entries ? `Changed ${agoLabel(entries[0].changedAt, now)}` : undefined,
      unfilled: row.flags.keyRolesUnfilled || undefined,
      teamOnly: row.flags.teamOnly ?? undefined,
      href: `/services/${row.id}`,
    };
  };
  const items = groupEventCards(list.rows).map((entry): HomeServiceItem => {
    if (entry.kind === 'row') {
      const { row } = entry;
      return { id: row.id, date: row.date as string, title: serviceRowTitle(row), ...flagsOf(row) };
    }
    return {
      kind: 'event',
      key: entry.key,
      date: entry.date,
      title: entry.sessions[0].name,
      sessions: entry.sessions.map((row) => ({ id: row.id, time: formatClock(row.time) || 'Session', ...flagsOf(row) })),
    };
  });
  return { state: 'ready', items };
}

/**
 * The changes section. Failed awareness or change-log reads make it an error when every service's
 * read failed, or incomplete (the changes that did load, flagged) when some succeeded; never the
 * whole page's error.
 */
export function homeChangesSection(list: HomeList, reads: HomeChangeReads, now: Date): SectionData<HomeChange> {
  if (!list.ok) return { state: 'ready', items: [] };
  const items: HomeChange[] = list.rows
    .filter((row) => reads.changed.has(row.id))
    .map((row) => ({
      id: row.id,
      title: serviceRowTitle(row),
      summary: changeSummary(reads.changed.get(row.id) as V3ChangeLogEntry[], now),
      href: `/services/${row.id}`,
    }));
  if (!reads.failed) return { state: 'ready', items };
  return reads.readsOk ? { state: 'ready', items, incomplete: true } : { state: 'error' };
}

/**
 * Home's services and changes, all read before it returns. Services come from listServices for the
 * home campus; unseen changes are read only for the services Home shows. The page itself streams
 * the same steps (loadHomeList, readHomeChanges and the two section builders) one section at a time.
 */
export async function loadHomeSections(input: {
  campus: RunsheetCampusCode | null;
  today: string;
  assignments: MyAssignment[];
  now?: Date;
}): Promise<HomeSections> {
  const now = input.now ?? new Date();
  const list = await loadHomeList(input);
  const reads = await readHomeChanges(list);
  return {
    services: homeServicesSection(list, reads, input.assignments, now),
    changes: homeChangesSection(list, reads, now),
    canPlan: list.ok ? list.canPlan : null,
  };
}
