import 'server-only';

import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { ServiceRow } from '@/lib/v3/services/serviceList';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import type { MyAssignment } from '@/lib/v3/roster/rosterModel';
import { listServices } from '@/server-actions/v3/services/listServices';
import { v3GetChannelAwareness } from '@/server-actions/v3/store/awareness';
import { v3GetChangeLog } from '@/server-actions/v3/store/changeLog';
import { LATER_LIMIT, type HomeChange, type HomeService, type SectionData } from './types';

/** Change summaries shown per service on Home; the service itself shows the rest. */
const SUMMARY_LIMIT = 3;

export interface HomeSections {
  services: SectionData<HomeService>;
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
    .map((e) => e.summary.trim().replace(/\.$/, ''))
    .filter(Boolean);
  const more = entries.length > SUMMARY_LIMIT ? ` and ${entries.length - SUMMARY_LIMIT} more` : '';
  const who = latest ? ` ${latest.actorDisplayName}, ${agoLabel(latest.changedAt, now)}.` : '';
  return `${lines.join('. ')}${more}.${who}`.trim();
}

/** Upcoming services Home lists: today's, then the next few. */
export function homeRows(rows: ServiceRow[], today: string): ServiceRow[] {
  const upcoming = rows.filter((r) => r.date !== null && r.date >= today);
  const todays = upcoming.filter((r) => r.date === today);
  const later = upcoming.filter((r) => (r.date as string) > today).slice(0, LATER_LIMIT);
  return [...todays, ...later];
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

/**
 * Unseen changes for the services Home shows, from the person's seen markers and the change log.
 * Each read re-checks view access. A store that is not configured means no changes.
 */
export async function readHomeChanges(list: HomeList): Promise<HomeChangeReads> {
  const reads: HomeChangeReads = { changed: new Map(), failed: false, readsOk: 0 };
  if (!list.ok) return reads;
  await Promise.all(
    list.rows.map(async (row) => {
      const awareness = await v3GetChannelAwareness(row.id);
      if (!awareness.success) {
        reads.failed = true;
        return;
      }
      if (!awareness.available || !awareness.awareness?.hasUnseenChanges) {
        reads.readsOk += 1;
        return;
      }
      const log = await v3GetChangeLog(row.id, {
        sinceRevision: awareness.awareness.seenMarker?.lastSeenRevision ?? 0,
        limit: 20,
      });
      if (!log.success) {
        reads.failed = true;
        return;
      }
      reads.readsOk += 1;
      if (log.entries?.length) reads.changed.set(row.id, log.entries);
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
): SectionData<HomeService> {
  // No change was read: the services error is the one failure Home reports.
  if (!list.ok) return { state: 'error' };
  const roleFor = new Map<number, string>();
  for (const a of assignments) {
    if (a.runsheet && a.status !== 'declined' && !roleFor.has(a.runsheet.channelId)) roleFor.set(a.runsheet.channelId, a.role);
  }
  return {
    state: 'ready',
    items: list.rows.map((row) => {
      const entries = reads.changed.get(row.id);
      const role = roleFor.get(row.id);
      return {
        id: row.id,
        date: row.date as string,
        title: serviceRowTitle(row),
        youServe: role ?? (row.flags.youServe ? '' : undefined),
        changed: entries ? `Changed ${agoLabel(entries[0].changedAt, now)}` : undefined,
        unfilled: row.flags.keyRolesUnfilled || undefined,
        teamOnly: row.flags.teamOnly ?? undefined,
        href: `/services/${row.id}`,
      };
    }),
  };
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
