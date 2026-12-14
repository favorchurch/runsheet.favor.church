/**
 * One default per campus and type. Rock has no transactions or conditional
 * writes, so the invariant is kept in layers:
 *
 * 1. Every default change for a campus and type runs through one in-process
 *    queue, so two requests on the same server never interleave.
 * 2. Inside the queue the target is re-resolved from a fresh read: a template
 *    deleted or moved to another type meanwhile is refused before any write.
 * 3. After writing, the list is read back. A default another server set in
 *    the meantime is cleared and the target re-set, with a jittered pause
 *    between rounds so two servers do not retry in lockstep. When rounds run
 *    out, a last pass clears every default but the target before failing, so
 *    even a failed change never leaves two defaults behind.
 */
import { FALSE_VALUE, TEMPLATE_ATTRIBUTES, planDefaultWrites, toTemplateRecord, type TemplateRecord, type TemplateType } from './model';
import { applyAttributeWrites, listTemplateChannels, type TemplateRock } from './rock';
import type { RunsheetCampusCode } from '../../runsheetCampus';

export const DEFAULT_RECONCILE_ROUNDS = 3;
const MAX_JITTER_MS = 40;

export class DefaultConflictError extends Error {}
/** The target was deleted, or no longer has the campus and type the change was for. */
export class StaleTemplateError extends Error {}

type DefaultScope = { campus: RunsheetCampusCode; type: TemplateType };

const queues = new Map<string, Promise<unknown>>();

/** Number of scopes with a change queued or running (0 when idle). */
export function pendingDefaultScopes(): number {
  return queues.size;
}

/** Runs `fn` after every earlier default change for the same campus and type has settled. */
export async function serializeDefaultChange<T>(scope: DefaultScope, fn: () => Promise<T>): Promise<T> {
  const key = `${scope.campus}:${scope.type}`;
  const previous = queues.get(key) ?? Promise.resolve();
  // An earlier change that failed must not block the ones queued behind it.
  const current = previous.catch(() => undefined).then(fn);
  queues.set(key, current);
  try {
    return await current;
  } finally {
    if (queues.get(key) === current) queues.delete(key);
  }
}

export async function readTemplateRecords(rock: TemplateRock): Promise<TemplateRecord[]> {
  return (await listTemplateChannels(rock)).flatMap((channel) => toTemplateRecord(channel) ?? []);
}

function defaultsOf(records: TemplateRecord[], scope: DefaultScope): TemplateRecord[] {
  return records.filter((t) => t.campus === scope.campus && t.type === scope.type && t.isDefault);
}

function assertTargetCurrent(records: TemplateRecord[], target: { id: number } & DefaultScope): void {
  const current = records.find((t) => t.id === target.id);
  if (!current) throw new StaleTemplateError('This template no longer exists.');
  if (current.campus !== target.campus || current.type !== target.type) {
    throw new StaleTemplateError('This template changed while you were saving.');
  }
}

function isSole(records: TemplateRecord[], target: { id: number } & DefaultScope): boolean {
  const defaults = defaultsOf(records, target);
  return defaults.length === 1 && defaults[0].id === target.id;
}

const pause = () => new Promise((resolve) => setTimeout(resolve, Math.floor(Math.random() * MAX_JITTER_MS)));

/** Makes `target` the only default of its campus and type, verified by a read-back. */
export function setSoleDefault(rock: TemplateRock, target: { id: number } & DefaultScope): Promise<void> {
  return serializeDefaultChange(target, async () => {
    let records = await readTemplateRecords(rock);
    for (let round = 1; round <= DEFAULT_RECONCILE_ROUNDS; round++) {
      assertTargetCurrent(records, target);
      await applyAttributeWrites(rock, planDefaultWrites(records, target));
      records = await readTemplateRecords(rock);
      if (isSole(records, target)) return;
      if (round < DEFAULT_RECONCILE_ROUNDS) {
        await pause();
        records = await readTemplateRecords(rock);
      }
    }
    // Last pass: drop every other default, never leaving two flags behind.
    await applyAttributeWrites(
      rock,
      defaultsOf(records, target)
        .filter((t) => t.id !== target.id)
        .map((t) => ({ channelId: t.id, key: TEMPLATE_ATTRIBUTES.isDefault.key, value: FALSE_VALUE })),
    );
    if (isSole(await readTemplateRecords(rock), target)) return;
    throw new DefaultConflictError(
      `Another default change for ${target.campus} ${target.type} templates happened at the same time.`,
    );
  });
}

/** Clears `templateId`'s default flag, in the same queue as default changes. */
export function clearDefault(rock: TemplateRock, templateId: number, scope: DefaultScope): Promise<void> {
  return serializeDefaultChange(scope, () =>
    applyAttributeWrites(rock, [{ channelId: templateId, key: TEMPLATE_ATTRIBUTES.isDefault.key, value: FALSE_VALUE }]),
  );
}
