/** Issue 543 C, design mock: Global runsheets as rows of one campus's own list, on that campus's clock. */
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { parseTimeToSortSignature } from '@/lib/runsheetDate';
import { SERVICE_GROUP_LABELS, SERVICE_GROUP_ORDER } from '@/lib/v3/services/serviceList';
import { globalRowMeta, manilaClockLine, toGlobalRow, type GlobalEventView } from '@/v3/services/global/model';
import type { ServiceGroupView, ServiceRowView } from '@/v3/services/model';

const key = (row: ServiceRowView) => (row.date ?? '9999') + '_' + (parseTimeToSortSignature(row.time) || '99');

export function withGlobalRows(groups: readonly ServiceGroupView[], events: readonly GlobalEventView[], campus: RunsheetCampusCode, now: Date): ServiceGroupView[] {
  const rows = events.filter((event) => event.runsheetId !== null).flatMap((event): ServiceRowView[] => {
    const row = toGlobalRow(event, campus, now);
    if (!row || row.group === 'archived') return [];
    return [{
      id: row.runsheetId as number, title: row.name, name: row.name, campus: null, kind: 'other', date: row.date, time: row.time, group: row.group,
      canEdit: event.canEdit, meta: globalRowMeta(row), youServeRole: row.youServeRole,
      flags: { youServe: row.youServe, changed: false, keyRolesUnfilled: false, teamOnly: null },
      global: { manila: row.away ? manilaClockLine(row) : undefined },
    }];
  });
  return SERVICE_GROUP_ORDER.map((group) => {
    const own = groups.find((g) => g.key === group)?.services ?? [];
    const more = rows.filter((row) => row.group === group);
    return { key: group, label: SERVICE_GROUP_LABELS[group], services: more.length ? [...own, ...more].sort((a, b) => key(a).localeCompare(key(b))) : own };
  }).filter((group) => group.services.length > 0);
}
