'use server';

/**
 * A runsheet's prep start (issue 543, part D): the clock stored in the ForeignKey of its channel. That
 * field is the only thing written here. The event's time, its schedule and the channel name are not.
 */
import { z } from 'zod';
import { CallerRefused } from '@/auth0-hooks/server/callerSession';
import { isGlobalRunsheetTitle } from '@/lib/runsheetCampus';
import { formatMinutesToTimeWithSeconds, parseStartTimeFromRunsheetName, parseTimeToMinutes } from '@/lib/runsheetTime';
import { prepDayOffset } from '@/lib/v3/prep/model';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { rockGet, rockPatch } from '@/server-actions/internal/rockFetch';
import { WriteLockBusyError, withWriteLock } from '@/server-actions/internal/writeLock';
import { PG_INT4_MAX } from '@/server-actions/v3/internal/channelAccess';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import { fetchChannelChangeLog } from '@/server-actions/v3/internal/storeRepository';
import { failure, gateEdit, recordPlanChanges, writeRefusal, type PlanWriteContext } from '@/server-actions/v3/plan/operations';
import { invalidateServiceCaches } from '@/v3/actions/server/invalidateService';
import { titleStartMinutes } from '@/v3/workspace/heading';
import { formatClock } from '@/v3/workspace/model';
import {
  PREP_START_FIELD_KEY,
  type ChangePrepStartResult,
  type PrepStartState,
  type ReadPrepStartResult,
  type SavePrepStartInput,
  type StoredPrepStart,
  type UndoPrepStartInput,
} from './types';

const ChannelId = z.number().int().positive().max(PG_INT4_MAX);
/** Rock's ForeignKey holds 100 characters. */
const Stored = z.string().max(100).nullable();
const SaveSchema = z.object({ channelId: ChannelId, baseValue: Stored, start: z.string() });
const UndoSchema = z.object({ channelId: ChannelId, baseValue: Stored, restore: Stored });

const TIME_FIELD = /^([01]\d|2[0-3]):([0-5]\d)$/;
/** A stored clock as this app and the classic editor write one. */
const STORED_CLOCK = /^(0?[1-9]|1[0-2]):[0-5]\d(:[0-5]\d)? ?[AP]M$/i;
/** How far back the change log is read for the last change of prep start. */
const LOG_LOOKBACK = 500;

const INVALID_INPUT = 'Invalid prep start.';
const NOT_A_CLOCK = 'Enter a time for the prep start.';
const CANNOT_PUT_BACK = 'That prep start cannot be put back.';
const SAVE_FAILED = 'Could not save the prep start.';
const UNCONFIRMED = 'The prep start may have been saved. Reload to check.';
const READ_FAILED = 'Could not read the prep start.';

interface Channel {
  name: string;
  stored: StoredPrepStart;
}

const channelPath = (channelId: number) => `/ContentChannels/${channelId}`;

/** Straight from Rock: a clash is judged against what it holds now. */
async function readChannel(channelId: number): Promise<Channel> {
  const channel = (await rockGet(channelPath(channelId), { $select: 'Name,ForeignKey' }, true)) as
    | { Name?: string; ForeignKey?: string | null }
    | null;
  if (!channel) throw new Error('Rock returned no runsheet channel');
  return { name: channel.Name?.trim() ?? '', stored: channel.ForeignKey ?? null };
}

/** Where the runsheet starts with `stored`, as every reader of the field works it out. */
const startOf = (name: string, stored: StoredPrepStart) => parseTimeToMinutes(stored?.trim() || parseStartTimeFromRunsheetName(name));

const stateOf = (name: string, stored: StoredPrepStart): PrepStartState => ({ stored, startMinutes: startOf(name, stored) });

/** Rock may answer an empty field as "" or null: both are "nothing stored". */
const sameStored = (a: StoredPrepStart, b: StoredPrepStart) => (a ?? '') === (b ?? '');

/** The event's start when `minutes` is after it, else null. A name without a time has no event to be late for. */
function eventBefore(name: string, minutes: number): number | null {
  const event = titleStartMinutes(name);
  return event !== null && minutes + prepDayOffset(minutes, event) > event ? event : null;
}

/** The newest logged change of prep start, or null (no store, none, or the store failed). */
async function lastChange(channelId: number): Promise<V3ChangeLogEntry | null> {
  const config = getV3StoreConfig();
  if (!config) return null;
  try {
    const entries = await fetchChannelChangeLog(config, channelId, { limit: LOG_LOOKBACK });
    return entries.find((entry) => entry.fieldKey === PREP_START_FIELD_KEY) ?? null;
  } catch (error) {
    console.warn('[v3-prep] could not read the change log:', error instanceof Error ? error.message : error);
    return null;
  }
}

async function clash(channelId: number, name: string, mine: StoredPrepStart, theirs: StoredPrepStart): Promise<ChangePrepStartResult> {
  const entry = await lastChange(channelId);
  return {
    status: 'conflict',
    mine: stateOf(name, mine),
    theirs: stateOf(name, theirs),
    by:
      entry && sameStored(entry.afterValue, theirs)
        ? { personId: entry.actorPersonId, displayName: entry.actorDisplayName, changedAt: entry.changedAt }
        : null,
  };
}

interface Change {
  channelId: number;
  baseValue: StoredPrepStart;
  next: StoredPrepStart;
  /** Why `next` may not be stored on this channel, or null when it may. */
  refuse: (channel: Channel) => Promise<string | null>;
  /** A change that leaves the runsheet starting at the same time writes nothing. */
  skipSameStart?: boolean;
}

async function writeUnderLock(ctx: PlanWriteContext, change: Change): Promise<ChangePrepStartResult> {
  const { channelId, baseValue, next } = change;
  const held = await readChannel(channelId);
  const unchanged = (previous: StoredPrepStart): ChangePrepStartResult => ({
    status: 'saved',
    ...stateOf(held.name, held.stored),
    previous,
    history: { recorded: false, reason: 'unchanged' },
  });
  if (!sameStored(held.stored, baseValue)) {
    // Already what was asked for: a retry of a save that landed, or the same edit by someone else.
    return sameStored(held.stored, next) ? unchanged(baseValue) : clash(channelId, held.name, next, held.stored);
  }
  const refused = await change.refuse(held);
  if (refused) return failure('rejected', refused);
  if (sameStored(held.stored, next) || (change.skipSameStart && startOf(held.name, held.stored) === startOf(held.name, next))) {
    return unchanged(held.stored);
  }

  let writeError: unknown = null;
  try {
    await rockPatch(channelPath(channelId), { ForeignKey: next });
  } catch (error) {
    writeError = error;
  }
  // The write was sent, so it may have landed: drop the cached copies before anything else can fail.
  invalidateServiceCaches(channelId);
  let after: Channel;
  try {
    after = await readChannel(channelId);
  } catch (error) {
    console.warn('[v3-prep] could not read the prep start back:', error instanceof Error ? error.message : error);
    // Rock took the write, so history gets it now: sending it again finds it stored and records nothing.
    if (!writeError) await recordMove(ctx, held, next);
    return failure('rock-error', UNCONFIRMED);
  }
  if (!sameStored(after.stored, next)) {
    if (writeError && sameStored(after.stored, held.stored)) return failure('rock-error', SAVE_FAILED);
    return clash(channelId, held.name, next, after.stored);
  }

  const history = await recordMove(ctx, held, next);
  return { status: 'saved', ...stateOf(held.name, after.stored), previous: held.stored, history };
}

/** The version history entry of one change, from what the channel held to `next`. */
function recordMove(ctx: PlanWriteContext, held: Channel, next: StoredPrepStart) {
  const clock = (stored: StoredPrepStart) => formatClock(startOf(held.name, stored));
  const zone = isGlobalRunsheetTitle(held.name) ? ' MNL' : '';
  return recordPlanChanges(ctx, [
    {
      itemId: null,
      fieldKey: PREP_START_FIELD_KEY,
      beforeValue: held.stored,
      afterValue: next,
      summary: `Prep start moved from ${clock(held.stored)} to ${clock(next)}${zone}`,
    },
  ]);
}

async function changePrepStart(change: Change): Promise<ChangePrepStartResult> {
  // Before anything is read or locked.
  const refused = writeRefusal({ method: 'PATCH', path: channelPath(change.channelId) });
  if (refused) return refused;
  const gate = await gateEdit(change.channelId);
  if (!gate.ok) return gate.failure;

  try {
    return await withWriteLock(`runsheet:v3:field:${change.channelId}:0:prep-start`, () => writeUnderLock(gate.ctx, change));
  } catch (error) {
    if (error instanceof CallerRefused) return failure('unauthorized', error.message);
    if (error instanceof WriteLockBusyError) return failure('rock-error', error.message);
    console.error('[v3-prep] prep start change failed:', error instanceof Error ? error.message : error);
    return failure('rock-error', SAVE_FAILED);
  }
}

/** What the sheet opens with. For those who may edit the runsheet. */
export async function readPrepStart(channelId: number): Promise<ReadPrepStartResult> {
  if (!ChannelId.safeParse(channelId).success) return failure('invalid', INVALID_INPUT);
  const gate = await gateEdit(channelId);
  if (!gate.ok) return gate.failure;
  try {
    const { name, stored } = await readChannel(channelId);
    return { status: 'ready', ...stateOf(name, stored), eventMinutes: titleStartMinutes(name), global: isGlobalRunsheetTitle(name) };
  } catch (error) {
    console.error('[v3-prep] prep start read failed:', error instanceof Error ? error.message : error);
    return failure('rock-error', READ_FAILED);
  }
}

/** Stores a new prep start. It may be the event's own start, never later. */
export async function savePrepStart(input: SavePrepStartInput): Promise<ChangePrepStartResult> {
  const parsed = SaveSchema.safeParse(input);
  if (!parsed.success) return failure('invalid', INVALID_INPUT);
  const { channelId, baseValue, start } = parsed.data;
  const clock = TIME_FIELD.exec(start);
  if (!clock) return failure('rejected', NOT_A_CLOCK);
  const minutes = Number(clock[1]) * 60 + Number(clock[2]);

  return changePrepStart({
    channelId,
    baseValue,
    next: formatMinutesToTimeWithSeconds(minutes),
    skipSameStart: true,
    refuse: async ({ name }) => {
      const event = eventBefore(name, minutes);
      return event === null ? null : `Prep starts before the service, ${formatClock(event)}, or together with it.`;
    },
  });
}

/**
 * Puts back exactly what Rock held before a change, also "nothing stored". A value that could not be
 * saved today, set in the classic editor, goes back only when the change log says it was just replaced.
 */
export async function undoPrepStart(input: UndoPrepStartInput): Promise<ChangePrepStartResult> {
  const parsed = UndoSchema.safeParse(input);
  if (!parsed.success) return failure('invalid', INVALID_INPUT);
  const { channelId, baseValue, restore } = parsed.data;

  return changePrepStart({
    channelId,
    baseValue,
    next: restore,
    refuse: async ({ name }) => {
      if (!restore || (STORED_CLOCK.test(restore) && eventBefore(name, parseTimeToMinutes(restore)) === null)) return null;
      const last = await lastChange(channelId);
      return last && last.beforeValue === restore && sameStored(last.afterValue, baseValue) ? null : CANNOT_PUT_BACK;
    },
  });
}
