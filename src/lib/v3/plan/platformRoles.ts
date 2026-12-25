import type { PlanActivity } from './types';

export interface PlatformRole {
  label: string;
  value: string;
}

/** Rows the platform roles are read from, matched by title the way the classic runsheet did. */
const PLATFORM_ROLE_ROWS: { label: string; queries: string[]; text?: boolean }[] = [
  { label: 'Runsheet Huddle', queries: ['runsheet huddle'] },
  { label: 'Huddle Hype', queries: ['all-in huddle', 'huddle hype'] },
  { label: 'MC 1', queries: ['mc1', 'mc 1'] },
  { label: 'MC 2', queries: ['mc2', 'mc 2'] },
  { label: 'Preacher', queries: ['sermon', 'preacher'] },
  { label: 'Wrap/Up Announcements', queries: ['wrap-up', 'wrap/up', 'announcements'], text: true },
];

/**
 * The platform roles block of the PDF (Runsheet Huddle, Huddle Hype, MC 1, MC 2, Preacher,
 * Wrap/Up Announcements), read from the full activity list so a team view cannot empty it.
 * People are every person column of the first matching row; the wrap-up value is its detail text.
 * A section heading is never that row (runsheet 255): "Sermon" above "Sermon" reads the activity.
 */
export function computePlanPlatformRoles(activities: readonly PlanActivity[], plainText: (html: string) => string): PlatformRole[] {
  const findRow = (queries: string[]) =>
    activities.find((activity) => {
      if (activity.section) return false;
      const title = (activity.titleText || plainText(activity.title)).toLowerCase();
      return queries.some((query) => title.includes(query));
    });
  return PLATFORM_ROLE_ROWS.map(({ label, queries, text }) => {
    const row = findRow(queries);
    if (!row) return { label, value: '' };
    if (text) return { label, value: plainText((row.detail || row.titleText || row.title).trim()) };
    const names = row.people.flatMap((cell) => cell.names).filter((name, index, all) => name && all.indexOf(name) === index);
    return { label, value: names.join(', ') };
  });
}
