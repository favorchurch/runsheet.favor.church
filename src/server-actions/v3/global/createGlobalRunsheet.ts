'use server';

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
  isValidIsoDate,
  parseGlobalChannelCreator,
} from '@/lib/v3/global';
import { rockGet, rockPost } from '@/server-actions/internal/rockFetch';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import { extractActorFromSession } from '@/server-actions/v3/internal/channelAccess';
import type { RunsheetItemRow } from '@/types/Runsheet';
import { fetchGlobalSchedules, resolveGlobalScheduleTime24 } from './rockGlobalSchedules';

const RUNSHEET_CONTENT_CHANNEL_TYPE_ID = 13;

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
}

async function findGlobalChannelByGuid(guid: string): Promise<ExistingGlobalChannelRow | null> {
  const rows = (await rockGet(
    '/ContentChannels',
    {
      $filter: `ContentChannelTypeId eq ${RUNSHEET_CONTENT_CHANNEL_TYPE_ID} and Guid eq guid'${guid}'`,
      $select: 'Id,Name,Guid,Description',
      $top: 1,
    },
    true,
  )) as ExistingGlobalChannelRow[] | null;
  return rows?.[0] ?? null;
}

async function findGlobalChannelByTitle(title: string): Promise<ExistingGlobalChannelRow | null> {
  const escaped = title.replace(/'/g, "''");
  const rows = (await rockGet(
    '/ContentChannels',
    {
      $filter: `ContentChannelTypeId eq ${RUNSHEET_CONTENT_CHANNEL_TYPE_ID} and Name eq '${escaped}'`,
      $select: 'Id,Name,Guid,Description',
      $top: 1,
    },
    true,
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
    // 1. Verify the schedule belongs to the Global (644) category tree.
    const schedules = await fetchGlobalSchedules({ noCache: true, activeOnly: true });
    const schedule = schedules.find((s) => s.id === input.scheduleId);
    if (!schedule) {
      return { ok: false, code: 'not-found', error: 'This Global event schedule was not found.' };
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
    if (extractRunsheetCampuses(globalTitlePrefix(schedule.name)).length > 0) {
      return {
        ok: false,
        code: 'validation',
        error: 'Global schedule name must not contain a campus code.',
      };
    }

    const occMatch = expandIcalOccurrences(
      schedule.iCalendarContent,
      input.date,
      schedule.effectiveEndDate,
      10,
    ).find((o) => o.date === input.date);
    const time24 = resolveGlobalScheduleTime24(schedule, occMatch?.time);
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

    // 4. Existence check on deterministic Guid (with canonical title fallback) before POSTing.
    const existing = (await findGlobalChannelByGuid(guid)) ?? (await findGlobalChannelByTitle(title));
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
    let createdResult: unknown;
    try {
      createdResult = await rockPost('/ContentChannels', {
        Name: title,
        ContentChannelTypeId: RUNSHEET_CONTENT_CHANNEL_TYPE_ID,
        Guid: guid,
        Description: buildGlobalChannelDescription(actor.displayName),
        RequiresApproval: false,
        IsIndexEnabled: true,
        EnablePersonalization: true,
        IsStructuredContent: true,
        ItemsManuallyOrdered: true,
      });
    } catch (postError) {
      // Handle concurrent create race: if another request just created the same Guid,
      // return already-created with the first creator's name.
      let raced: ExistingGlobalChannelRow | null = null;
      try {
        raced = await findGlobalChannelByGuid(guid);
      } catch {
        // Preserve the POST failure.
      }
      if (raced) {
        return {
          ok: true,
          status: 'already-created',
          channelId: Number(raced.Id),
          title: raced.Name,
          guid,
          createdBy: parseGlobalChannelCreator(raced.Description),
        };
      }
      throw postError;
    }

    const channelId = extractCreatedId(createdResult);
    if (Number.isNaN(channelId)) {
      return {
        ok: false,
        code: 'rock-error',
        error: 'Rock did not return a valid runsheet id.',
      };
    }

    // 6. Seed template rows when requested (Empty starts with no rows).
    if (input.startFrom.kind === 'template' && seedRows.length > 0) {
      const saved = await rockBulkSaveRunsheetItems(channelId, seedRows, []);
      if (!saved.success) {
        console.warn('[v3/global] template items not applied to new Global runsheet', { channelId });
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
    console.error('[v3/global] createGlobalRunsheet failed', error instanceof Error ? error.message : error);
    return {
      ok: false,
      code: 'rock-error',
      error: 'Could not create the Global runsheet in Rock. Please try again.',
    };
  }
}
