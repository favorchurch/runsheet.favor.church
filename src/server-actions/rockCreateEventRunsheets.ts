'use server';

import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import { rockCreateServiceRunsheet } from '@/server-actions/rockCreateServiceRunsheet';
import { rockDuplicateServiceRunsheet } from '@/server-actions/rockDuplicateServiceRunsheet';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { formatWordyDate } from '@/lib/growRunsheets';
import { ALL_CAMPUSES, RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { runsheetEditCampuses } from '@/lib/runsheetChannelAccess';
import { isMasterTemplateName } from '@/lib/runsheetTemplate';
import { buildEventSessionTitle, findDuplicateSession, parseCampusLocalIsoDate } from '@/lib/runsheetEvents';

export interface RockCreateEventRunsheetsInput {
  campus: RunsheetCampusCode;
  title: string;
  /** Event date in any form `parseCampusLocalIsoDate` accepts, campus-local. */
  date: string;
  /** Session start times, e.g. `["9AM", "11:30AM"]`; one runsheet each. */
  sessionTimes: string[];
  /** Stored in the channel Description (the runsheet subtitle). */
  venue?: string;
  /** Later sessions copy the first session's program instead of the campus template. */
  copyFromFirst?: boolean;
}

export type EventSessionStatus = 'created' | 'existing' | 'failed';

export interface EventSessionResult {
  time: string;
  title: string;
  status: EventSessionStatus;
  id?: number;
  error?: string;
}

export interface RockCreateEventRunsheetsResult {
  success: boolean;
  sessions: EventSessionResult[];
  error?: string;
}

const RUNSHEET_CONTENT_CHANNEL_TYPE_ID = 13;
const MAX_SESSIONS = 12;
const RECENT_CHANNEL_SCAN = 200;
const CAMPUS_DENIAL = 'You are not authorized for this runsheet campus.';

/** The runsheet already holding this exact title, read fresh, or null. */
async function findChannelByExactName(title: string): Promise<ExistingChannel | null> {
  const rows = (await rockGet(
    '/ContentChannels',
    {
      $filter: `ContentChannelTypeId eq ${RUNSHEET_CONTENT_CHANNEL_TYPE_ID} and Name eq '${title.replace(/'/g, "''")}'`,
      $select: 'Id,Name',
      $top: 1,
    },
    true,
  )) as Array<{ Id: number; Name: string }> | null;
  return rows?.[0] ? { id: Number(rows[0].Id), name: rows[0].Name } : null;
}

interface ExistingChannel {
  id: number;
  name: string;
}

/**
 * Runsheet channels that could already hold one of this event's sessions:
 * those naming the event date, plus the most recent ones (covers titles whose
 * date is written another way). Fresh reads, so a retry sees the first try.
 */
async function fetchCandidateChannels(isoDate: string): Promise<ExistingChannel[]> {
  const escapedDate = formatWordyDate(isoDate).replace(/'/g, "''");
  const [byDate, recent] = (await Promise.all([
    rockGet(
      '/ContentChannels',
      {
        $filter: `ContentChannelTypeId eq ${RUNSHEET_CONTENT_CHANNEL_TYPE_ID} and substringof('${escapedDate}', Name)`,
        $select: 'Id,Name',
      },
      true,
    ),
    rockGet(
      '/ContentChannels',
      {
        $filter: `ContentChannelTypeId eq ${RUNSHEET_CONTENT_CHANNEL_TYPE_ID}`,
        $select: 'Id,Name',
        $orderby: 'Id desc',
        $top: RECENT_CHANNEL_SCAN,
      },
      true,
    ),
  ])) as Array<Array<{ Id: number; Name: string }> | null>;

  const byId = new Map<number, ExistingChannel>();
  for (const c of [...(byDate || []), ...(recent || [])]) {
    if (typeof c?.Name !== 'string' || isMasterTemplateName(c.Name)) continue;
    byId.set(Number(c.Id), { id: Number(c.Id), name: c.Name });
  }
  return [...byId.values()];
}

/**
 * Creates one Rock Runsheet ContentChannel per session of a non-Sunday event
 * through the existing create path. A session whose title already exists
 * (same campus, normalized title, date and time) is reported with its id and
 * never created twice, so re-submitting is safe. Never touches Rock
 * Schedules, event items or RSVP records.
 */
export async function rockCreateEventRunsheets(
  input: RockCreateEventRunsheetsInput,
): Promise<RockCreateEventRunsheetsResult> {
  const fail = (error: string): RockCreateEventRunsheetsResult => ({ success: false, sessions: [], error });
  try {
    const campus = input?.campus;
    if (!(RUNSHEET_CAMPUS_CODES as readonly string[]).includes(campus)) return fail('Invalid campus.');

    const times = Array.isArray(input.sessionTimes) ? input.sessionTimes : [];
    if (times.length === 0) return fail('Add at least one session time.');
    if (times.length > MAX_SESSIONS) return fail(`An event can have at most ${MAX_SESSIONS} sessions.`);

    const isoDate = parseCampusLocalIsoDate(String(input.date ?? ''), campus);
    if (!isoDate) return fail('Invalid event date.');

    const venue = input.venue?.trim() || undefined;

    // Build every title first: one invalid time rejects the whole request
    // before any Rock call. Times that normalize alike collapse to one session.
    const planned: Array<{ time: string; title: string }> = [];
    try {
      for (const time of times) {
        // The venue lives only in the channel Description, never in the
        // title, so changing or clearing it on a resubmit still matches.
        const title = buildEventSessionTitle({ campus, title: input.title, date: isoDate, time });
        if (!planned.some((p) => p.title === title)) planned.push({ time, title });
      }
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Invalid event.');
    }

    // Every session title must pass the shared edit gate before anything is
    // read or written; the campus must also sit in the caller's edit scope.
    const session = await getRockSession();
    for (const { title } of planned) {
      const access = await assertRunsheetEditAccess(session, title);
      if (!access.allowed) return fail(access.error || CAMPUS_DENIAL);
    }
    const editScope = runsheetEditCampuses(session);
    if (!editScope.includes(ALL_CAMPUSES) && !editScope.includes(campus)) return fail(CAMPUS_DENIAL);

    const existing = await fetchCandidateChannels(isoDate);
    const results: EventSessionResult[] = [];
    let source: Awaited<ReturnType<typeof rockGetRunsheetDetails>>['data'] | null = null;
    let sourceLoaded = false;

    for (const [index, { time, title }] of planned.entries()) {
      const duplicate = findDuplicateSession(title, existing);
      if (duplicate) {
        results.push({ time, title, status: 'existing', id: duplicate.id });
        continue;
      }

      const sourceId = input.copyFromFirst && index > 0 ? results[0]?.id : undefined;
      if (sourceId && !sourceLoaded) {
        sourceLoaded = true;
        const details = await rockGetRunsheetDetails(sourceId);
        source = details.success && details.data ? details.data : null;
      }
      const copying = Boolean(sourceId && source);

      // The duplicate path has no skipIfExists of its own: re-read the exact
      // title right before creating, so an overlapping retry that created it
      // since the scan above is reported instead of duplicated.
      const raced = copying ? await findChannelByExactName(title) : null;
      if (raced) {
        existing.push(raced);
        results.push({ time, title, status: 'existing', id: raced.id });
        continue;
      }

      const created = copying && source
        ? await rockDuplicateServiceRunsheet(
            title,
            RUNSHEET_CONTENT_CHANNEL_TYPE_ID,
            undefined,
            source.items,
            source.columns,
            venue,
            undefined,
            source.columnMetadata,
          )
        : await rockCreateServiceRunsheet(title, RUNSHEET_CONTENT_CHANNEL_TYPE_ID, undefined, { skipIfExists: true });

      if (!created.success || !created.id) {
        results.push({ time, title, status: 'failed', error: created.error || 'Failed to create runsheet.' });
        continue;
      }

      const skipped = 'skipped' in created && created.skipped === true;
      if (!skipped && venue && !copying) {
        // The template path has no subtitle parameter; the venue goes into
        // the existing Description field through the shared save path.
        const saved = await rockBulkSaveRunsheetItems(created.id, [], [], undefined, venue).catch(() => null);
        if (!saved?.success) console.warn('Could not store event venue on runsheet', created.id);
      }

      existing.push({ id: created.id, name: title });
      results.push({ time, title, status: skipped ? 'existing' : 'created', id: created.id });
    }

    return { success: results.every((r) => r.status !== 'failed'), sessions: results };
  } catch (err) {
    console.error('Error creating event runsheets:', err instanceof Error ? err.message : err);
    return fail('Failed to create event runsheets.');
  }
}
