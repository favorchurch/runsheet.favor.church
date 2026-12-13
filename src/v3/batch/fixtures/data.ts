/**
 * Fixture data for the batch create renders (batch-addition SPEC section 12, fixture notes):
 * Sunday Service has three sessions and eight upcoming weekly dates. Sun 13 Dec has all three
 * runsheets, Sun 20 Dec has 9:00 AM and 11:00 AM, Sun 27 Dec has none. Nothing here reaches Rock.
 */
import { planBatchOptions, type BatchMode, type BatchOptions } from '@/lib/v3/batch/batchPlan';
import type { ScheduleChoiceOption } from '@/server-actions/v3/services/scheduleChoices';
import { FIXTURE_GROUPS, fixtureScheduleChoices, fixtureServiceActions } from '@/v3/services/fixtures/data';
import type { ServiceGroupView } from '@/v3/services/model';
import type { ServiceActions } from '@/v3/services/types';
import { buildPreview, knownRunsheets, type KnownRunsheet, type RunRowState } from '../model';
import type { BatchRun } from '../useBatchCreate';

export const SUNDAY_9 = 501;
export const GROW_SCHEDULE = 520;
export const GROW_DATES = ['2026-12-19', '2027-01-09', '2027-01-16', '2027-01-23'];
export const GROW_CHOICES: ScheduleChoiceOption[] = [{ id: GROW_SCHEDULE, name: 'Grow Class', time: '2PM', categoryId: 3 }];

export const FIXTURE_KNOWN: KnownRunsheet[] = knownRunsheets(FIXTURE_GROUPS);

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** What getBatchOptions returns for a Sunday schedule on a Sunday: three sessions, eight weekly dates. */
export function sundayOptions(date: string, scheduleId = SUNDAY_9): BatchOptions {
  const onDate = fixtureScheduleChoices('sunday', date).map(({ id, name, time }) => ({ id, name, time }));
  const chosen = onDate.find((s) => s.id === scheduleId);
  const occurrences = chosen ? Array.from({ length: 8 }, (_, i) => ({ date: addDays(date, 7 * i), time: chosen.time })) : [];
  return planBatchOptions({ campus: 'MNL', type: 'sunday', date, scheduleId, onDate, occurrences });
}

/** The Grow course from Sat 19 Dec: four sessions. */
export function growOptions(): BatchOptions {
  return planBatchOptions({
    campus: 'MNL',
    type: 'grow',
    date: GROW_DATES[0],
    scheduleId: GROW_SCHEDULE,
    onDate: GROW_CHOICES.map(({ id, name, time }) => ({ id, name, time })),
    occurrences: GROW_DATES.map((date) => ({ date, time: '2PM' })),
  });
}

/** The first Grow session already has a runsheet. */
export function growKnown(): KnownRunsheet[] {
  const first = growOptions().course?.[0];
  return first ? [...FIXTURE_KNOWN, { id: 105, title: first.title, date: first.date, time: first.time }] : FIXTURE_KNOWN;
}

/** A batch run over the preview's rows; `states` lists the states of the new rows in order. */
export function fixtureRun(
  options: BatchOptions,
  mode: BatchMode,
  count: number,
  states: RunRowState[],
  phase: BatchRun['phase'],
  known: KnownRunsheet[] = FIXTURE_KNOWN,
): BatchRun {
  const preview = buildPreview(options, mode, count, known);
  if (!preview) throw new Error('fixture batch has no rows');
  let i = 0;
  const rows = preview.rows.map((r) => {
    const { existingId, ...row } = r;
    if (existingId !== null) return { ...row, state: 'skip' as const, channelId: existingId };
    const state = states[i] ?? 'wait';
    i += 1;
    return { ...row, state, channelId: state === 'done' ? 200 + i : null };
  });
  const busy = rows.findIndex((r) => r.state === 'busy');
  const round = rows.filter((r) => r.state !== 'skip').length;
  return {
    mode,
    rows,
    phase,
    k: phase === 'run' ? rows.filter((r) => r.state === 'done').length + (busy >= 0 ? 1 : 0) : round,
    total: round,
    input: { campus: 'MNL', type: 'sunday', date: rows[0].date, scheduleId: rows[0].scheduleId, templateId: 901, mode, count },
    fromTemplate: true,
  };
}

/** Service actions with batch create; fixtures never write, so every row reads as not created. */
export function fixtureBatchActions(): ServiceActions {
  return {
    ...fixtureServiceActions(true),
    getBatchOptions: async ({ type, date, scheduleId }) => ({
      ok: true,
      options: type === 'grow' ? growOptions() : sundayOptions(date, scheduleId),
    }),
    createBatch: async (input) => {
      const options = input.type === 'grow' ? growOptions() : sundayOptions(input.date, input.scheduleId);
      const rows = [...(options.sessions ?? []), ...(options.upcoming?.rows ?? []), ...(options.course ?? [])].filter((r) =>
        input.only?.includes(r.key),
      );
      return {
        ok: true,
        rows: rows.map((r) => ({ ...r, status: 'failed' as const, code: 'runsheet_failed' as const, message: 'Fixture only.' })),
      };
    },
  };
}

/** B13: the Services list after a batch for Sun 27 Dec. */
export function groupsAfterBatch(): ServiceGroupView[] {
  const meta = 'Main Auditorium · From template, not edited yet';
  return FIXTURE_GROUPS.map((group) =>
    group.key !== 'later'
      ? group
      : {
          ...group,
          services: [
            ...group.services,
            ...(['9AM', '11AM', '4PM'] as const).map((time, i) => ({
              ...group.services[0],
              id: 301 + i,
              time,
              date: '2026-12-27',
              title: 'MNL Sunday Service // 2026-12-27',
              meta,
              youServeRole: undefined,
              keyRolesLabel: undefined,
              flags: { youServe: false, changed: false, keyRolesUnfilled: false, teamOnly: null },
            })),
          ],
        },
  );
}
