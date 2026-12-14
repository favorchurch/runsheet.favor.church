/**
 * Server-side validation of the New service sheet. Messages match SPEC
 * section 6 so the sheet can show them under the same fields.
 */
import { RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { isServiceType, type ServiceType } from '@/lib/v3/schedule/scheduleCategory';
import {
  isIsoDate,
  validateScheduleRule,
  type NewScheduleInput,
  type ScheduleFieldErrors,
  type ScheduleRule,
} from '@/lib/v3/schedule/scheduleRule';

export interface CreateServiceInput {
  campus: string;
  type: string;
  /** The service date, YYYY-MM-DD, in the campus's own calendar. */
  date: string;
  /** Start from this template; omit for the campus default. */
  templateId?: number | null;
  /** Start from an empty runsheet. */
  empty?: boolean;
  /** An existing Rock schedule on that date... */
  scheduleId?: number | null;
  /** ...or a new one to add to Rock first. */
  newSchedule?: NewScheduleInput | null;
}

export interface CreateServiceFieldErrors extends ScheduleFieldErrors {
  campus?: string;
  type?: string;
  schedule?: string;
  startFrom?: string;
}

export type StartFrom = { kind: 'default' } | { kind: 'empty' } | { kind: 'template'; templateId: number };

export type ScheduleChoice =
  | { kind: 'existing'; scheduleId: number }
  | { kind: 'new'; name: string; rule: ScheduleRule };

export interface ValidCreateService {
  campus: RunsheetCampusCode;
  type: ServiceType;
  date: string;
  startFrom: StartFrom;
  schedule: ScheduleChoice;
}

export const CREATE_MESSAGES = {
  campus: 'Choose a campus.',
  type: 'Choose a type.',
  date: 'Choose a valid date.',
  scheduleWithAdd: 'Choose a schedule, or add a new one.',
  schedule: 'Choose a schedule.',
  startFrom: 'Choose a template or an empty runsheet.',
} as const;

/** Messages createService returns outside the field checks. */
export const CREATE_SERVICE_ERRORS = {
  notEditor: 'Only runsheet editors can create services.',
  type: 'You cannot plan this type of service at this campus.',
  addSchedule: 'Only runsheet editors for this campus can add schedules to Rock.',
  scheduleGone: 'That schedule is not in Rock for this date any more. Choose another.',
  template: 'That template is not available for this campus. Choose another.',
  scheduleRejected: 'Rock did not accept the schedule, so nothing was created. Check the details and try again.',
  runsheetFailed: 'The runsheet could not be created in Rock. Try again.',
  runsheetFailedAfterSchedule:
    'The schedule was added to Rock, but the runsheet could not be created. Try again; the schedule will not be added twice.',
  serviceExists: 'A runsheet for this name, date and time already exists. Open it from Services, or use another name.',
  inProgress: 'This service is already being created. Wait a moment, then check Services.',
  unavailable: 'Could not start creating this service right now. Nothing was changed. Try again.',
} as const;

const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

export function isCampusCode(value: unknown): value is RunsheetCampusCode {
  return typeof value === 'string' && (RUNSHEET_CAMPUS_CODES as string[]).includes(value);
}

export function validateCreateService(
  input: CreateServiceInput,
  options: { mayAddSchedule: boolean },
): { ok: true; value: ValidCreateService } | { ok: false; errors: CreateServiceFieldErrors } {
  const errors: CreateServiceFieldErrors = {};
  const raw = (input ?? {}) as Partial<CreateServiceInput>;

  if (!isCampusCode(raw.campus)) errors.campus = CREATE_MESSAGES.campus;
  if (!isServiceType(raw.type)) errors.type = CREATE_MESSAGES.type;
  if (!isIsoDate(raw.date)) errors.date = CREATE_MESSAGES.date;

  let startFrom: StartFrom = { kind: 'default' };
  if (raw.templateId != null && raw.empty) errors.startFrom = CREATE_MESSAGES.startFrom;
  else if (raw.templateId != null) {
    if (isId(raw.templateId)) startFrom = { kind: 'template', templateId: raw.templateId };
    else errors.startFrom = CREATE_MESSAGES.startFrom;
  } else if (raw.empty) startFrom = { kind: 'empty' };

  const noSchedule = options.mayAddSchedule ? CREATE_MESSAGES.scheduleWithAdd : CREATE_MESSAGES.schedule;
  const hasExisting = raw.scheduleId != null;
  const hasNew = raw.newSchedule != null;
  let schedule: ScheduleChoice | null = null;

  if (hasExisting === hasNew) {
    errors.schedule = noSchedule;
  } else if (hasExisting) {
    if (isId(raw.scheduleId)) schedule = { kind: 'existing', scheduleId: raw.scheduleId };
    else errors.schedule = noSchedule;
  } else {
    const checked = validateScheduleRule(raw.date as string, raw.newSchedule as NewScheduleInput);
    if (checked.ok) schedule = { kind: 'new', name: checked.name, rule: checked.rule };
    else {
      const { date, ...fieldErrors } = checked.errors;
      Object.assign(errors, fieldErrors);
      if (date && !errors.date) errors.date = CREATE_MESSAGES.date;
    }
  }

  if (Object.keys(errors).length > 0 || !schedule) return { ok: false, errors };
  return {
    ok: true,
    value: {
      campus: raw.campus as RunsheetCampusCode,
      type: raw.type as ServiceType,
      date: raw.date as string,
      startFrom,
      schedule,
    },
  };
}
