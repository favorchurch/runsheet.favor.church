'use server';

import { callerRefusal } from '@/server-actions/v3/plan/callerRefusal';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { SIGNED_OUT_SAVE_MESSAGE, sessionOrSignedOut } from '@/lib/signedOut';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import { canUserEditRunsheet } from '@/lib/permissions';
import { checkUpcomingCount, type BatchMode, type BatchRow } from '@/lib/v3/batch/batchPlan';
import { BATCH_ERRORS, BATCH_TIME_BUDGET_MS, checkBatchMode, selectRows, type BatchRequestShape } from '@/lib/v3/batch/batchInput';
import {
  CREATE_SERVICE_ERRORS,
  validateCreateService,
  type CreateServiceFieldErrors,
  type ValidCreateService,
} from '@/lib/v3/services/createServiceInput';
import { creatableServiceTypes } from '@/lib/v3/services/servicePermissions';
import { createService, type CreateServiceResult } from '@/server-actions/v3/services/createService';
import { loadBatchOptions } from './batchSource';

export interface CreateBatchInput {
  campus: string;
  type: string;
  /** The chosen date, YYYY-MM-DD; the first date of an Upcoming batch. */
  date: string;
  /** The chosen existing Rock schedule. A batch never adds a schedule. */
  scheduleId: number;
  /** "Start from", applied to every runsheet: a template, or empty, or omit both for the campus default. */
  templateId?: number | null;
  empty?: boolean;
  mode: BatchMode;
  /**
   * Upcoming dates only: how many dates, 2 to the number Rock returns.
   * With `only` it is the first run's count (a whole number from 2), and every key must be within it.
   * That count comes from the client; it only narrows which listed dates a retry may name.
   */
  count?: number;
  /** Create only these row keys (Try again, or one row at a time for live status). */
  only?: string[];
}

export interface BatchFieldErrors extends CreateServiceFieldErrors {
  createFor?: string;
  count?: string;
  rows?: string;
}

type RowBase = Pick<BatchRow, 'key' | 'scheduleId' | 'date' | 'time' | 'title'>;

export type BatchRowResult =
  | (RowBase & { status: 'created'; channelId: number; startApplied: boolean })
  /** Rock already had a runsheet for this schedule and date; it was left as it was. */
  | (RowBase & { status: 'skipped'; channelId: number })
  /** Rock did not create this one; the others are unaffected. Try again with `only`. */
  | (RowBase & { status: 'failed'; code: Exclude<CreateServiceResult, { ok: true }>['code']; message: string });

export type CreateBatchResult =
  | { ok: true; rows: BatchRowResult[] }
  /** Fix the fields; nothing was created. */
  | { ok: false; code: 'validation'; fieldErrors: BatchFieldErrors }
  /** Not allowed; nothing was created. */
  | { ok: false; code: 'forbidden'; message: string }
  /** Rock could not be read to plan the batch; nothing was created. */
  | { ok: false; code: 'unavailable'; message: string };

const invalid = (fieldErrors: BatchFieldErrors): CreateBatchResult => ({ ok: false, code: 'validation', fieldErrors });
const forbidden = (message: string): CreateBatchResult => ({ ok: false, code: 'forbidden', message });

/** The plan's rows for the mode, or the field errors that stop the batch. */
async function plannedRows(
  value: ValidCreateService,
  scheduleId: number,
  mode: BatchMode,
  count: unknown,
  retrying: boolean,
): Promise<BatchRow[] | BatchFieldErrors> {
  const options = await loadBatchOptions(value.campus, value.type, value.date, scheduleId);
  if (mode === 'upcoming') {
    if (!options.upcoming) return { createFor: BATCH_ERRORS.notOffered };
    // A retry keeps the first run's count: Rock listing fewer dates since then does not block it,
    // but its keys must still fall within that count.
    const firstRun = typeof count === 'number' && Number.isSafeInteger(count) ? count : 0;
    const checked = checkUpcomingCount(count, retrying ? Math.max(options.upcoming.max, firstRun) : options.upcoming.max);
    if (!checked.ok) return { count: checked.error };
    return options.upcoming.rows.slice(0, checked.count);
  }
  return options[mode] ?? { createFor: BATCH_ERRORS.notOffered };
}

/** The first message of a field-error result. */
const firstMessage = (errors: CreateServiceFieldErrors) => Object.values(errors).find(Boolean) ?? CREATE_SERVICE_ERRORS.runsheetFailed;

async function createRow(input: CreateBatchInput, row: BatchRow): Promise<BatchRowResult> {
  const base: RowBase = { key: row.key, scheduleId: row.scheduleId, date: row.date, time: row.time, title: row.title };
  let result: CreateServiceResult;
  try {
    // createService re-checks Rock for this exact runsheet and skips it when it exists.
    result = await createService({
      campus: input.campus,
      type: input.type,
      date: row.date,
      scheduleId: row.scheduleId,
      templateId: input.templateId,
      empty: input.empty,
    });
  } catch (error) {
    console.error('[v3/batch] row create threw', error instanceof Error ? error.message : error);
    return { ...base, status: 'failed', code: 'runsheet_failed', message: CREATE_SERVICE_ERRORS.runsheetFailed };
  }
  if (result.ok) {
    return result.existed
      ? { ...base, status: 'skipped', channelId: result.channelId }
      : { ...base, status: 'created', channelId: result.channelId, startApplied: result.startApplied };
  }
  const message = result.code === 'validation' ? firstMessage(result.fieldErrors) : result.message;
  return { ...base, status: 'failed', code: result.code, message };
}

/**
 * Batch create from the New service sheet: every check (permission, option,
 * count, rows, campus access on each title) runs before the first write.
 * Then the runsheets are created one at a time in list order; an existing
 * one is skipped, never changed, and a failed one does not stop the rest.
 */
export async function createBatch(input: CreateBatchInput): Promise<CreateBatchResult> {
  const session = await sessionOrSignedOut(getRockSession);
  if (!session) return forbidden(SIGNED_OUT_SAVE_MESSAGE);
  if (!canUserEditRunsheet(session)) return forbidden(CREATE_SERVICE_ERRORS.notEditor);

  const refused = callerRefusal({ method: 'POST', path: '/ContentChannels' });
  if (refused) return forbidden(refused);

  const raw = (input ?? {}) as CreateBatchInput;
  const mode = checkBatchMode(raw as BatchRequestShape);
  const checked = validateCreateService(
    { campus: raw.campus, type: raw.type, date: raw.date, templateId: raw.templateId, empty: raw.empty, scheduleId: raw.scheduleId },
    { mayAddSchedule: false },
  );
  if (!checked.ok || !mode.ok) {
    return invalid({ ...(checked.ok ? {} : checked.errors), ...(mode.ok ? {} : { createFor: mode.error }) });
  }
  const value = checked.value;
  if (value.schedule.kind !== 'existing') return invalid({ schedule: BATCH_ERRORS.choose });
  if (!creatableServiceTypes(session, value.campus).includes(value.type)) return forbidden(CREATE_SERVICE_ERRORS.type);

  let rows: BatchRow[];
  try {
    const planned = await plannedRows(value, value.schedule.scheduleId, mode.mode, raw.count, raw.only != null);
    if (!Array.isArray(planned)) return invalid(planned);
    const picked = selectRows(planned, raw.only);
    if (!picked) return invalid({ rows: BATCH_ERRORS.rows });
    rows = picked;

    // The same gate every runsheet write passes, on each exact title, before any write.
    for (const row of rows) {
      const access = await assertRunsheetEditAccess(session, row.title);
      if (!access.allowed) return forbidden(access.error || CREATE_SERVICE_ERRORS.type);
    }
  } catch (error) {
    console.error('[v3/batch] batch plan failed', error instanceof Error ? error.message : error);
    return { ok: false, code: 'unavailable', message: BATCH_ERRORS.rockUnavailable };
  }

  const started = Date.now();
  const results: BatchRowResult[] = [];
  for (const row of rows) {
    if (Date.now() - started >= BATCH_TIME_BUDGET_MS) {
      const { key, scheduleId, date, time, title } = row;
      results.push({ key, scheduleId, date, time, title, status: 'failed', code: 'unavailable', message: BATCH_ERRORS.notReached });
      continue;
    }
    results.push(await createRow(raw, row));
  }
  return { ok: true, rows: results };
}
