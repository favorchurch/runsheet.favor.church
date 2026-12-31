'use server';

import { createHash } from 'crypto';
import { z } from 'zod';
import { CallerRefused } from '@/auth0-hooks/server/callerSession';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { buildServicePlan } from '@/lib/v3/plan/planModel';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { SONG_FIELD_KEY, type ServicePlan } from '@/lib/v3/plan/types';
import { requireV3ChannelEditAccess } from '@/server-actions/v3/internal/channelAccess';
import { loadSharedPlanDetails } from '@/server-actions/v3/internal/sharedPlanSource';
import { appendCopiedActivity, rollbackCopiedField, runSaveField, type CopiedFieldWrite, type PlanWriteContext, type RollbackOutcome, type SaveTrace } from '@/server-actions/v3/plan/operations';
import { callerRefusal } from '@/server-actions/v3/plan/callerRefusal';
import { ChannelIdSchema, ItemIdSchema } from '@/server-actions/v3/plan/schemas';
import { copyFromOrder, landCopyFrom, planCopyFrom, type CopyFromApplyResult, type CopyFromPreviewResult, type LoadCopySourceResult } from '../copyFrom';
import { COPY_ROWS_LIMIT, planCopyRows, selectedCopyUpdates, type CopyPreviewRow, type CopyRowsApplyInput, type CopyRowsApplyResult, type CopyRowsInput, type CopyRowsPreviewResult } from '../copyRows';
import { copyTargets } from '../services';
import type { ListServicesResult } from '../types';
import { copyFromAccess, findCopySources, readCopySource } from './copyFrom';

const Selection = z.object({
  sourceId: ChannelIdSchema,
  targetId: ChannelIdSchema,
  itemIds: z.array(ItemIdSchema).min(1).max(COPY_ROWS_LIMIT),
  includePeople: z.boolean(),
});
const Application = Selection.extend({
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  replaceFields: z.array(z.string().min(1).max(140)).max(2000),
});
const outdated = 'This plan changed since preview. Review it again before copying.';
const failed = 'Could not finish this copy. Reload the destination and check what saved before retrying.';
const interrupted = 'The copy was interrupted.';
const FATAL_REASONS = new Set(['unauthorized', 'rock-error']);

interface CopiedField {
  label: string;
  write: CopiedFieldWrite;
  /** A key a song write cleared: it goes back only with that song. */
  ofSong?: true;
}

function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** Takes back, newest first, the fields already copied to one row, and says in plain words how that went. */
async function putRowBack(ctx: PlanWriteContext, fields: readonly CopiedField[]): Promise<string> {
  const outcomes: Array<{ label: string; outcome: RollbackOutcome }> = [];
  /** How the row's song went back, which is before its cleared key is. */
  let song: RollbackOutcome | undefined;
  for (const { label, write, ofSong } of [...fields].reverse()) {
    let outcome: RollbackOutcome;
    try {
      // A song that is not what it was keeps no key of the song before.
      outcome = ofSong && song && song !== 'restored' && song !== 'unchanged' ? 'changed' : await rollbackCopiedField(ctx, write);
    } catch {
      outcome = 'unknown';
    }
    if (write.key === SONG_FIELD_KEY) song = outcome;
    outcomes.push({ label, outcome });
  }
  const labels = (outcome: RollbackOutcome) => outcomes.filter((entry) => entry.outcome === outcome).map((entry) => entry.label);
  const stillHold = labels('still-held');
  const mayHold = labels('unknown');
  const changed = labels('changed');
  const restored = labels('restored');
  const others = restored.length > 0 && changed.length + stillHold.length + mayHold.length > 0;
  return [
    stillHold.length || mayHold.length ? 'This row could not be fully put back.' : '',
    stillHold.length ? `Still holds copied values: ${stillHold.join(', ')}.` : '',
    mayHold.length ? `May still hold copied values: ${mayHold.join(', ')}.` : '',
    restored.length ? (others ? 'The other copied fields were put back to how they were.' : 'This row was put back to how it was.') : '',
    changed.length ? `Left as someone else changed it: ${changed.join(', ')}.` : '',
  ].filter(Boolean).join(' ');
}

/** What differs between copying into another service and copying from one. */
interface CopyMode {
  /** From another service: the open runsheet receives the rows. */
  from: boolean;
  access: (input: CopyRowsInput) => Promise<{ ctx: PlanWriteContext; sourceName: string; targetName: string } | null>;
  badSelection: string;
  denied: string;
}

function eligible(input: CopyRowsInput): boolean {
  return input.sourceId !== input.targetId && new Set(input.itemIds).size === input.itemIds.length;
}

async function accessPair(input: CopyRowsInput) {
  const [source, target] = await Promise.all([
    requireV3ChannelEditAccess(input.sourceId),
    requireV3ChannelEditAccess(input.targetId),
  ]);
  if (!source.allowed || !target.allowed) return null;
  const ctx = { channelId: input.targetId, actor: target.actor };
  // Re-evaluate on the server, not just against the menu options saved in the browser.
  if (copyTargets({ channelId: input.sourceId, name: source.channelName }, [{ channelId: input.targetId, name: target.channelName, time: '' }]).length !== 1) return null;
  return { ctx, sourceName: source.channelName, targetName: target.channelName };
}

const TO: CopyMode = { from: false, access: accessPair, badSelection: 'Select valid rows and a different destination service.', denied: 'You cannot copy to this service.' };
const FROM: CopyMode = { from: true, access: copyFromAccess, badSelection: 'Select valid rows and a different source service.', denied: 'You cannot copy from this service.' };

/** Everything a row of either runsheet holds, and where it stands. */
function contents(plan: ServicePlan) {
  return [plan.serviceStartMinutes, plan.activities.map(({ id, order, fields }) => [id, order, fields])];
}

async function freshPreview(mode: CopyMode, input: CopyRowsInput, access: NonNullable<Awaited<ReturnType<CopyMode['access']>>>) {
  // Bypass the shared cache and omit any caller-specific roster data and restricted notes.
  const [source, target] = await Promise.all([loadSharedPlanDetails(input.sourceId, true), loadSharedPlanDetails(input.targetId, true)]);
  if (source.details.name !== access.sourceName || target.details.name !== access.targetName) return null;
  const sourcePlan = buildServicePlan({ details: source.details, canEdit: true, roster: null });
  const targetPlan = buildServicePlan({ details: target.details, canEdit: true, roster: null });
  const args = [sourcePlan, targetPlan, input.itemIds, input.includePeople, Boolean(target.hasSongField), { source: source.rowLineage, target: target.rowLineage }] as const;
  const { rows, here } = mode.from ? planCopyFrom(...args) : { rows: planCopyRows(...args), here: undefined };
  if (rows.length !== input.itemIds.length) return null;
  const fingerprint = createHash('sha256').update(JSON.stringify([
    input.sourceId,
    input.targetId,
    input.includePeople,
    access.sourceName,
    access.targetName,
    rows,
    // Copying in shows where every row lands, so any change to either runsheet asks for a new preview.
    ...(mode.from ? [contents(sourcePlan), contents(targetPlan)] : []),
  ])).digest('hex');
  // A music row with no song picked stores "0", which the plan shows as no song.
  const unpickedSongRows = new Set(target.details.items.filter((item) => item.songItemId === 0).map((item) => item.id));
  return { rows, here, fingerprint, unpickedSongRows };
}

async function previewCopy(mode: CopyMode, input: CopyRowsInput): Promise<CopyRowsPreviewResult> {
  const parsed = Selection.safeParse(input);
  if (!parsed.success || !eligible(parsed.data)) return { success: false, error: mode.badSelection };
  try {
    const access = await mode.access(parsed.data);
    if (!access) return { success: false, error: mode.denied };
    const preview = await freshPreview(mode, parsed.data, access);
    return preview ? {
      success: true,
      preview: { fingerprint: preview.fingerprint, rows: preview.rows.map(({ identity: _identity, ...row }) => row), ...(preview.here ? { here: preview.here } : {}) },
    } : { success: false, error: 'The selected rows or services changed. Reload and try again.' };
  } catch {
    return { success: false, error: 'Could not read this service. Nothing was copied.' };
  }
}

async function applyCopy(mode: CopyMode, input: CopyRowsApplyInput): Promise<CopyRowsApplyResult> {
  const result: CopyRowsApplyResult = { added: 0, updated: 0, failures: [] };
  // Only copying in says what it wrote; copying to another service answers as it always has.
  const wrote: Pick<CopyFromApplyResult, 'addedItemIds' | 'updatedRows'> | undefined = mode.from ? { addedItemIds: [], updatedRows: [] } : undefined;
  const parsed = Application.safeParse(input);
  const stop = (error: string) => ({ ...result, ...wrote, error });
  if (!parsed.success || !eligible(parsed.data)) return stop(mode.badSelection);
  const selection = parsed.data;
  try {
    const access = await mode.access(selection);
    if (!access) return stop(mode.denied);
    const refused = callerRefusal({ method: 'POST', path: '/ContentChannelItems' });
    if (refused) return stop(refused);
    const lock = await acquireFieldLock(selection.targetId, 0, 'copy-rows');
    if (!lock) return stop('Another copy is running for this service. Preview again in a moment.');
    const checkLease = async () => { if (!(await lock.renew())) throw new Error('Copy lease expired.'); };
    try {
      const preview = await freshPreview(mode, selection, access);
      if (!preview || preview.fingerprint !== selection.fingerprint) return stop(outdated);
      const allowed = new Set(preview.rows.flatMap((row) => row.updates.filter((cell) => cell.conflict).map((cell) => cell.id)));
      if (selection.replaceFields.some((key) => !allowed.has(key))) return stop(outdated);
      const replacements = new Set(selection.replaceFields);

      // Copying in puts changes before new rows, so a heading is checked against the times it will land in.
      const queue = mode.from ? copyFromOrder(preview.rows) : preview.rows;
      // A heading held back with nothing ticked is added once the ticked replacements make room for it.
      const tooEarly = preview.here ? landCopyFrom(preview.here, preview.rows, replacements).tooEarly : new Set<number>();
      const isNew = (row: CopyPreviewRow) => row.kind === 'add' || (Boolean(row.heldForEnd) && !tooEarly.has(row.sourceId));
      // Copying in also names the rows a stopped copy never reached.
      const waiting = new Set(mode.from ? queue.filter((row) => isNew(row) || selectedCopyUpdates(row, replacements).length > 0) : []);
      let adding: CopyPreviewRow | null = null;
      const listUnreached = () => {
        if (adding && waiting.delete(adding)) result.failures.push(`${adding.title}: ${interrupted} Check whether it was added.`);
        for (const row of waiting) result.failures.push(`${row.title}: Not copied.`);
      };
      const abandon = () => {
        listUnreached();
        return stop(failed);
      };

      try {
        // Rock throttles bursts. Each destination and row runs in order; every edit has an independent
        // field-level concurrency check as well as the reviewed snapshot check above.
        for (const row of queue) {
          await checkLease();
          if (isNew(row)) {
            adding = row;
            const add = await appendCopiedActivity(access.ctx, row.addFields, row.identity, checkLease);
            adding = null;
            waiting.delete(row);
            if (add.status === 'saved') {
              result.added += 1;
              wrote?.addedItemIds.push(add.itemId);
            } else {
              result.failures.push(`${row.title}: ${add.error}`);
              if (add.reason === 'unauthorized' || add.reason === 'rock-error') return abandon();
            }
            continue;
          }
          waiting.delete(row);
          // The first field that does not save ends this row, and the fields already written to it are taken back.
          const copied: CopiedField[] = [];
          let saves = 0;
          // A song written to this row clears its key, so a key copied with it is saved over an empty one.
          let songSaved = false;
          let halt: { label: string; message: string; fatal: boolean } | null = null;
          for (const { field, base } of selectedCopyUpdates(row, replacements)) {
            const trace: SaveTrace = {};
            let saved: Awaited<ReturnType<typeof runSaveField>> | null = null;
            let copyLeaseLost = false;
            try {
              await checkLease();
              // The save compares against what Rock stores, so a row with an unpicked song is saved over "0".
              const baseValue = field.key === SONG_FIELD_KEY && preview.unpickedSongRows.has(row.targetId!) ? '0'
                : field.key === SONG_KEYS_FIELD_KEY && songSaved ? ''
                : base.raw;
              saved = await runSaveField(access.ctx, { itemId: row.targetId!, field: field.key, baseValue, value: field.raw }, row.identity, trace);
              await checkLease();
            } catch {
              // A lost copy lease or an unexpected error: stop, but only after this row is put back.
              copyLeaseLost = saved !== null;
            }
            // Set just before a Rock request that writes the field went out: a save that stopped first has none.
            // A field reported as saved without a change was not written by this copy, unless Rock errored on the way.
            const unchanged = saved?.status === 'saved' && saved.history.reason === 'unchanged' && !trace.rockError;
            // The key a song write took is put back with the row, after the song itself.
            const cleared = trace.clearedKeys;
            if (cleared) {
              const write: CopiedFieldWrite = { itemId: row.targetId!, key: SONG_KEYS_FIELD_KEY, kind: 'songKeys', before: { value: cleared }, written: '', wrote: '', confirmed: true };
              copied.push({ label: 'Song key', write, ofSong: true });
            }
            if (field.key === SONG_FIELD_KEY && saved?.status === 'saved' && !unchanged) songSaved = true;
            if (trace.attempt && !unchanged) copied.push({ label: field.label, write: { ...trace.attempt, itemId: row.targetId!, written: field.raw } });
            if (saved?.status === 'saved' && !trace.rockError && !copyLeaseLost) {
              saves += 1;
              continue;
            }
            // A Rock write that errored stops the copy, even when the read-back then showed the copied value or another one.
            halt = !saved
              ? { label: field.label, message: interrupted, fatal: true }
              : trace.rockError
                ? { label: field.label, message: trace.rockError, fatal: true }
                : {
                  label: field.label,
                  message: saved.status === 'conflict' ? 'Changed during copy; left untouched.' : saved.status === 'failed' ? saved.error : interrupted,
                  fatal: copyLeaseLost || (saved.status === 'failed' && FATAL_REASONS.has(saved.reason)),
                };
            break;
          }
          if (!halt) {
            if (saves > 0) result.updated += 1;
            if (copied.length) {
              // A title Rock holds only on the item has no attribute value. With no read-back under the
              // lease, the value sent stands for the one now in Rock. A cleared key that was then written is one change.
              const fields = new Map<string, { key: string; before: string; now: string }>();
              for (const { write } of copied) {
                const before = fields.get(write.key)?.before ?? (write.before.value || write.before.title || '');
                fields.set(write.key, { key: write.key, before, now: write.wrote ?? write.written });
              }
              wrote?.updatedRows.push({ itemId: row.targetId!, fields: [...fields.values()] });
            }
            continue;
          }
          const note = copied.length ? await putRowBack(access.ctx, copied) : '';
          result.failures.push(`${row.title} · ${halt.label}: ${sentence(halt.message)}${note ? ` ${note}` : ''}`);
          if (halt.fatal) return abandon();
        }
      } catch (error) {
        listUnreached();
        throw error;
      }
      return { ...result, ...wrote };
    } finally {
      await lock();
    }
  } catch (error) {
    return stop(error instanceof CallerRefused ? error.message : failed);
  }
}

export async function previewCopyRows(input: CopyRowsInput): Promise<CopyRowsPreviewResult> {
  return previewCopy(TO, input);
}

export async function applyCopyRows(input: CopyRowsApplyInput): Promise<CopyRowsApplyResult> {
  return applyCopy(TO, input);
}

export async function listCopySources(targetId: number): Promise<ListServicesResult> {
  return findCopySources(targetId);
}

export async function loadCopySource(input: { sourceId: number; targetId: number }): Promise<LoadCopySourceResult> {
  return readCopySource(input);
}

export async function previewCopyFrom(input: CopyRowsInput): Promise<CopyFromPreviewResult> {
  // The from mode always plans with `here`.
  return previewCopy(FROM, input) as Promise<CopyFromPreviewResult>;
}

export async function applyCopyFrom(input: CopyRowsApplyInput): Promise<CopyFromApplyResult> {
  // Refused before anything is read, so a caller who may not write learns nothing of either runsheet.
  const refused = callerRefusal({ method: 'POST', path: '/ContentChannelItems' });
  if (refused) return { added: 0, updated: 0, failures: [], addedItemIds: [], updatedRows: [], error: refused };
  // The from mode always reports what it wrote.
  return applyCopy(FROM, input) as Promise<CopyFromApplyResult>;
}
