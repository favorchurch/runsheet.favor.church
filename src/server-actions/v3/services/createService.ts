'use server';

import { revalidatePath } from 'next/cache';
import { assertCallerMayWrite, CallerRefused } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { SIGNED_OUT_SAVE_MESSAGE, sessionOrSignedOut } from '@/lib/signedOut';
import { rockGet, rockPost } from '@/server-actions/internal/rockFetch';
import { rockCreateServiceRunsheet } from '@/server-actions/rockCreateServiceRunsheet';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import { SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { canUserEditRunsheet } from '@/lib/permissions';
import { extractRunsheetCampus } from '@/lib/runsheetCampus';
import { newScheduleCategoryId, isServiceType } from '@/lib/v3/schedule/scheduleCategory';
import {
  buildScheduleICal,
  firstScheduleDate,
  icalTimingLines,
  scheduleTimeLabel,
  type ScheduleRule,
} from '@/lib/v3/schedule/scheduleRule';
import {
  CREATE_SERVICE_ERRORS,
  isCampusCode,
  validateCreateService,
  type CreateServiceFieldErrors,
  type CreateServiceInput,
} from '@/lib/v3/services/createServiceInput';
import { canAddSchedules, creatableServiceTypes } from '@/lib/v3/services/servicePermissions';
import { buildServiceTitle } from '@/lib/v3/services/serviceTitle';
import type { RunsheetItemRow } from '@/types/Runsheet';
import { claimLease, type Lease, type RenewResult } from './createLease';
import { loadScheduleChoices } from './scheduleChoices';

export type CreateServiceResult =
  | {
      ok: true;
      channelId: number;
      title: string;
      scheduleId: number;
      /** A new Rock schedule was added for this service. */
      scheduleCreated: boolean;
      /** A runsheet for this service already existed; it was left as it was. */
      existed: boolean;
      /** False when the runsheet was created but its starting activities could not be written. */
      startApplied: boolean;
    }
  /** Fix the fields; nothing was written. */
  | { ok: false; code: 'validation'; fieldErrors: CreateServiceFieldErrors }
  /** The same service is being created by another request right now; nothing was written by this one. */
  | { ok: false; code: 'in_progress'; message: string }
  /** The shared create lock could not be reached; nothing was written. */
  | { ok: false; code: 'unavailable'; message: string }
  /** Not allowed; nothing was written. */
  | { ok: false; code: 'forbidden'; message: string }
  /** Rock refused the schedule; nothing was created. Keep the sheet and its entries. */
  | { ok: false; code: 'schedule_rejected'; message: string }
  /**
   * The runsheet could not be created. When the schedule was added first,
   * `scheduleId` and `date` (its first occurrence, the runsheet's date) name it
   * so a retry chooses it instead of adding another.
   */
  | { ok: false; code: 'runsheet_failed'; message: string; scheduleId?: number; date?: string };

const RUNSHEET_CONTENT_CHANNEL_TYPE_ID = 13;

/** A schedule to add to Rock; `date` is its first occurrence, the runsheet's date. */
interface NewRockSchedule {
  name: string;
  rule: ScheduleRule;
  categoryId: number;
  date: string;
}

const fieldError = (fieldErrors: CreateServiceFieldErrors): CreateServiceResult => ({
  ok: false,
  code: 'validation',
  fieldErrors,
});
const forbidden = (message: string): CreateServiceResult => ({ ok: false, code: 'forbidden', message });

/** Rock answers a POST with the new id, either bare or as { Id }. */
const toId = (result: unknown): number => {
  const raw = result && typeof result === 'object' ? (result as { Id?: unknown; id?: unknown }).Id ?? (result as { id?: unknown }).id : result;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : NaN;
};

/** The template's activities as unsaved rows for a new runsheet (roster rows and cross-service keys dropped). */
function templateRows(items: RunsheetItemRow[]): RunsheetItemRow[] {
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

/**
 * Adds the schedule to Rock under the campus type category (F1), with no
 * Sign-Up Group, Location or workflow (F2). A schedule with the same name and
 * timing already in that category is reused, so a retry never adds a second.
 */
async function addRockSchedule(
  name: string,
  rule: ScheduleRule,
  categoryId: number,
): Promise<{ id: number; created: boolean }> {
  const iCalendarContent = buildScheduleICal(rule);
  const escaped = name.replace(/'/g, "''");
  const existing = ((await rockGet(
    '/Schedules',
    {
      $filter: `CategoryId eq ${categoryId} and IsActive eq true and Name eq '${escaped}'`,
      $select: 'Id,iCalendarContent',
    },
    true,
    { mustBeList: true },
  )) || []) as Array<{ Id: number; iCalendarContent?: string }>;
  const wanted = icalTimingLines(iCalendarContent).join('\n');
  const same = existing.find((s) => icalTimingLines(s.iCalendarContent || '').join('\n') === wanted);
  if (same && toId(same.Id)) return { id: toId(same.Id), created: false };

  const id = toId(
    await rockPost('/Schedules', { Name: name, IsActive: true, iCalendarContent, CategoryId: categoryId }),
  );
  if (Number.isNaN(id)) throw new Error('Rock returned no schedule id');
  return { id, created: true };
}

/** Whether a runsheet with exactly this title is already in Rock (read fresh). */
async function runsheetExists(title: string): Promise<boolean> {
  const existing = (await rockGet(
    '/ContentChannels',
    {
      $filter: `ContentChannelTypeId eq ${RUNSHEET_CONTENT_CHANNEL_TYPE_ID} and Name eq '${title.replace(/'/g, "''")}'`,
      $select: 'Id',
      $top: 1,
    },
    true,
    { mustBeList: true },
  )) as Array<{ Id: number }> | null;
  return Boolean(existing?.length);
}

/** Replaces a new runsheet's activities with the chosen start; false when Rock did not take them. */
async function replaceActivities(
  channelId: number,
  knownItems: RunsheetItemRow[] | undefined,
  rows: RunsheetItemRow[],
): Promise<boolean> {
  try {
    const items = knownItems ?? (await rockGetRunsheetDetails(channelId)).data?.items;
    if (!items) return false;
    const saved = await rockBulkSaveRunsheetItems(
      channelId,
      rows,
      items.map((item) => item.id).filter((id): id is number => typeof id === 'number'),
    );
    if (!saved.success) console.warn('[v3/services] starting activities not applied', { channelId });
    return saved.success;
  } catch (error) {
    console.warn('[v3/services] starting activities not applied', { channelId, error: error instanceof Error ? error.message : error });
    return false;
  }
}

/**
 * New service: creates the runsheet for one date from an existing Rock
 * schedule, or adds a new Rock schedule first. Every check runs before the
 * first write; a refused schedule leaves nothing behind.
 */
export async function createService(input: CreateServiceInput): Promise<CreateServiceResult> {
  const session = await sessionOrSignedOut(getRockSession);
  if (!session) return forbidden(SIGNED_OUT_SAVE_MESSAGE);
  if (!canUserEditRunsheet(session)) return forbidden(CREATE_SERVICE_ERRORS.notEditor);
  // Before the create lock and the "already exists" answer.
  try {
    assertCallerMayWrite({ method: 'POST', path: '/ContentChannels' });
  } catch (error) {
    if (error instanceof CallerRefused) return forbidden(error.message);
    throw error;
  }

  const campus = input?.campus;
  const type = input?.type;
  const mayAddSchedule = isCampusCode(campus) && isServiceType(type) && canAddSchedules(session, campus, type);
  const checked = validateCreateService(input, { mayAddSchedule });
  if (!checked.ok) return fieldError(checked.errors);
  const value = checked.value;

  if (!creatableServiceTypes(session, value.campus).includes(value.type)) return forbidden(CREATE_SERVICE_ERRORS.type);
  if (value.schedule.kind === 'new' && !mayAddSchedule) return forbidden(CREATE_SERVICE_ERRORS.addSchedule);

  try {
    // Starting activities, read before anything is written.
    let startRows: RunsheetItemRow[] | null = null;
    if (value.startFrom.kind === 'template') {
      const template = await rockGetRunsheetDetails(value.startFrom.templateId);
      if (!template.success || !template.data || extractRunsheetCampus(template.data.name) !== value.campus) {
        return fieldError({ startFrom: CREATE_SERVICE_ERRORS.template });
      }
      startRows = templateRows(template.data.items);
    } else if (value.startFrom.kind === 'empty') {
      startRows = [];
    }

    let title: string;
    let scheduleId: number | null = null;
    let newSchedule: NewRockSchedule | null = null;

    if (value.schedule.kind === 'existing') {
      const wanted = value.schedule.scheduleId;
      const choice = (await loadScheduleChoices(value.campus, value.type, value.date, { noCache: true })).find(
        (c) => c.id === wanted,
      );
      if (!choice) return fieldError({ schedule: CREATE_SERVICE_ERRORS.scheduleGone });
      const built = buildServiceTitle({
        scheduleName: choice.name,
        campus: value.campus,
        type: value.type,
        date: value.date,
        timeLabel: choice.time,
      });
      if (!built.ok) return fieldError({ schedule: built.error });
      title = built.title;
      scheduleId = choice.id;
    } else {
      const { name, rule } = value.schedule;
      const categoryId = newScheduleCategoryId(value.campus, value.type);
      const first = firstScheduleDate(rule);
      if (categoryId === null || !first) return forbidden(CREATE_SERVICE_ERRORS.addSchedule);
      // Weekly: the runsheet is for the first date only.
      const built = buildServiceTitle({
        scheduleName: name,
        campus: value.campus,
        type: value.type,
        date: first,
        timeLabel: scheduleTimeLabel(rule),
      });
      if (!built.ok) return fieldError({ name: built.error });
      title = built.title;
      newSchedule = { name, rule, categoryId, date: first };
    }

    // The same gate every runsheet write passes, on the exact title.
    const access = await assertRunsheetEditAccess(session, title);
    if (!access.allowed) return forbidden(access.error || CREATE_SERVICE_ERRORS.type);

    // One create per service at a time, so a double submit cannot add two schedules or runsheets.
    const claim = await claimLease(`runsheet:v3:create-service:${title.toLowerCase()}`);
    if (claim.status === 'busy') return { ok: false, code: 'in_progress', message: CREATE_SERVICE_ERRORS.inProgress };
    if (claim.status === 'unavailable') return { ok: false, code: 'unavailable', message: CREATE_SERVICE_ERRORS.unavailable };
    try {
      return await writeService(claim.lease, title, scheduleId, newSchedule, startRows);
    } finally {
      await claim.lease.release();
    }
  } catch (error) {
    console.error('[v3/services] create service failed', error instanceof Error ? error.message : error);
    return { ok: false, code: 'runsheet_failed', message: CREATE_SERVICE_ERRORS.runsheetFailed };
  }
}

/** The Rock writes, in order: schedule (if new), runsheet, starting activities. */
async function writeService(
  lease: Lease,
  title: string,
  existingScheduleId: number | null,
  newSchedule: NewRockSchedule | null,
  startRows: RunsheetItemRow[] | null,
): Promise<CreateServiceResult> {
  const leaseLost = (renewed: RenewResult): CreateServiceResult =>
    renewed === 'unknown'
      ? { ok: false, code: 'unavailable', message: CREATE_SERVICE_ERRORS.unavailable }
      : { ok: false, code: 'in_progress', message: CREATE_SERVICE_ERRORS.inProgress };
  let scheduleId = existingScheduleId;
  let scheduleCreated = false;
  if (newSchedule) {
    const renewed = await lease.renew();
    if (renewed !== 'ok') return leaseLost(renewed);
    // A new schedule must not be added for a service whose runsheet already exists.
    if (await runsheetExists(title)) return fieldError({ name: CREATE_SERVICE_ERRORS.serviceExists });
    try {
      const added = await addRockSchedule(newSchedule.name, newSchedule.rule, newSchedule.categoryId);
      scheduleId = added.id;
      scheduleCreated = added.created;
      if (added.created) revalidatePath('/', 'layout');
    } catch (error) {
      console.error('[v3/services] Rock refused the schedule', error instanceof Error ? error.message : error);
      return { ok: false, code: 'schedule_rejected', message: CREATE_SERVICE_ERRORS.scheduleRejected };
    }
  }

  const runsheetFailed = (): CreateServiceResult =>
    newSchedule
      ? {
          ok: false,
          code: 'runsheet_failed',
          message: CREATE_SERVICE_ERRORS.runsheetFailedAfterSchedule,
          scheduleId: scheduleId!,
          date: newSchedule.date,
        }
      : { ok: false, code: 'runsheet_failed', message: CREATE_SERVICE_ERRORS.runsheetFailed };

  const renewed = await lease.renew();
  if (renewed !== 'ok') return newSchedule ? runsheetFailed() : leaseLost(renewed);
  let created: Awaited<ReturnType<typeof rockCreateServiceRunsheet>>;
  try {
    created = await rockCreateServiceRunsheet(title, RUNSHEET_CONTENT_CHANNEL_TYPE_ID, undefined, {
      skipIfExists: true,
      // The chosen start replaces the campus default below.
      ...(startRows ? { templateOptional: true } : {}),
    });
  } catch (error) {
    console.error('[v3/services] runsheet create threw', error instanceof Error ? error.message : error);
    return runsheetFailed();
  }
  if (!created.success || !created.id) return runsheetFailed();

  const base = { ok: true as const, channelId: created.id, title, scheduleId: scheduleId!, scheduleCreated };
  if (created.skipped) return { ...base, existed: true, startApplied: false };
  revalidatePath('/', 'layout');

  // rockCreateServiceRunsheet starts from the campus default; swap in the chosen start.
  const startApplied = startRows ? await replaceActivities(created.id, created.data?.items, startRows) : true;
  return { ...base, existed: false, startApplied };
}
