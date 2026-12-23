'use client';

import { leavingWithOverlay } from '@/v3/ui/overlayHistory';
import { ArrowTopRightOnSquareIcon, ExclamationCircleIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { campusToday } from '@/lib/v3/schedule/campusTime';
import { WEEKDAYS, isIsoDate, scheduleTimeLabel, type Weekday } from '@/lib/v3/schedule/scheduleRule';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { ServiceType } from '@/lib/v3/schedule/scheduleCategory';
import type { CreateServiceFieldErrors } from '@/lib/v3/services/createServiceInput';
import type { ScheduleChoiceOption } from '@/server-actions/v3/services/scheduleChoices';
import { Button, Dialog, Note, Select, Spinner, TextField } from '@/v3/ui';
import type { TemplateView } from '@/v3/templates/model';
import { BatchRunBody, BatchRunFooter, CreateForBlock, batchRunTitle } from '@/v3/batch/BatchCreate';
import { BATCH_VISIBILITY, createLabel, serviceName, type KnownRunsheet } from '@/v3/batch/model';
import { useBatchCreate, type InitialBatch } from '@/v3/batch/useBatchCreate';
import {
  CAMPUS_NAMES,
  EMPTY_START,
  NEW_SCHEDULE,
  SERVICE_TYPE_LABELS,
  WEEKDAY_NAMES,
  buildCreateInput,
  firstErrorField,
  formatShortDate,
  newScheduleFirstDate,
  nextDatesPreview,
  primaryLabel,
  scheduleChoiceLabel,
  scheduleValue,
  templateValue,
  validateNewService,
  type ErrorField,
  type NewServiceForm,
} from './model';
import type { CampusPlanningOptions, ServiceActions } from './types';
import { useOnline } from './useOnline';

export type ChoicesState =
  | { status: 'loading' }
  | { status: 'ready'; choices: ScheduleChoiceOption[]; canAddSchedule: boolean; timeZone: string }
  | { status: 'error'; message: string }
  | { status: 'offline' };

export const choicesKey = (campus: string, type: string, date: string) => `${campus}|${type}|${date}`;

export interface SheetAlert {
  title: string;
  body: string;
}

export const ROCK_REJECTED_ALERT: SheetAlert = {
  title: 'Rock did not accept the new schedule.',
  body: 'Nothing was created. Your entries are still here.',
};
const UNREACHABLE_ALERT: SheetAlert = {
  title: 'Could not reach Rock.',
  body: 'Nothing was created. Your entries are still here. Try again.',
};
// A new-schedule request that never answered may have added the schedule before it failed.
export const UNCONFIRMED_SCHEDULE_ALERT: SheetAlert = {
  title: 'Could not confirm with Rock.',
  body: 'The new schedule may have been added. Check the schedules here before trying again. Your entries are still here.',
};
export const NO_SCHEDULE_PERMISSION =
  'To plan a service that is not in Rock yet, ask a Rock administrator to add its schedule.';
export const NEW_SCHEDULE_OFFLINE = 'New schedule needs a connection.';

/** The template a new runsheet of this campus and type starts from, or an empty runsheet. */
export function defaultStartFrom(templates: TemplateView[], campus: RunsheetCampusCode, type: ServiceType): string {
  const found = templates.find((t) => t.campus === campus && t.type === type && t.isDefault);
  return found ? templateValue(found.id) : EMPTY_START;
}

export function initialNewServiceForm(
  planning: CampusPlanningOptions[],
  templates: TemplateView[],
  campus: RunsheetCampusCode | null,
  now: Date = new Date(),
): NewServiceForm | null {
  const options = planning.find((p) => p.campus === campus) ?? planning[0];
  if (!options || options.types.length === 0) return null;
  const type = options.types[0];
  return {
    startFrom: defaultStartFrom(templates, options.campus, type),
    campus: options.campus,
    type,
    date: campusToday(options.campus, now),
    schedule: '',
    name: '',
    repeats: 'once',
    startTime: '',
    endTime: '',
    days: [],
    lastDate: '',
  };
}

/** Which error a changed field clears. */
const CLEARS: Partial<Record<keyof NewServiceForm, ErrorField>> = {
  startFrom: 'startFrom',
  campus: 'campus',
  type: 'type',
  date: 'date',
  schedule: 'schedule',
  name: 'name',
  repeats: 'repeats',
  startTime: 'time',
  endTime: 'time',
  days: 'days',
  lastDate: 'lastDate',
};

/** Entries kept after a batch that created nothing, for the next time the sheet opens. */
interface KeptEntries {
  form: NewServiceForm;
  batch: InitialBatch;
}

export interface NewServiceSheetProps {
  open: boolean;
  onClose: () => void;
  planning: CampusPlanningOptions[];
  templates: TemplateView[];
  initialCampus: RunsheetCampusCode | null;
  actions: ServiceActions;
  /** Overrides navigator.onLine (fixtures). */
  online?: boolean;
  /** Fixtures and tests: start from these entries, errors, alert and loaded schedules. */
  initialForm?: Partial<NewServiceForm>;
  initialErrors?: CreateServiceFieldErrors;
  initialAlert?: SheetAlert | null;
  initialChoices?: Record<string, ChoicesState>;
  initialBusy?: boolean;
  /** Where to go once the runsheet exists. Defaults to router.push. */
  onCreated?: (href: string) => void;
  now?: Date;
  /** Runsheets the app already knows (the Services list); a batch preview marks them Has a runsheet. */
  knownRunsheets?: KnownRunsheet[];
  /** Fixtures and tests: a batch choice, loaded batch options or a run to start from. */
  initialBatch?: InitialBatch;
  /**
   * Slot rendered right after the Schedule group (before the new-schedule form), e.g. a later
   * "Create for" group. It gets the current entries and a setter that clears matching errors.
   */
  afterSchedule?: (ctx: { form: NewServiceForm; update: (patch: Partial<NewServiceForm>) => void }) => ReactNode;
}

/**
 * New service sheet (SPEC section 6, M13, M46 to M50, D18): Start from, Campus, Type, Date and the
 * Rock schedules for them, with "New schedule" last and its inline form. Validation matches
 * createService; a refused schedule keeps the sheet open with every entry.
 */
export function NewServiceSheet(props: NewServiceSheetProps) {
  // Entries kept after a batch that created nothing, for the next time the sheet opens.
  const [kept, setKept] = useState<KeptEntries | null>(null);
  const base = initialNewServiceForm(props.planning, props.templates, props.initialCampus, props.now);
  if (!props.open || !base) return null;
  return (
    <SheetBody
      {...props}
      initialForm={kept?.form ?? props.initialForm}
      initialBatch={kept ? kept.batch : props.initialBatch}
      base={base}
      onKeep={setKept}
    />
  );
}

function SheetBody({
  onClose,
  planning,
  templates,
  actions,
  online: onlineOverride,
  initialForm,
  initialErrors,
  initialAlert,
  initialChoices,
  initialBusy,
  onCreated,
  afterSchedule,
  knownRunsheets,
  initialBatch,
  base,
  onKeep,
}: NewServiceSheetProps & { base: NewServiceForm; onKeep: (kept: KeptEntries | null) => void }) {
  const router = useRouter();
  const uid = useId();
  const online = useOnline(onlineOverride);
  const [form, setForm] = useState<NewServiceForm>({ ...base, ...initialForm });
  const [startTouched, setStartTouched] = useState(Boolean(initialForm?.startFrom));
  const [errors, setErrors] = useState<CreateServiceFieldErrors>(initialErrors ?? {});
  const [alert, setAlert] = useState<SheetAlert | null>(initialAlert ?? null);
  const [busy, setBusy] = useState(Boolean(initialBusy));
  const [choices, setChoices] = useState<Record<string, ChoicesState>>(initialChoices ?? {});
  const [reload, setReload] = useState(0);
  const [focusField, setFocusField] = useState<ErrorField | null>(null);
  const [focusCount, setFocusCount] = useState(0);
  // The schedule Rock added before the runsheet failed. It stays chosen through edits and a failed
  // reload, so a retry uses it and the sheet never adds a second schedule.
  const [added, setAdded] = useState<{ value: string; label: string } | null>(null);
  const choicesRef = useRef(choices);
  choicesRef.current = choices;
  // The latest schedule request per key: an older answer that lands later is dropped.
  const requestRef = useRef<Record<string, number>>({});
  const alertRef = useRef<HTMLDivElement>(null);

  const options = planning.find((p) => p.campus === form.campus) ?? planning[0];
  const key = choicesKey(form.campus, form.type, form.date);
  const current: ChoicesState | undefined = isIsoDate(form.date) ? choices[key] : undefined;
  const mayAdd = current?.status === 'ready' ? current.canAddSchedule : Boolean(options.canAddSchedules[form.type]);
  const timeZone = current?.status === 'ready' ? current.timeZone : options.timeZone;
  const isNew = form.schedule === NEW_SCHEDULE;
  const newOffline = isNew && !online;
  const typeLabel = SERVICE_TYPE_LABELS[form.type];
  const campusName = CAMPUS_NAMES[form.campus];

  // Load the Rock schedules for campus, type and date; a loaded list is kept for offline use.
  useEffect(() => {
    const [campus, type, date] = key.split('|');
    if (!isIsoDate(date)) return;
    const known = choicesRef.current[key];
    if (known && (known.status === 'ready' || known.status === 'loading')) return;
    if (!online) {
      setChoices((all) => ({ ...all, [key]: { status: 'offline' } }));
      return;
    }
    setChoices((all) => ({ ...all, [key]: { status: 'loading' } }));
    const request = (requestRef.current[key] ?? 0) + 1;
    requestRef.current[key] = request;
    actions
      .getScheduleChoices({ campus, type, date })
      .then(
        (result): ChoicesState =>
          result.ok
            ? { status: 'ready', choices: result.choices, canAddSchedule: result.canAddSchedule, timeZone: result.timeZone }
            : { status: 'error', message: result.error },
        (): ChoicesState => ({ status: 'error', message: 'Could not load schedules from Rock. Try again.' }),
      )
      .then((state) => {
        if (requestRef.current[key] === request) setChoices((all) => ({ ...all, [key]: state }));
      });
  }, [key, online, reload, actions]);

  // A chosen schedule that is not offered any more (new date, type or campus) is unchosen.
  useEffect(() => {
    if (form.schedule === NEW_SCHEDULE && !mayAdd) setForm((f) => ({ ...f, schedule: '' }));
    // Only once Rock's list for these entries is loaded and lacks it; never while it is loading.
    if (form.schedule.startsWith('s:') && form.schedule !== added?.value && current?.status === 'ready') {
      if (!current.choices.some((c) => scheduleValue(c.id) === form.schedule)) setForm((f) => ({ ...f, schedule: '' }));
    }
  }, [current, form.schedule, mayAdd, added]);

  useEffect(() => {
    if (!focusField) return;
    const target = document.getElementById(`${uid}-${focusField}`);
    target?.focus();
    setFocusField(null);
  }, [focusField, uid]);

  useEffect(() => {
    if (focusCount) document.getElementById(`${uid}-count`)?.focus();
  }, [focusCount, uid]);

  useEffect(() => {
    if (!alert) return;
    alertRef.current?.focus();
    alertRef.current?.scrollIntoView?.({ block: 'start' });
  }, [alert]);

  const update = (patch: Partial<NewServiceForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    const cleared = Object.keys(patch).map((k) => CLEARS[k as keyof NewServiceForm]).filter(Boolean) as ErrorField[];
    if (cleared.length) {
      setErrors((e) => {
        const next = { ...e };
        cleared.forEach((field) => delete next[field]);
        return next;
      });
    }
  };

  const setCampus = (campus: RunsheetCampusCode) => {
    const next = planning.find((p) => p.campus === campus);
    if (!next) return;
    const type = next.types.includes(form.type) ? form.type : next.types[0];
    // A picked template stays only if it belongs to the new campus.
    const keepsStart = startTouched && templates.some((t) => templateValue(t.id) === form.startFrom && t.campus === campus);
    update({
      campus,
      type,
      startFrom: keepsStart ? form.startFrom : startTouched ? EMPTY_START : defaultStartFrom(templates, campus, type),
    });
  };

  const setType = (type: ServiceType) =>
    update({ type, ...(startTouched ? {} : { startFrom: defaultStartFrom(templates, form.campus, type) }) });

  const toggleDay = (day: Weekday) =>
    update({ days: form.days.includes(day) ? form.days.filter((d) => d !== day) : [...form.days, day] });

  // The chosen Rock schedule, once the loaded list confirms it: batch create needs one.
  const chosen =
    form.schedule.startsWith('s:') && current?.status === 'ready'
      ? current.choices.find((c) => scheduleValue(c.id) === form.schedule)
      : undefined;
  const batch = useBatchCreate({
    form,
    scheduleId: chosen?.id ?? null,
    sessionsOffline:
      Boolean(chosen) &&
      current?.status === 'ready' &&
      current.choices.filter((c) => serviceName(c.name).toLowerCase() === serviceName(chosen!.name).toLowerCase()).length >= 2,
    actions,
    online,
    known: knownRunsheets ?? [],
    initial: initialBatch,
    onAnyCreated: () => router.refresh(),
  });
  const run = batch.run;
  const running = run?.phase === 'run';

  const close = () => {
    if (busy || running) return;
    if (run) {
      // After a batch that created nothing the entries are kept; after any success they are cleared.
      const anyCreated = run.rows.some((r) => r.state === 'done');
      onKeep(anyCreated ? null : { form, batch: { mode: run.mode, count: run.input.count } });
    } else {
      onKeep(null);
    }
    onClose();
  };

  const openRunsheet = (channelId: number) => {
    leavingWithOverlay();
    close();
    const href = `/services/${channelId}`;
    if (onCreated) onCreated(href);
    else router.push(href);
  };

  const submit = async () => {
    if (busy || newOffline || running) return;
    if (batch.active) {
      if (batch.start() === 'count') setFocusCount((n) => n + 1);
      return;
    }
    // A schedule the current list does not confirm (not offered, or the list for these entries is
    // still loading or failed) counts as none chosen, whatever the effect timing.
    const stale =
      form.schedule.startsWith('s:') &&
      form.schedule !== added?.value &&
      !(current?.status === 'ready' && current.choices.some((c) => scheduleValue(c.id) === form.schedule));
    const entries = stale ? { ...form, schedule: '' } : form;
    const found = validateNewService(entries, mayAdd);
    if (Object.keys(found).length > 0) {
      setAlert(null);
      setErrors(found);
      setFocusField(firstErrorField(found));
      return;
    }
    setErrors({});
    setAlert(null);
    setBusy(true);
    let result: Awaited<ReturnType<ServiceActions['createService']>> | null = null;
    try {
      result = await actions.createService(buildCreateInput(entries));
    } catch {
      result = null;
    }
    if (result?.ok) {
      // Stay busy while the workspace opens, so a second press cannot create again.
      const href = `/services/${result.channelId}`;
      leavingWithOverlay();
      if (onCreated) onCreated(href);
      else router.push(href);
      return;
    }
    setBusy(false);
    const reloadChoices = () => {
      setChoices((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key)));
      setReload((n) => n + 1);
    };
    if (!result) {
      if (entries.schedule !== NEW_SCHEDULE) return setAlert(UNREACHABLE_ALERT);
      reloadChoices();
      return setAlert(UNCONFIRMED_SCHEDULE_ALERT);
    }
    switch (result.code) {
      case 'validation':
        // Rock's list may have changed under the planner (a schedule gone): fetch it again. When
        // Rock refuses the schedule it added for these entries (date, campus or type changed since),
        // let it go so the planner can choose another or add one, instead of a retry loop.
        if (result.fieldErrors.schedule) {
          if (added && entries.schedule === added.value) {
            setAdded(null);
            update({ schedule: '' });
          }
          reloadChoices();
        }
        setErrors(result.fieldErrors);
        setFocusField(firstErrorField(result.fieldErrors));
        break;
      case 'schedule_rejected':
        setAlert(ROCK_REJECTED_ALERT);
        break;
      case 'runsheet_failed':
        // The schedule was added to Rock before the runsheet failed: keep it chosen, so a retry
        // uses it instead of adding another (even if the entries are edited or the reload fails).
        // The retry is for the date Rock's schedule starts on (a weekly one may start after the
        // date entered), or Rock would refuse it there.
        if (result.scheduleId) {
          const value = scheduleValue(result.scheduleId);
          const time = entries.startTime ? scheduleTimeLabel({ startTime: entries.startTime }) : '';
          const first = entries.schedule === NEW_SCHEDULE ? newScheduleFirstDate(entries) : null;
          setAdded({ value, label: scheduleChoiceLabel({ name: entries.name, time }) });
          reloadChoices();
          update({ schedule: value, ...(first ? { date: first } : {}) });
        }
        setAlert({ title: 'The runsheet was not created.', body: result.message });
        break;
      case 'in_progress':
        setAlert({ title: 'This service is already being created.', body: result.message });
        break;
      default:
        setAlert({ title: 'Nothing was created.', body: result.message });
    }
  };

  const fid = (field: ErrorField) => `${uid}-${field}`;
  const errId = (field: ErrorField) => `${uid}-${field}-err`;
  const errLine = (field: ErrorField): ReactNode =>
    errors[field] ? <ErrorLine id={errId(field)}>{errors[field]}</ErrorLine> : null;
  const radioName = `${uid}-schedule`;
  const scheduleDescribedBy = errors.schedule ? errId('schedule') : undefined;
  const readyChoices = current?.status === 'ready' ? current.choices : [];
  const pinned = added && !readyChoices.some((c) => scheduleValue(c.id) === added.value) ? added : null;
  const radioCount = readyChoices.length + (pinned ? 1 : 0);
  const next = isNew ? nextDatesPreview(form) : [];
  const campusTemplates = templates.filter((t) => t.campus === form.campus);
  const canCreateGrowHere = planning.some((option) => option.campus === form.campus && option.types.includes('grow'));

  if (run) {
    return (
      <Dialog
        open
        onClose={close}
        title={batchRunTitle(run)}
        closeOnScrim={!running}
        footer={<BatchRunFooter run={run} online={online} onDone={close} onRetry={batch.retry} />}
      >
        <BatchRunBody run={run} online={online} onOpen={openRunsheet} />
      </Dialog>
    );
  }

  const nothingToCreate = batch.active && batch.preview?.newCount === 0;

  return (
    <Dialog
      open
      onClose={close}
      title="New service"
      closeOnScrim={!busy}
      footer={
        <>
          <Button onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            busyLabel="Creating in Rock"
            disabled={newOffline || nothingToCreate}
            disabledReason={newOffline ? NEW_SCHEDULE_OFFLINE : undefined}
            onClick={submit}
          >
            {batch.active ? createLabel(batch.preview?.newCount ?? 0) : primaryLabel(form)}
          </Button>
        </>
      }
    >
      <div className="v3-ns">
        {canCreateGrowHere && online && !busy ? (
          <div>
            <Link href="/create" className="v3-btn v3-btn-quiet" prefetch={false}>
              <ArrowTopRightOnSquareIcon className="v3-ic" aria-hidden="true" />
              Create Grow runsheets (Classic)
            </Link>
          </div>
        ) : null}
        {alert ? (
          <div ref={alertRef} tabIndex={-1} role="alert" className="v3-ns-alert">
            <Note tone="bad">
              <b className="v3-ns-alert-t">{alert.title}</b>
              <span>{alert.body}</span>
            </Note>
          </div>
        ) : null}

        <Select
          id={fid('startFrom')}
          label="Start from"
          value={form.startFrom}
          error={errors.startFrom}
          onChange={(e) => {
            setStartTouched(true);
            update({ startFrom: e.target.value });
          }}
        >
          {campusTemplates.map((t) => (
            <option key={t.id} value={templateValue(t.id)}>
              {t.name} template
            </option>
          ))}
          <option value={EMPTY_START}>Empty runsheet</option>
        </Select>

        <div className="v3-two">
          <Select
            id={fid('campus')}
            label="Campus"
            value={form.campus}
            error={errors.campus}
            onChange={(e) => setCampus(e.target.value as RunsheetCampusCode)}
          >
            {planning.map((p) => (
              <option key={p.campus} value={p.campus}>
                {CAMPUS_NAMES[p.campus]}
              </option>
            ))}
          </Select>
          <Select
            id={fid('type')}
            label="Type"
            value={form.type}
            error={errors.type}
            onChange={(e) => setType(e.target.value as ServiceType)}
          >
            {options.types.map((t) => (
              <option key={t} value={t}>
                {SERVICE_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
        </div>

        <TextField
          id={fid('date')}
          label="Date"
          type="date"
          value={form.date}
          error={errors.date}
          onChange={(e) => update({ date: e.target.value })}
        />

        <fieldset
          className="v3-field v3-ns-sched"
          aria-describedby={scheduleDescribedBy}
          // Focus target for a schedule error when no radio is offered.
          id={radioCount === 0 && !mayAdd ? fid('schedule') : undefined}
          tabIndex={radioCount === 0 && !mayAdd ? -1 : undefined}
        >
          <legend className="v3-lab">
            <span>Schedule</span>
            <span className="v3-hint">From Rock · {typeLabel}</span>
          </legend>
          {!isIsoDate(form.date) ? <p className="v3-ns-line v3-muted">Choose a date to see its Rock schedules.</p> : null}
          {current?.status === 'loading' ? (
            <p className="v3-ns-line v3-muted" role="status">
              <Spinner />
              Loading schedules from Rock
            </p>
          ) : null}
          {current?.status === 'offline' ? (
            <p className="v3-ns-line v3-muted">Rock schedules need a connection to load.</p>
          ) : null}
          {current?.status === 'error' ? (
            <div className="v3-ns-line">
              <Note tone="bad">
                <span>{current.message}</span>
              </Note>
              <Button
                onClick={() => {
                  setChoices((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key)));
                  setReload((n) => n + 1);
                }}
              >
                Try again
              </Button>
            </div>
          ) : null}
          {pinned ? (
            <Pick
              id={fid('schedule')}
              name={radioName}
              checked={form.schedule === pinned.value}
              onChange={() => update({ schedule: pinned.value })}
              describedBy={scheduleDescribedBy}
              label={pinned.label}
              hint="Added to Rock just now."
            />
          ) : null}
          {readyChoices.map((choice, index) => (
            <Pick
              key={choice.id}
              id={index === 0 && !pinned ? fid('schedule') : undefined}
              name={radioName}
              checked={form.schedule === scheduleValue(choice.id)}
              onChange={() => update({ schedule: scheduleValue(choice.id) })}
              describedBy={scheduleDescribedBy}
              label={scheduleChoiceLabel(choice)}
            />
          ))}
          {current?.status === 'ready' && radioCount === 0 ? (
            <p className="v3-ns-none">
              No schedule in Rock for {campusName} on {formatShortDate(form.date)} under {typeLabel}.
            </p>
          ) : null}
          {mayAdd ? (
            <Pick
              id={radioCount === 0 ? fid('schedule') : undefined}
              name={radioName}
              checked={isNew}
              disabled={!online || Boolean(added)}
              onChange={() => update({ schedule: NEW_SCHEDULE })}
              describedBy={scheduleDescribedBy}
              label="New schedule"
              hint={added ? 'Its schedule is already in Rock. Choose it above.' : online ? 'Not in Rock yet. Add it here.' : 'Needs a connection.'}
            />
          ) : (
            <p className="v3-small v3-muted v3-ns-perm">{NO_SCHEDULE_PERMISSION}</p>
          )}
        </fieldset>
        {errLine('schedule')}
        {afterSchedule?.({ form, update })}
        {chosen ? (
          <CreateForBlock
            batch={batch}
            online={online}
            schedule={scheduleChoiceLabel(chosen)}
            scheduleName={chosen.name}
            date={form.date}
            countId={`${uid}-count`}
          />
        ) : null}

        {isNew && mayAdd ? (
          <div className="v3-subform">
            <TextField
              id={fid('name')}
              label="Schedule name"
              value={form.name}
              placeholder="For example, Christmas Eve Candlelight Service"
              error={errors.name}
              onChange={(e) => update({ name: e.target.value })}
            />
            <fieldset className="v3-field">
              <legend className="v3-lab">Repeats</legend>
              <div className="v3-pick-row">
                <Pick
                  id={fid('repeats')}
                  name={`${uid}-rep`}
                  checked={form.repeats === 'once'}
                  onChange={() => update({ repeats: 'once' })}
                  label="One time"
                  plain
                />
                <Pick
                  name={`${uid}-rep`}
                  checked={form.repeats === 'weekly'}
                  onChange={() => update({ repeats: 'weekly' })}
                  label="Weekly"
                  plain
                />
              </div>
            </fieldset>
            {errLine('repeats')}
            <div className="v3-two">
              <TimeField
                id={fid('time')}
                label="Starts"
                value={form.startTime}
                invalid={Boolean(errors.time)}
                describedBy={errors.time ? errId('time') : undefined}
                onChange={(v) => update({ startTime: v })}
              />
              <TimeField
                id={`${uid}-end`}
                label="Ends"
                value={form.endTime}
                invalid={Boolean(errors.time)}
                describedBy={errors.time ? errId('time') : undefined}
                onChange={(v) => update({ endTime: v })}
              />
            </div>
            {errLine('time')}
            {form.repeats === 'weekly' ? (
              <>
                <fieldset className="v3-field" aria-describedby={errors.days ? errId('days') : undefined}>
                  <legend className="v3-lab">On these days</legend>
                  <div className="v3-days">
                    {WEEKDAYS.map((day, i) => (
                      <button
                        key={day}
                        id={i === 0 ? fid('days') : undefined}
                        type="button"
                        aria-pressed={form.days.includes(day)}
                        aria-label={WEEKDAY_NAMES[day]}
                        onClick={() => toggleDay(day)}
                      >
                        {day}
                      </button>
                    ))}
                  </div>
                </fieldset>
                {errLine('days')}
                <TextField
                  id={fid('lastDate')}
                  label="Last date (optional)"
                  type="date"
                  value={form.lastDate}
                  error={errors.lastDate}
                  onChange={(e) => update({ lastDate: e.target.value })}
                />
                <p className="v3-small v3-muted v3-ns-help">
                  Leave empty to repeat with no end date. The date above is the first date.
                </p>
              </>
            ) : null}
            <p className="v3-small v3-muted v3-ns-tz">
              Times are in {timeZone}, the campus time zone, whatever your device says.
            </p>
            {next.length ? (
              <p className="v3-small v3-ns-next">
                <b>Next dates:</b> {next.join(', ')}
                {form.repeats === 'weekly' && next.length === 4 ? ' and on' : ''}
              </p>
            ) : null}
            <Note>
              <span>
                This adds a schedule to Rock under {typeLabel} · {campusName}. Other Favor apps that read Rock
                schedules, such as RSVP, will see it.
                {form.repeats === 'weekly' ? ' The runsheet is created for the first date only.' : ''}
              </span>
            </Note>
          </div>
        ) : null}

        <p className="v3-small v3-muted v3-ns-foot">
          {batch.active ? BATCH_VISIBILITY : 'The runsheet is visible to people with access as soon as it is created.'}
        </p>
      </div>
    </Dialog>
  );
}

function ErrorLine({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p className="v3-err" id={id}>
      <ExclamationCircleIcon aria-hidden="true" className="v3-ic-s" />
      <span>{children}</span>
    </p>
  );
}

function Pick({
  id,
  name,
  checked,
  onChange,
  label,
  hint,
  describedBy,
  disabled,
  plain,
}: {
  id?: string;
  name: string;
  checked: boolean;
  onChange: () => void;
  label: ReactNode;
  hint?: ReactNode;
  describedBy?: string;
  disabled?: boolean;
  plain?: boolean;
}) {
  return (
    <label className="v3-pick">
      <input
        id={id}
        type="radio"
        name={name}
        checked={checked}
        disabled={disabled}
        aria-describedby={describedBy}
        onChange={onChange}
      />
      <span>
        <span className={plain ? undefined : 'v3-pick-t'}>{label}</span>
        {hint ? <span className="v3-pick-h">{hint}</span> : null}
      </span>
    </label>
  );
}

function TimeField({
  id,
  label,
  value,
  invalid,
  describedBy,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  invalid: boolean;
  describedBy?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="v3-field">
      <label className="v3-lab" htmlFor={id}>
        <span>{label}</span>
      </label>
      <input
        id={id}
        className="v3-inp"
        type="time"
        value={value}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
