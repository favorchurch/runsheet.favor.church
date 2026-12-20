/**
 * Campus isolation for the runsheet feature.
 *
 * Runsheet channel names carry their campus as a prefix (e.g. `MNL Crowne //
 * August 9, 2026 // 10AM`), and Rock's own group structure already encodes
 * per-campus staff/volunteer scoping: Group 46 "Global Staff" is documented in
 * Rock itself as the only group whose membership grants cross-campus access,
 * with "Manila" / "Brisbane" / "Seoul" organizational folders beneath it for
 * each campus's staff role groups, and Ministry Teams (56) rooting the
 * per-campus volunteer team trees the same way. `rockResolveAccess` walks
 * that structure into `access.runsheetCampuses`; this module is the shared
 * vocabulary both that resolver and the runsheet list/detail actions check
 * against, so a channel's campus is read the same way everywhere.
 */

export type RunsheetCampusCode = 'MNL' | 'BNE' | 'SEL';

export const RUNSHEET_CAMPUS_CODES: RunsheetCampusCode[] = ['MNL', 'BNE', 'SEL'];

/** Present in `runsheetCampuses` for Global Staff / Rock Administration — bypasses all campus filtering. */
export const ALL_CAMPUSES = 'ALL';

const GLOBAL_TITLE_PREFIX_PATTERN = /^(?:global|glb)\b/i;

const CAMPUS_NAME_MARKERS: Record<RunsheetCampusCode, string[]> = {
  MNL: ['MNL', 'MANILA'],
  BNE: ['BNE', 'BRISBANE'],
  SEL: ['SEL', 'SEOUL'],
};

function hasCampusMarker(value: string, marker: string): boolean {
  return new RegExp(`\\b${marker}\\b`, 'i').test(value);
}

/** Return every distinct campus marker in a runsheet title. */
export function extractRunsheetCampuses(channelName: string): RunsheetCampusCode[] {
  if (!channelName) return [];
  const upper = channelName.toUpperCase();

  return RUNSHEET_CAMPUS_CODES.filter((code) =>
    CAMPUS_NAME_MARKERS[code].some((marker) => hasCampusMarker(upper, marker)),
  );
}

/**
 * Reads a single, unambiguous campus code from a runsheet channel name.
 * Substring matches such as `COUNSEL`/`VESSEL` do not count, and an
 * ambiguous title containing two campus markers fails closed.
 */
export function extractRunsheetCampus(channelName: string): RunsheetCampusCode | null {
  const campuses = extractRunsheetCampuses(channelName);
  return campuses.length === 1 ? campuses[0] : null;
}

/**
 * True when a runsheet title is explicitly Global (starts with `Global` or
 * `GLB` and carries no campus marker). An unlabeled campusless title is never
 * Global, and a title naming a campus (e.g. `MNL Global ...`) stays campus-scoped.
 */
export function isGlobalRunsheetTitle(channelName: string): boolean {
  if (!channelName) return false;
  return extractRunsheetCampuses(channelName).length === 0 && GLOBAL_TITLE_PREFIX_PATTERN.test(channelName.trim());
}

/**
 * True when a user whose access resolved to `runsheetCampuses` may see a
 * channel with this name. Channels with no recognizable campus marker are
 * excluded for campus-scoped users — an unlabeled channel isn't "visible to
 * everyone" by default, only to Global Staff / Rock Administration.
 */
export function canAccessRunsheetChannel(runsheetCampuses: string[] | undefined, channelName: string): boolean {
  const scope = runsheetCampuses || [];
  if (scope.includes(ALL_CAMPUSES)) return true;

  const campus = extractRunsheetCampus(channelName);
  return campus !== null && scope.includes(campus);
}

/** The concrete campus codes in a scope, without the `ALL` marker. */
export function scopeCampusCodes(runsheetCampuses: string[] | undefined): RunsheetCampusCode[] {
  return RUNSHEET_CAMPUS_CODES.filter((code) => (runsheetCampuses || []).includes(code));
}

/**
 * True when a scope may see a Rock category by name (e.g. `MNL | Sunday
 * Service`). A campus-marked category needs every campus it names in scope;
 * an unmarked one is shown to anyone holding at least one campus, because
 * the schedules behind it are resolved to the caller's own campus.
 */
export function canSeeRunsheetCategory(runsheetCampuses: string[] | undefined, categoryName: string): boolean {
  const scope = runsheetCampuses || [];
  if (scope.includes(ALL_CAMPUSES)) return true;

  const marked = extractRunsheetCampuses(categoryName);
  if (marked.length === 0) return scopeCampusCodes(scope).length > 0;
  return marked.every((campus) => scope.includes(campus));
}
