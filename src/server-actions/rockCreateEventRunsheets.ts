'use server';

import { callerRefusal } from '@/server-actions/v3/plan/callerRefusal';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { SIGNED_OUT_SAVE_MESSAGE, sessionOrSignedOut } from '@/lib/signedOut';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import { createServiceRunsheetInternal } from '@/server-actions/internal/createServiceRunsheet';
import { duplicateServiceRunsheetInternal } from '@/server-actions/internal/duplicateServiceRunsheet';
import { readEventChannel } from '@/server-actions/internal/eventChannelCreate';
import { eventSessionGuid } from '@/lib/eventRunsheetIdentity';
import { randomInt, randomUUID } from 'crypto';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { formatWordyDate } from '@/lib/growRunsheets';
import { ALL_CAMPUSES, RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { runsheetEditCampuses } from '@/lib/runsheetChannelAccess';
import { isMasterTemplateName } from '@/lib/runsheetTemplate';
import { buildEventSessionTitle, findDuplicateSession, normalizeEventTitle, parseCampusLocalIsoDate } from '@/lib/runsheetEvents';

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
const STILL_FILLING = 'The first session is still being populated. Retry shortly.';
const NOT_READ = 'The first session could not be read. Try again shortly.';

interface ExistingChannel {
  id: number;
  name: string;
  eventId?: string | null;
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
        $select: 'Id,Name,ForeignGuid',
      },
      true,
      { mustBeList: true },
    ),
    rockGet(
      '/ContentChannels',
      {
        $filter: `ContentChannelTypeId eq ${RUNSHEET_CONTENT_CHANNEL_TYPE_ID}`,
        $select: 'Id,Name,ForeignGuid',
        $orderby: 'Id desc',
        $top: RECENT_CHANNEL_SCAN,
      },
      true,
      { mustBeList: true },
    ),
  ])) as Array<Array<{ Id: number; Name: string; ForeignGuid?: string | null }> | null>;

  const byId = new Map<number, ExistingChannel>();
  for (const c of [...(byDate || []), ...(recent || [])]) {
    if (typeof c?.Name !== 'string' || isMasterTemplateName(c.Name)) continue;
    byId.set(Number(c.Id), { id: Number(c.Id), name: c.Name, eventId: c.ForeignGuid });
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

    // Duplicate matching and the session identity both read the normalized
    // title, so a title with no letters or digits could never be matched again.
    if (!normalizeEventTitle(String(input.title ?? ''), campus)) return fail('Event title needs at least one letter or number.');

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
    const session = await sessionOrSignedOut(getRockSession);
    if (!session) return fail(SIGNED_OUT_SAVE_MESSAGE);
    for (const { title } of planned) {
      const access = await assertRunsheetEditAccess(session, title);
      if (!access.allowed) return fail(access.error || CAMPUS_DENIAL);
    }
    const editScope = runsheetEditCampuses(session);
    if (!editScope.includes(ALL_CAMPUSES) && !editScope.includes(campus)) return fail(CAMPUS_DENIAL);

    const refused = callerRefusal({ method: 'POST', path: '/ContentChannels' });
    if (refused) return fail(refused);

    const existing = await fetchCandidateChannels(isoDate);
    const indexed = planned.map((item, index) => ({
      ...item, index,
      guid: eventSessionGuid({ campus, title: input.title, date: isoDate, time: item.time }),
    })).sort((a, b) => a.guid.localeCompare(b.guid));
    const order = [...indexed];
    // Rock's ForeignId is a signed integer; zero and null mean not filling.
    const fillToken = randomInt(1, 2147483648);
    const results: EventSessionResult[] = new Array(planned.length);
    // The same session set always claims the same first channel, irrespective of input order.
    let eventId: string;
    let source: Awaited<ReturnType<typeof rockGetRunsheetDetails>>['data'] | null = null;
    let sourceLoaded = false;
    let sourceError: string | null = null;
    let seedId: number | undefined;
    const prioritizeFirst = (current: typeof order[number]) => {
      const currentIndex = order.indexOf(current);
      const firstIndex = order.findIndex((entry) => entry.index === 0);
      if (firstIndex > currentIndex + 1) {
        const [first] = order.splice(firstIndex, 1);
        order.splice(currentIndex + 1, 0, first);
      }
    };

    const loadSource = async (id: number) => {
      const readChannel = async () => {
        const path = `/ContentChannels/${id}`;
        const value: unknown = await rockGet(path, undefined, true);
        if (!value || typeof value !== 'object' || Array.isArray(value) || (value as { Id?: unknown }).Id !== id) {
          throw new Error(`Invalid Rock response: ${path}`);
        }
        return value as { ForeignId?: string | number | null };
      };
      let channel = await readChannel();
      const pending = () => channel?.ForeignId != null && Number(channel.ForeignId) !== 0;
      for (let n = 0; pending() && n < 40; n++) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        channel = await readChannel();
      }
      if (pending()) return STILL_FILLING;
      const details = await rockGetRunsheetDetails(id);
      if (!details.success || !details.data) return NOT_READ;
      sourceLoaded = true;
      source = details.data;
      return null;
    };
    // Candidate scans can miss old channels whose dates were reformatted.
    // Discover every session's identity before choosing the shared event id.
    for (const item of indexed) {
      if (findDuplicateSession(item.title, existing)) continue;
      for (let slot = 0; slot < 256; slot++) {
        const guid = eventSessionGuid({ campus, title: input.title, date: isoDate, time: item.time }, slot);
        const row = await readEventChannel(guid);
        if (!row) break;
        if (findDuplicateSession(item.title, row.Name)) {
          existing.push({ id: row.Id, name: row.Name, eventId: row.ForeignGuid });
          break;
        }
      }
    }
    const existingFirst = input.copyFromFirst ? findDuplicateSession(planned[0].title, existing) : null;
    eventId = indexed.map((item) => findDuplicateSession(item.title, existing)?.eventId).find(Boolean) || randomUUID();
    if (existingFirst) sourceError = await loadSource(existingFirst.id);
    // With every session already in Rock there is nothing to copy, so an
    // unreadable first session is no reason to report a failure.
    const allExist = planned.every(({ title }) => findDuplicateSession(title, existing));
    if (sourceError && !(allExist && sourceError === NOT_READ)) {
      const error = sourceError;
      return {
        success: false,
        sessions: planned.map(({ time, title }) => {
          const found = findDuplicateSession(title, existing);
          return found
            ? { time, title, status: 'existing' as const, id: found.id }
            : { time, title, status: 'failed' as const, error };
        }),
      };
    }

    // When the first session in order cannot be created, later ones are not
    // attempted, but a session already found in Rock keeps its id.
    const abandonRest = () => {
      for (const rest of order.slice(1)) {
        if (results[rest.index]) continue;
        const found = findDuplicateSession(rest.title, existing);
        results[rest.index] = found
          ? { time: rest.time, title: rest.title, status: 'existing', id: found.id }
          : { time: rest.time, title: rest.title, status: 'failed', error: 'The first session could not be created.' };
      }
    };

    for (const item of order) {
      const { time, title, index } = item;
      let duplicate = findDuplicateSession(title, existing);
      let guid = item.guid;
      let slot = 0;
      if (!duplicate) {
        // A renamed/moved channel retains its original Guid. Probe deterministic
        // alternate slots so all competing submissions pick the same free slot.
        for (let attempt = 0; ; attempt++) {
          if (attempt >= 256) throw new Error('Too many occupied event identity slots.');
          slot = attempt;
          guid = eventSessionGuid({ campus, title: input.title, date: isoDate, time }, slot);
          const occupant = await readEventChannel(guid);
          if (!occupant) break;
          if (findDuplicateSession(title, occupant.Name)) {
            duplicate = { id: occupant.Id, name: occupant.Name, eventId: occupant.ForeignGuid };
            break;
          }
        }
      }
      if (duplicate) {
        if (duplicate.eventId) {
          eventId = duplicate.eventId;
          prioritizeFirst(item);
        }
        results[index] = { time, title, status: 'existing', id: duplicate.id };
        continue;
      }

      if (input.copyFromFirst && sourceError) {
        results[index] = { time, title, status: 'failed', error: sourceError };
        continue;
      }

      // Copy only from the first input session. A pending marker means another
      // request is still writing it; never clone its incomplete program.
      const first = results[0];
      if (input.copyFromFirst && index !== 0 && first?.id && !sourceLoaded) {
        sourceError ??= await loadSource(first.id);
        if (sourceError) {
          results[index] = { time, title, status: 'failed', error: sourceError };
          continue;
        }
      }
      // If a newly created anchor precedes the user's first session, copy its
      // completed template into that first session so both share one program.
      const copyAnchor = input.copyFromFirst && index === 0 && seedId !== undefined;
      if (copyAnchor && !sourceLoaded) {
        sourceError ??= await loadSource(seedId!);
        if (sourceError) {
          results[index] = { time, title, status: 'failed', error: sourceError };
          continue;
        }
      }
      const copySource = source as NonNullable<Awaited<ReturnType<typeof rockGetRunsheetDetails>>['data']> | null;
      let identity = { guid, eventId, fillToken, venue };
      let created: Awaited<ReturnType<typeof createServiceRunsheetInternal>> | Awaited<ReturnType<typeof duplicateServiceRunsheetInternal>>;
      try {
        for (let attempt = 0; ; attempt++) {
          if (attempt >= 256) throw new Error('Too many occupied event identity slots.');
          created = input.copyFromFirst && (index !== 0 || copyAnchor) && copySource
        ? await duplicateServiceRunsheetInternal(title, RUNSHEET_CONTENT_CHANNEL_TYPE_ID, undefined,
            copySource.items, copySource.columns, venue, undefined, copySource.columnMetadata, identity)
        : await createServiceRunsheetInternal(title, RUNSHEET_CONTENT_CHANNEL_TYPE_ID, undefined, undefined, identity);
          if (!created.eventChannel || findDuplicateSession(title, created.eventChannel.Name)) break;
          // The occupied channel moved after our read. Continue at the next
          // deterministic slot instead of adopting the wrong runsheet.
          for (slot++; slot < 256; slot++) {
            guid = eventSessionGuid({ campus, title: input.title, date: isoDate, time }, slot);
            const row = await readEventChannel(guid);
            if (!row || findDuplicateSession(title, row.Name)) break;
          }
          if (slot >= 256) throw new Error('Too many occupied event identity slots.');
          identity = { guid, eventId, fillToken, venue };
        }
      } catch (err) {
        console.error('Error creating event session:', err instanceof Error ? err.message : err);
        results[index] = { time, title, status: 'failed', error: 'Failed to create runsheet.' };
        if (item === order[0]) {
          abandonRest();
          break;
        }
        continue;
      }
      if (copyAnchor) { sourceLoaded = false; source = null; }
      if (!created.success || !created.id) {
        results[index] = { time, title, status: 'failed', error: created.error || 'Failed to create runsheet.' };
        if (item === order[0]) {
          abandonRest();
          break;
        }
        continue;
      }
      const skipped = created.skipped === true;
      const winner = created.eventChannel;
      if (winner?.ForeignGuid) eventId = winner.ForeignGuid;
      existing.push({ id: created.id, name: title, eventId });
      if (index !== 0 && !results[0] && (!skipped || created.recovered)) seedId = created.id;
      prioritizeFirst(item);
      results[index] = { time, title, status: skipped ? 'existing' : 'created', id: created.id };
    }

    return { success: results.every((r) => r.status !== 'failed'), sessions: results };
  } catch (err) {
    console.error('Error creating event runsheets:', err instanceof Error ? err.message : err);
    return fail('Failed to create event runsheets.');
  }
}
