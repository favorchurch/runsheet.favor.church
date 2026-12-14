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

/**
 * Home's services and changes. Services come from listServices for the home campus; unseen changes
 * come from the person's seen markers and the change log, read only for the services Home shows.
 * Each read re-checks view access. A store that is not configured means no changes section. Failed
 * awareness or change-log reads make the changes section an error when every service's read failed,
 * or incomplete (the changes that did load, flagged) when some succeeded; never the whole page's error.
 */
export async function loadHomeSections(input: {
  campus: RunsheetCampusCode | null;
  today: string;
  assignments: MyAssignment[];
  now?: Date;
}): Promise<HomeSections> {
  const now = input.now ?? new Date();
  const list = await listServices({ campus: input.campus });
  // No change was read: the services error is the one failure Home reports.
  if (!list.ok) return { services: { state: 'error' }, changes: { state: 'ready', items: [] }, canPlan: null };

  const rows = homeRows(
    list.groups.flatMap((g) => g.services),
    input.today,
  );

  let changesFailed = false;
  let readsOk = 0;
  const changed = new Map<number, V3ChangeLogEntry[]>();
  await Promise.all(
    rows.map(async (row) => {
      const awareness = await v3GetChannelAwareness(row.id);
      if (!awareness.success) {
        changesFailed = true;
        return;
      }
      if (!awareness.available || !awareness.awareness?.hasUnseenChanges) {
        readsOk += 1;
        return;
      }
      const log = await v3GetChangeLog(row.id, {
        sinceRevision: awareness.awareness.seenMarker?.lastSeenRevision ?? 0,
        limit: 20,
      });
      if (!log.success) {
        changesFailed = true;
        return;
      }
      readsOk += 1;
      if (log.entries?.length) changed.set(row.id, log.entries);
    }),
  );

  const roleFor = new Map<number, string>();
  for (const a of input.assignments) {
    if (a.runsheet && a.status !== 'declined' && !roleFor.has(a.runsheet.channelId)) roleFor.set(a.runsheet.channelId, a.role);
  }

  const services: HomeService[] = rows.map((row) => {
    const entries = changed.get(row.id);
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
  });

  const changes: HomeChange[] = rows
    .filter((row) => changed.has(row.id))
    .map((row) => ({
      id: row.id,
      title: serviceRowTitle(row),
      summary: changeSummary(changed.get(row.id) as V3ChangeLogEntry[], now),
      href: `/services/${row.id}`,
    }));

  return {
    services: { state: 'ready', items: services },
    changes: !changesFailed
      ? { state: 'ready', items: changes }
      : readsOk
        ? { state: 'ready', items: changes, incomplete: true }
        : { state: 'error' },
    canPlan: list.canPlan,
  };
}
