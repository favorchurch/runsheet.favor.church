'use server';

import { z } from 'zod';
import { CallerRefused } from '@/auth0-hooks/server/callerSession';
import { extractRunsheetCampus } from '@/lib/runsheetCampus';
import { serverLog } from '@/lib/serverLog';
import { APPLY_DELETE_FIELD_KEY } from '@/lib/v3/apply/types';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { DURATION_FIELD_KEY } from '@/lib/v3/plan/types';
import {
  activityRows,
  changesSince,
  nameOf,
  putBackLine,
  resetLine,
  risingOrders,
  savedRow,
  templateTypeOf,
  whyNotCopyable,
  whyNotRecreatable,
} from '@/lib/v3/reset/model';
import type {
  BlockedRow,
  EditingNow,
  PreviewPutBackResult,
  PutBackPreview,
  ReadOpenResetResult,
  ReadResetResult,
  ResetFacts,
  ResetFailure,
  ResetRecord,
  RowContent,
  SavedRow,
  StartPutBackResult,
  StartResetResult,
  StepResetResult,
  WantedRow,
} from '@/lib/v3/reset/types';
import type { V3ChangeEntryInput, V3StoreActor, V3StoreConfig } from '@/lib/v3/store/types';
import { readTemplateRecords } from '@/lib/v3/templates/defaults';
import { isTemplateChannelName, resolveDefaultTemplate, RUNSHEET_CONTENT_CHANNEL_TYPE_ID, type TemplateRecord } from '@/lib/v3/templates/model';
import { restoredFrom, restoredFromPoint } from '@/server-actions/v3/apply/restorable';
import { requireV3ChannelEditAccess, requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import { fetchActiveChannelPresence } from '@/server-actions/v3/internal/storeRepository';
import { callerRefusal } from '@/server-actions/v3/plan/callerRefusal';
import { opMarker, pendingMarker, readChannelRows, readItemColumns, type RockItem } from '@/server-actions/v3/plan/operations';
import { ChannelIdSchema } from '@/server-actions/v3/plan/schemas';
import { readFamilies } from '@/server-actions/v3/store/appliedDeletes';
import { rockTemplateClient } from '@/server-actions/v3/templates/rockTemplateClient';
import { hash, markOperation, readLatestOperation, readRecord, saveRecord, type Operation } from './records';
import { differences, placeOf, progressOf, runStep, type Work } from './steps';

const log = serverLog('v3Reset');

const RevisionSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const RequestKeySchema = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);
const SeenSchema = z.string().min(1).max(200);
const ReadSchema = z.object({ channelId: ChannelIdSchema });
const StartSchema = ReadSchema.extend({ requestKey: RequestKeySchema, seen: SeenSchema });
const RevisionInputSchema = ReadSchema.extend({ revision: RevisionSchema });
const StartPutBackSchema = RevisionInputSchema.extend({ requestKey: RequestKeySchema, seen: SeenSchema });

/** The one lock a runsheet's resets and put backs share; no activity has id 0. */
const lockReset = (channelId: number) => acquireFieldLock(channelId, 0, 'reset');
/** A reset that was started but has written nothing yet holds others off for this long. */
const NOT_BEGUN_MS = 2 * 60_000;

const failed = (reason: ResetFailure['reason'], error: string): ResetFailure => ({ status: 'failed', reason, error });
const NOT_READ = 'Could not read this runsheet. Nothing was changed. Try again.';
const NO_STORE = 'Version history is not available, so the runsheet cannot be saved first.';
const NOT_SAVED = 'Could not save the runsheet first, so nothing was changed. Try again.';

interface Caller {
  channelId: number;
  channelName: string;
  actor: V3StoreActor;
  config: V3StoreConfig;
}

const presentRows = (rows: readonly RockItem[]) => activityRows(rows).map(savedRow);

/** The edit gate, then the write check, before anything else is read. */
async function guarded<T extends { channelId: number }, R>(
  schema: z.ZodType<T>,
  input: unknown,
  run: (caller: Caller, data: T) => Promise<R>,
): Promise<R | ResetFailure> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return failed('invalid', 'Invalid reset request.');
  const { channelId } = parsed.data;
  const access = await requireV3ChannelEditAccess(channelId);
  if (!access.allowed) return failed(access.notFound ? 'not-found' : 'unauthorized', access.error);
  if (isTemplateChannelName(access.channelName)) return failed('invalid', 'A template cannot be reset.');
  const refused = callerRefusal({ method: 'DELETE', path: '/ContentChannelItems' });
  if (refused) return failed('unauthorized', refused);
  const config = getV3StoreConfig();
  if (!config) return failed('unavailable', NO_STORE);
  try {
    return await run({ channelId, channelName: access.channelName, actor: access.actor, config }, parsed.data);
  } catch (error) {
    if (error instanceof CallerRefused) return failed('unauthorized', error.message);
    log.warn('A reset request failed:', error instanceof Error ? error.message : error);
    return failed('unavailable', NOT_READ);
  }
}

const isUnfinished = ({ mark }: Operation) => mark === null || mark === 'begun';

/** Runs `work` while no other reset or put back of this runsheet does. */
async function locked<R>(caller: Caller, busy: (by: string | null) => R, work: () => Promise<R>): Promise<R> {
  const release = await lockReset(caller.channelId);
  if (!release) {
    const running = await readLatestOperation(caller.config, caller.channelId).catch(() => null);
    return busy(running && isUnfinished(running) ? running.point.actorDisplayName : null);
  }
  try {
    return await work();
  } finally {
    await release();
  }
}

const workOf = (caller: Caller, { point, record }: Pick<Operation, 'point' | 'record'>): Work => ({
  channelId: caller.channelId,
  revision: point.revision,
  record,
});

/** Whether an operation still has work to do. One that has written nothing counts only for a short time. */
function isOpen(caller: Caller, operation: Operation, rows: readonly RockItem[]): 'begun' | 'waiting' | null {
  if (!isUnfinished(operation)) return null;
  if (operation.mark === 'begun') {
    const { done, total } = progressOf(workOf(caller, operation), rows);
    return done === total ? null : 'begun';
  }
  return Date.now() - Date.parse(operation.point.changedAt) < NOT_BEGUN_MS ? 'waiting' : null;
}

/** Someone else with an activity open. Throws when that cannot be read. */
async function otherEditor(caller: Caller, rows: readonly RockItem[]): Promise<EditingNow | null> {
  const present = await fetchActiveChannelPresence(caller.config, caller.channelId);
  const other = present.find((entry) => entry.personId !== caller.actor.personId && entry.mode === 'editing');
  if (!other) return null;
  const row = rows.find(({ Id }) => Id === other.editingItemId);
  return { name: other.displayName, activity: row ? nameOf(savedRow(row)) : null };
}

async function defaultTemplate(channelName: string): Promise<TemplateRecord | null> {
  const campus = extractRunsheetCampus(channelName);
  if (!campus) return null;
  const template = resolveDefaultTemplate(await readTemplateRecords(rockTemplateClient), campus, templateTypeOf(channelName));
  return template && (await requireV3ChannelViewAccess(template.id)).allowed ? template : null;
}

interface Read {
  facts: ResetFacts;
  saved: SavedRow[];
  rows: RockItem[];
  /** The template's rows, without what ties them to the template. */
  made: RowContent[];
}

function firstBlocked(rows: readonly RockItem[], why: (row: RockItem) => string | null, prefix = ''): BlockedRow | null {
  for (const row of rows) {
    const reason = why(row);
    if (reason) return { activity: `${prefix}${nameOf(savedRow(row))}`, reason };
  }
  return null;
}

/** The runsheet and its default template as they are now, or null without one. */
async function readFacts(caller: Caller): Promise<Read | null> {
  const template = await defaultTemplate(caller.channelName);
  if (!template) return null;
  const [rows, templateRows, columns] = await Promise.all([
    readChannelRows(caller.channelId),
    readChannelRows(template.id),
    readItemColumns(caller.channelId, RUNSHEET_CONTENT_CHANNEL_TYPE_ID),
  ]);
  const writable = new Set([DURATION_FIELD_KEY, ...columns.flatMap(({ id, key }) => (id ? [key] : []))]);
  const source = activityRows(templateRows);
  const made = source.map((row): RowContent => {
    const { title, values, item } = savedRow(row);
    const { [SIBLINGKEY_ATTRIBUTE_KEY]: _lineage, ...own } = values;
    return { title: title || 'New Segment', values: own, ...(item ? { item } : {}) };
  });
  const saved = presentRows(rows);
  const updated = [template.modifiedDateTime, ...templateRows.map((row) => (row as { ModifiedDateTime?: string | null }).ModifiedDateTime)];
  const editing = await otherEditor(caller, rows).catch(() => null);
  return {
    saved,
    rows,
    made,
    facts: {
      status: 'ready',
      activityCount: saved.length,
      template: {
        id: template.id,
        name: template.name,
        activityCount: made.length,
        updatedAt: updated.reduce<string | null>((latest, at) => (at && (!latest || at > latest) ? at : latest), null),
      },
      seen: `${hash(saved)}.${hash([template.id, template.name, made])}`,
      editing,
      blocked:
        firstBlocked(activityRows(rows), (row) => whyNotRecreatable(row, writable)) ??
        firstBlocked(source, (row) => whyNotCopyable(row, writable), 'Template: '),
    },
  };
}

/** Which activity each restored copy stands for, kept in the log because the row's own name goes with it. */
function copyLinks(caller: Caller, rows: readonly RockItem[], going: ReadonlySet<number>, summary: string): V3ChangeEntryInput[] {
  return rows.flatMap((row) => {
    const from = going.has(row.Id) ? restoredFrom(row, caller.channelId) : null;
    return from === null ? [] : [{ itemId: row.Id, fieldKey: APPLY_DELETE_FIELD_KEY, beforeValue: String(from), summary }];
  });
}

/** What a reset would do to this runsheet. Writes nothing. */
export async function readReset(input: { channelId: number }): Promise<ReadResetResult> {
  return guarded(ReadSchema, input, async (caller): Promise<ReadResetResult> => (await readFacts(caller))?.facts ?? { status: 'none' });
}

/**
 * Saves the whole runsheet, and with that starts a reset; stepReset then does it. Sending the same
 * `requestKey` again answers with the reset it already started.
 */
export async function startReset(input: { channelId: number; requestKey: string; seen: string }): Promise<StartResetResult> {
  return guarded(StartSchema, input, (caller, { requestKey, seen }) =>
    locked<StartResetResult>(caller, (by) => ({ status: 'busy', by }), async () => {
      const latest = await readLatestOperation(caller.config, caller.channelId);
      if (latest?.point.afterValue === requestKey) return { status: 'started', revision: latest.point.revision };
      const read = await readFacts(caller);
      if (!read) return { status: 'none' };
      const open = latest && isOpen(caller, latest, read.rows);
      if (open === 'begun' || (open === 'waiting' && latest!.point.actorPersonId !== caller.actor.personId)) {
        return { status: 'busy', by: latest!.point.actorDisplayName };
      }
      if (read.facts.seen !== seen) return { status: 'changed', facts: read.facts };
      let editing: EditingNow | null;
      try {
        editing = await otherEditor(caller, read.rows);
      } catch {
        return failed('unavailable', 'Could not check who is editing, so nothing was changed. Try again.');
      }
      if (editing) return { status: 'editing', ...editing };
      if (read.facts.blocked) return { status: 'refused', ...read.facts.blocked };

      const below = read.rows.reduce((max, row) => Math.max(max, row.Order ?? 0), 0);
      const { id, name } = read.facts.template;
      const record: ResetRecord = {
        kind: 'reset',
        template: { id, name },
        of: null,
        activities: read.saved,
        wanted: read.made.map((content, index) => ({ ...content, order: below + index + 1, liveId: null, was: null })),
      };
      const summary = resetLine(name, read.saved.length, read.made.length);
      const links = copyLinks(caller, read.rows, new Set(read.saved.map((row) => row.id)), summary);
      const revision = await saveRecord(caller.config, caller.channelId, caller.actor, { requestKey, summary, record, links });
      return revision === null ? { status: 'not-saved', error: NOT_SAVED } : { status: 'started', revision };
    }),
  );
}

/** Does the next part of a reset or put back. Send it until the answer is no longer `working`; sending it again is safe. */
export async function stepReset(input: { channelId: number; revision: number }): Promise<StepResetResult> {
  return guarded(RevisionInputSchema, input, (caller, { revision }) =>
    locked<StepResetResult>(
      caller,
      () => ({ status: 'stopped', reason: 'busy', changed: true, error: 'Someone else is resetting this runsheet.' }),
      async () => {
        const latest = await readLatestOperation(caller.config, caller.channelId);
        if (!latest || latest.point.revision < revision) return failed('not-found', 'This reset was not found, so nothing was changed. Start it again.');
        if (latest.point.revision !== revision) {
          return { status: 'stopped', reason: 'replaced', changed: true, error: 'A later reset or put back took over.' };
        }
        const work = workOf(caller, latest);
        if (latest.mark === 'done') return { status: 'done' };
        if (latest.mark === 'differs') {
          const activities = differences(work, await readChannelRows(caller.channelId));
          return activities.length > 0 ? { status: 'differs', activities } : { status: 'done' };
        }
        const mark = (how: 'begun' | 'done' | 'differs' | 'void') => markOperation(caller.config, caller.channelId, caller.actor, latest.point, how);
        if (!latest.mark && !(await mark('begun'))) return failed('unavailable', NOT_SAVED);
        const result = await runStep(work, latest.mark === 'begun');
        if (result.status === 'done' || result.status === 'differs') await mark(result.status);
        else if (result.status === 'stopped' && !result.changed) await mark('void');
        return result;
      },
    ),
  );
}

function isHalfMade(row: RockItem, channelId: number, resets: ReadonlySet<number>): boolean {
  if (!row.ForeignKey?.startsWith(pendingMarker(opMarker('')))) return false;
  return row.ForeignKey.startsWith(pendingMarker(opMarker(`rs-${channelId}-`))) || resets.has(restoredFromPoint(row, channelId) ?? 0);
}

interface PutBackRead {
  target: ResetRecord;
  rows: RockItem[];
  saved: SavedRow[];
  wanted: WantedRow[];
  going: Set<number>;
  preview: PutBackPreview;
}

/** What putting back the runsheet saved with `revision` takes. Null when that revision saved none. */
async function readPutBack(caller: Caller, revision: number): Promise<PutBackRead | null> {
  const { channelId, config } = caller;
  const [target, latest, rows] = await Promise.all([
    readRecord(config, channelId, revision),
    readLatestOperation(config, channelId),
    readChannelRows(channelId),
  ]);
  if (!target) return null;
  const { familyOf, links, resets } = await readFamilies(config, channelId, rows);
  const live = activityRows(rows);
  const saved = live.map(savedRow);
  // A row a reset or put back began and did not fill holds only part of an activity. Other requests leave whole ones.
  const half = new Set(live.filter((row) => isHalfMade(row, channelId, resets)).map((row) => row.Id));
  const whole = live.filter((row) => !half.has(row.Id));
  const taken = new Set<number>();
  const standIn = (id: number) => {
    const family = familyOf(id);
    const found = whole.find((row) => !taken.has(row.Id) && row.Id === id) ?? whole.find((row) => !taken.has(row.Id) && family.includes(row.Id));
    if (found) taken.add(found.Id);
    return found;
  };
  const orders = risingOrders(target.activities);
  const wanted = target.activities.map(({ id, ...content }, index): WantedRow => ({ ...content, order: orders[index], liveId: standIn(id)?.Id ?? null, was: id }));
  const going = new Set(saved.map((row) => row.id).filter((id) => !taken.has(id)));

  const work: Work = { channelId, revision, record: target };
  const { allMade } = progressOf(work, rows);
  const contents = new Map(saved.map((row) => [row.id, row]));
  const asNow = (row: RockItem | undefined) => (row ? { key: row.Id, content: contents.get(row.Id)! } : null);
  const current = latest?.point.revision === revision;
  /** This runsheet was put back already, so its own activities are what should be there. */
  const undone = latest?.record.kind === 'put-back' && latest.record.of === revision && !isUnfinished(latest);
  // What the operation left: the saved rows still there, and those it made. A row that is missing counts as
  // removed only where nothing else explains it.
  const expected = [
    ...target.activities.flatMap((content, index) => {
      const row = live.find(({ Id }) => Id === wanted[index].liveId);
      return row || undone ? [{ content, now: asNow(row) }] : [];
    }),
    ...target.wanted.flatMap((content, index) => {
      const place = placeOf(work, rows, content, index);
      if (place) return place.state === 'made' ? [{ content, now: asNow(place.row) }] : [];
      return current && allMade ? [{ content, now: null }] : [];
    }),
  ];
  const { changes, moved } = changesSince(
    expected,
    saved.filter((row) => !half.has(row.id)).map((content) => ({ key: content.id, content })),
  );
  return {
    target,
    rows,
    saved,
    wanted,
    going,
    preview: {
      status: 'ready',
      back: wanted.length,
      go: going.size,
      changes,
      moved,
      editing: await otherEditor(caller, rows).catch(() => null),
      seen: hash([revision, saved, links]),
    },
  };
}

const NOTHING_SAVED = 'There is no saved runsheet for this version.';

/** What putting back the runsheet saved with `revision` would undo. Writes nothing. */
export async function previewPutBack(input: { channelId: number; revision: number }): Promise<PreviewPutBackResult> {
  return guarded(
    RevisionInputSchema,
    input,
    async (caller, { revision }): Promise<PreviewPutBackResult> => (await readPutBack(caller, revision))?.preview ?? failed('not-found', NOTHING_SAVED),
  );
}

/**
 * Saves the runsheet as it is now, and with that starts putting back the one saved with `revision`;
 * stepReset then does it. It takes over from a reset or put back that stopped part way: what that one made
 * is saved and counted too, so an edit that held it up is shown first and never blocks the way back.
 */
export async function startPutBack(input: { channelId: number; revision: number; requestKey: string; seen: string }): Promise<StartPutBackResult> {
  return guarded(StartPutBackSchema, input, (caller, { revision, requestKey, seen }) =>
    locked<StartPutBackResult>(caller, (by) => ({ status: 'busy', by }), async () => {
      const latest = await readLatestOperation(caller.config, caller.channelId);
      if (latest?.point.afterValue === requestKey) return { status: 'started', revision: latest.point.revision };
      const read = await readPutBack(caller, revision);
      if (!read) return failed('not-found', NOTHING_SAVED);
      if (read.preview.seen !== seen) return { status: 'changed', preview: read.preview };

      const { template } = read.target;
      const record: ResetRecord = { kind: 'put-back', template, of: revision, activities: read.saved, wanted: read.wanted };
      const summary = putBackLine(template.name, read.wanted, read.going.size);
      const links = copyLinks(caller, read.rows, read.going, summary);
      const started = await saveRecord(caller.config, caller.channelId, caller.actor, { requestKey, summary, record, links });
      return started === null ? { status: 'not-saved', error: NOT_SAVED } : { status: 'started', revision: started };
    }),
  );
}

/** A reset or put back that has begun and is not complete, for anyone who may edit, on any device. */
export async function readOpenReset(input: { channelId: number }): Promise<ReadOpenResetResult> {
  return guarded(ReadSchema, input, async (caller): Promise<ReadOpenResetResult> => {
    const latest = await readLatestOperation(caller.config, caller.channelId);
    if (!latest || !isUnfinished(latest)) return { status: 'none' };
    const rows = await readChannelRows(caller.channelId);
    if (isOpen(caller, latest, rows) !== 'begun') return { status: 'none' };
    const release = await lockReset(caller.channelId);
    await release?.();
    const { done, total } = progressOf(workOf(caller, latest), rows);
    return {
      status: 'open',
      revision: latest.point.revision,
      kind: latest.record.kind,
      template: latest.record.template.name,
      by: latest.point.actorDisplayName,
      at: latest.point.changedAt,
      running: !release,
      done,
      total,
      putBack: latest.record.of ?? latest.point.revision,
    };
  });
}
