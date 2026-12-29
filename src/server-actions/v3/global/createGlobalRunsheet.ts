'use server';

import { CallerRefused } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { extractRunsheetCampuses } from '@/lib/runsheetCampus';
import { canEditGlobalRunsheet, canEditRunsheetChannel } from '@/lib/runsheetChannelAccess';
import { isMasterTemplateName } from '@/lib/runsheetTemplate';
import { expandIcalOccurrences } from '@/lib/scheduleOccurrences';
import {
  buildGlobalChannelDescription,
  buildGlobalRunsheetTitle,
  formatFavorTimeString,
  globalRunsheetGuid,
  globalTitlePrefix,
  hasActiveFillToken,
  isStaleFillToken,
  isValidIsoDate,
  parseGlobalChannelCreator,
} from '@/lib/v3/global';
import { rockDelete, rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import { callerRefusal } from '@/server-actions/v3/plan/callerRefusal';
import { extractActorFromSession } from '@/server-actions/v3/internal/channelAccess';
import type { RunsheetItemRow } from '@/types/Runsheet';
import {
  chunk,
  effectiveScheduleFromDate,
  fetchGlobalSchedules,
  globalTitleOwnersOnDate,
  resolveGlobalScheduleTime24,
} from './rockGlobalSchedules';

const RUNSHEET_CONTENT_CHANNEL_TYPE_ID = 13;
const ITEM_DELETE_BATCH_SIZE = 5;

export type GlobalStartFrom =
  | { kind: 'empty' }
  | { kind: 'template'; templateId: number };

export interface CreateGlobalRunsheetInput {
  scheduleId: number;
  /** Occurrence date in Asia/Manila (YYYY-MM-DD). */
  date: string;
  startFrom: GlobalStartFrom;
}

export type CreateGlobalRunsheetResult =
  | {
      ok: true;
      status: 'created';
      channelId: number;
      title: string;
      guid: string;
      createdBy: string;
    }
  | {
      ok: true;
      status: 'already-created';
      channelId: number;
      title: string;
      guid: string;
      createdBy: string | null;
    }
  | {
      ok: false;
      code: 'unauthorized' | 'forbidden' | 'validation' | 'not-found' | 'rock-error';
      error: string;
    };

interface ExistingGlobalChannelRow {
  Id: number;
  Name: string;
  Guid?: string | null;
  Description?: string | null;
  ForeignId?: number | string | null;
  CreatedDateTime?: string | null;
  ModifiedDateTime?: string | null;
}

const BEING_CREATED_ERROR = 'This Global runsheet is being created. Try again shortly.';

// A duplicate create waits this long for the first creator's template seed to finish, so it can
// report the first creator instead of a generic failure. Seeding takes seconds in practice.
const FILL_WAIT_ATTEMPTS = 10;
const FILL_WAIT_INTERVAL_MS = 1000;

const isFillInProgress = (row: ExistingGlobalChannelRow | null): boolean =>
  !!row && hasActiveFillToken(row) && !isStaleFillToken(row);

/**
 * Polls a channel that another request is still seeding until its fill token clears, it goes
 * stale, or it disappears (the first creator rolled back). Returns the latest row, which may
 * still be in progress after the wait budget.
 */
async function waitForFillToSettle(
  row: ExistingGlobalChannelRow,
  guid: string,
): Promise<ExistingGlobalChannelRow | null> {
  let current: ExistingGlobalChannelRow | null = row;
  for (let attempt = 0; attempt < FILL_WAIT_ATTEMPTS && isFillInProgress(current); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, FILL_WAIT_INTERVAL_MS));
    current = await findGlobalChannelByGuid(guid);
  }
  return current;
}

function createFillToken(): number {
  return Math.floor(Math.random() * 0x7fffffff) + 1;
}

async function clearFillToken(channelId: number): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await rockPatch(`/ContentChannels/${channelId}`, { ForeignId: null });
      return;
    } catch (error) {
      if (attempt >= 3) throw error;
    }
  }
}

async function findGlobalChannelByGuid(guid: string): Promise<ExistingGlobalChannelRow | null> {
  const rows = (await rockGet(
    '/ContentChannels',
    {
      $filter: `ContentChannelTypeId eq ${RUNSHEET_CONTENT_CHANNEL_TYPE_ID} and Guid eq guid'${guid}'`,
      $select: 'Id,Name,Guid,Description,ForeignId,CreatedDateTime,ModifiedDateTime',
      $top: 1,
    },
    true,
    { mustBeList: true },
  )) as ExistingGlobalChannelRow[] | null;
  return rows?.[0] ?? null;
}

async function findGlobalChannelByTitle(title: string): Promise<ExistingGlobalChannelRow | null> {
  const escaped = title.replace(/'/g, "''");
  const rows = (await rockGet(
    '/ContentChannels',
    {
      $filter: `ContentChannelTypeId eq ${RUNSHEET_CONTENT_CHANNEL_TYPE_ID} and Name eq '${escaped}'`,
      $select: 'Id,Name,Guid,Description,ForeignId,CreatedDateTime,ModifiedDateTime',
      $top: 1,
    },
    true,
    { mustBeList: true },
  )) as ExistingGlobalChannelRow[] | null;
  return rows?.[0] ?? null;
}

function prepareTemplateRows(items: RunsheetItemRow[]): RunsheetItemRow[] {
  const stamp = Date.now();
  return items
    .filter((row) => !row.isDeleted && !(row.title && row.title.startsWith('Roster:')))
    .map((row, idx) => ({
      ...row,
      id: `new_${idx}_${stamp}`,
      isNew: true,
      changedKeys: undefined,
      order: idx + 1,
      attributeValues: { ...row.attributeValues, [SIBLINGKEY_ATTRIBUTE_KEY]: '' },
    }));
}

function extractCreatedId(result: unknown): number {
  const raw =
    result && typeof result === 'object'
      ? (result as { Id?: unknown; id?: unknown }).Id ?? (result as { id?: unknown }).id
      : result;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : NaN;
}

/**
 * Deletes any partially seeded ContentChannelItems and then the just-created
 * ContentChannel so a seeding failure leaves nothing behind in Rock.
 * Returns true when cleanup completed, false if any Rock delete failed.
 */
async function rollbackCreatedChannel(channelId: number): Promise<boolean> {
  try {
    const items = (await rockGet(
      '/ContentChannelItems',
      {
        $filter: `ContentChannelId eq ${channelId}`,
        $select: 'Id',
        $top: 5000,
      },
      true,
      { mustBeList: true },
    )) as Array<{ Id?: number }> | null;

    if (!items || items.some((item) => !item || typeof item.Id !== 'number' || !Number.isSafeInteger(item.Id) || item.Id <= 0)) {
      throw new Error('Invalid Rock response: /ContentChannelItems');
    }
    const itemIds = items.map((item) => item.Id as number);

    for (const batch of chunk(itemIds, ITEM_DELETE_BATCH_SIZE)) {
      await Promise.all(
        batch.map((itemId) => rockDelete(`/ContentChannelItems/${itemId}`, undefined, [404])),
      );
    }

    await rockDelete(`/ContentChannels/${channelId}`, undefined, [404]);
    return true;
  } catch (rollbackError) {
    console.error('[v3/global] failed to roll back Global runsheet channel after seed failure', {
      channelId,
      error: rollbackError instanceof Error ? rollbackError.message : rollbackError,
    });
    return false;
  }
}

/**
 * Creates one shared Global runsheet for `(scheduleId, manilaDate)`.
 *
 * - Refuses anyone without runsheet edit on at least one campus (including ALL edit).
 * - Requires the schedule to descend from Rock category 644 (All Events -> Global).
 * - Uses a deterministic Guid for `(scheduleId, manilaDate)` so concurrent or repeated
 *   creates never produce a second runsheet and return `already-created` with the first
 *   creator's name.
 * - Seeds from Empty or from a template the editor can already use.
 * - Any Rock failure returns refused with nothing created.
 */
export async function createGlobalRunsheet(
  input: CreateGlobalRunsheetInput,
): Promise<CreateGlobalRunsheetResult> {
  let session: Awaited<ReturnType<typeof getRockSession>>;
  try {
    session = await getRockSession();
  } catch {
    return { ok: false, code: 'unauthorized', error: 'Unauthorized: Authentication required.' };
  }

  if (!canEditGlobalRunsheet(session)) {
    return {
      ok: false,
      code: 'forbidden',
      error: 'You do not have permission to create a Global runsheet.',
    };
  }

  const actor = extractActorFromSession(session);
  if (!actor) {
    return {
      ok: false,
      code: 'unauthorized',
      error: 'Unauthorized: Could not identify your Rock person record.',
    };
  }

  if (!input || !Number.isSafeInteger(input.scheduleId) || input.scheduleId <= 0) {
    return { ok: false, code: 'validation', error: 'Invalid Global schedule id.' };
  }
  if (typeof input.date !== 'string' || !isValidIsoDate(input.date)) {
    return { ok: false, code: 'validation', error: 'Invalid occurrence date (expected YYYY-MM-DD in Asia/Manila).' };
  }
  if (
    !input.startFrom ||
    (input.startFrom.kind !== 'empty' &&
      (input.startFrom.kind !== 'template' ||
        !Number.isSafeInteger(input.startFrom.templateId) ||
        input.startFrom.templateId <= 0))
  ) {
    return { ok: false, code: 'validation', error: 'Invalid starting runsheet option.' };
  }

  try {
    // 1. Verify the schedule belongs to the Global (644) category tree and occurs on input.date.
    const schedules = await fetchGlobalSchedules({ noCache: true, activeOnly: true });
    const schedule = schedules.find((s) => s.id === input.scheduleId);
    if (!schedule) {
      return { ok: false, code: 'not-found', error: 'This Global event schedule was not found.' };
    }

    if (extractRunsheetCampuses(globalTitlePrefix(schedule.name)).length > 0) {
      return {
        ok: false,
        code: 'validation',
        error: 'Global schedule name must not contain a campus code.',
      };
    }

    const effectiveFrom = effectiveScheduleFromDate(schedule, input.date);
    const occMatch = expandIcalOccurrences(
      schedule.iCalendarContent,
      effectiveFrom,
      schedule.effectiveEndDate,
      10,
    ).find((o) => o.date === input.date);
    if (!occMatch) {
      return {
        ok: false,
        code: 'validation',
        error: 'This Global event schedule does not occur on the selected date.',
      };
    }

    // 2. Load and authorize the chosen template BEFORE any Rock write.
    let seedRows: RunsheetItemRow[] = [];
    if (input.startFrom.kind === 'template') {
      const templateDetails = await rockGetRunsheetDetails(input.startFrom.templateId);
      if (!templateDetails.success || !templateDetails.data) {
        if (templateDetails.error === 'Runsheet not found.') {
          return {
            ok: false,
            code: 'forbidden',
            error: 'You do not have access to use this template.',
          };
        }
        return {
          ok: false,
          code: 'rock-error',
          error: 'Could not load the selected template from Rock.',
        };
      }
      if (!isMasterTemplateName(templateDetails.data.name)) {
        return {
          ok: false,
          code: 'validation',
          error: 'The selected runsheet is not a template.',
        };
      }
      if (!canEditRunsheetChannel(session, templateDetails.data.name, [])) {
        return {
          ok: false,
          code: 'forbidden',
          error: 'You do not have access to use this template.',
        };
      }
      seedRows = prepareTemplateRows(templateDetails.data.items);
    }

    // 3. Resolve Manila start time, deterministic Guid, and canonical title.
    const time24 = resolveGlobalScheduleTime24(schedule, occMatch.time);
    const manilaTimeLabel = formatFavorTimeString(time24) || '6PM';

    const guid = globalRunsheetGuid(schedule.id, input.date);
    const title = buildGlobalRunsheetTitle(schedule.name, input.date, manilaTimeLabel);

    const editGate = await assertRunsheetEditAccess(session, title);
    if (!editGate.allowed) {
      return {
        ok: false,
        code: 'forbidden',
        error: editGate.error || 'You do not have permission to create a Global runsheet.',
      };
    }

    const refused = callerRefusal({ method: 'POST', path: '/ContentChannels' });
    if (refused) return { ok: false, code: 'forbidden', error: refused };

    // 4. Existence check on deterministic Guid (with canonical title fallback) before POSTing.
    // The title omits the schedule id, so it only stands in for identity when no other
    // Global schedule produces the same title on this date.
    let existing = await findGlobalChannelByGuid(guid);
    if (!existing) {
      if ((globalTitleOwnersOnDate(schedules, input.date).get(title.toLowerCase())?.size ?? 0) > 1) {
        return {
          ok: false,
          code: 'validation',
          error:
            'Another Global event has the same name and time on this date, so its runsheet cannot be told apart. Rename one of the Global schedules in Rock and try again.',
        };
      }
      existing = await findGlobalChannelByTitle(title);
    }
    if (isFillInProgress(existing)) {
      // Another request is seeding this exact occurrence: wait so we can report its creator.
      existing = await waitForFillToSettle(existing as ExistingGlobalChannelRow, guid);
      if (isFillInProgress(existing)) {
        return { ok: false, code: 'rock-error', error: BEING_CREATED_ERROR };
      }
    }
    if (existing && hasActiveFillToken(existing)) {
      // A crashed seed left a half-filled channel behind: roll it back and create afresh.
      if (!(await rollbackCreatedChannel(Number(existing.Id)))) {
        return {
          ok: false,
          code: 'rock-error',
          error: 'A previous attempt to create this Global runsheet did not finish, and cleanup failed. Please contact an admin before retrying.',
        };
      }
      existing = null;
    }
    if (existing) {
      return {
        ok: true,
        status: 'already-created',
        channelId: Number(existing.Id),
        title: existing.Name,
        guid: existing.Guid || guid,
        createdBy: parseGlobalChannelCreator(existing.Description),
      };
    }

    // 5. Create the single shared ContentChannel with deterministic Guid.
    // When seeding from a non-empty template, stamp a per-request ForeignId fill token
    // until seeding completes so concurrent readers never observe an unseeded channel
    // and a dropped POST response can still recover and finish seeding.
    const needsSeeding = input.startFrom.kind === 'template' && seedRows.length > 0;
    const fillToken = needsSeeding ? createFillToken() : null;

    let channelId = NaN;
    try {
      const createdResult = await rockPost('/ContentChannels', {
        Name: title,
        ContentChannelTypeId: RUNSHEET_CONTENT_CHANNEL_TYPE_ID,
        Guid: guid,
        Description: buildGlobalChannelDescription(actor.displayName),
        ...(fillToken !== null ? { ForeignId: fillToken } : {}),
        RequiresApproval: false,
        IsIndexEnabled: true,
        EnablePersonalization: true,
        IsStructuredContent: true,
        ItemsManuallyOrdered: true,
      });
      channelId = extractCreatedId(createdResult);
    } catch (postError) {
      // Handle concurrent create race or dropped response after Rock committed the POST.
      let raced: ExistingGlobalChannelRow | null = null;
      try {
        raced = await findGlobalChannelByGuid(guid);
      } catch {
        // Preserve the POST failure.
      }
      if (raced) {
        if (fillToken !== null && Number(raced.ForeignId) === fillToken) {
          channelId = extractCreatedId(raced.Id);
        } else {
          const settled = hasActiveFillToken(raced) ? await waitForFillToSettle(raced, guid) : raced;
          if (!settled || hasActiveFillToken(settled)) {
            return { ok: false, code: 'rock-error', error: BEING_CREATED_ERROR };
          }
          return {
            ok: true,
            status: 'already-created',
            channelId: Number(settled.Id),
            title: settled.Name,
            guid,
            createdBy: parseGlobalChannelCreator(settled.Description),
          };
        }
      } else {
        throw postError;
      }
    }

    if (Number.isNaN(channelId)) {
      let orphaned: ExistingGlobalChannelRow | null = null;
      try {
        orphaned = await findGlobalChannelByGuid(guid);
      } catch {
        // Best-effort orphan check.
      }
      const orphanedId = orphaned ? extractCreatedId(orphaned.Id) : NaN;
      if (
        orphaned &&
        !Number.isNaN(orphanedId) &&
        (fillToken === null || Number(orphaned.ForeignId) === fillToken)
      ) {
        await rollbackCreatedChannel(orphanedId);
      }
      return {
        ok: false,
        code: 'rock-error',
        error: 'Rock did not return a valid runsheet id.',
      };
    }

    // 6. Seed template rows when requested (Empty starts with no rows).
    // If seeding or clearing the fill token fails, roll back the just-created channel and refuse.
    if (needsSeeding) {
      let seedOk = false;
      try {
        const saved = await rockBulkSaveRunsheetItems(channelId, seedRows, []);
        if (saved?.success) {
          await clearFillToken(channelId);
          seedOk = true;
        }
      } catch (seedError) {
        console.error('[v3/global] template seeding threw for new Global runsheet', {
          channelId,
          error: seedError instanceof Error ? seedError.message : seedError,
        });
      }
      if (!seedOk) {
        const rolledBack = await rollbackCreatedChannel(channelId);
        return {
          ok: false,
          code: 'rock-error',
          error: rolledBack
            ? 'Could not apply template items to the Global runsheet. Nothing was created; please try again.'
            : 'Could not apply template items to the Global runsheet, and automatic cleanup failed. Please contact an admin before retrying.',
        };
      }
    }

    return {
      ok: true,
      status: 'created',
      channelId,
      title,
      guid,
      createdBy: actor.displayName,
    };
  } catch (error) {
    if (error instanceof CallerRefused) return { ok: false, code: 'forbidden', error: error.message };
    console.error('[v3/global] createGlobalRunsheet failed', error instanceof Error ? error.message : error);
    return {
      ok: false,
      code: 'rock-error',
      error: 'Could not create the Global runsheet in Rock. Please try again.',
    };
  }
}
