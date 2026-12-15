/**
 * Master-template migration and its restore, as pure functions over a
 * TemplateRock client. The CLI wrappers (scripts/v3-migrate-templates.ts,
 * scripts/v3-restore-templates.ts) add argument parsing, the environment
 * guard and file IO; this module decides what to write and verifies it.
 */
import { RUNSHEET_CAMPUS_CODES, extractRunsheetCampus, type RunsheetCampusCode } from '../../runsheetCampus';
import {
  FALSE_VALUE,
  TEMPLATE_ATTRIBUTES,
  TEMPLATE_ATTRIBUTE_KEYS,
  TEMPLATE_ATTRIBUTE_LIST,
  TRUE_VALUE,
  isLegacyMasterChannelName,
  readTemplateAttribute,
  toTemplateRecord,
  type AttributeWrite,
  type TemplateChannel,
} from './model';
import {
  applyAttributeWrites,
  attributeHasValues,
  ensureTemplateAttributes,
  listTemplateChannels,
  readTemplateAttributes,
  type TemplateAttributeState,
  type TemplateRock,
} from './rock';

export type RockEnv = 'preview' | 'prod';
export const ROCK_ENVS: RockEnv[] = ['preview', 'prod'];
export const ROCK_HOSTS: Record<RockEnv, string> = {
  preview: 'rock-preview.favor.church',
  prod: 'rock.favor.church',
};

export const BACKUP_KIND = 'runsheet-v3-template-backup';
export const BACKUP_VERSION = 1;

export type AttributeValues = Record<string, string | null>;

export interface BackupChannel {
  campus: RunsheetCampusCode;
  channelId: number;
  name: string;
  values: AttributeValues;
}

export interface BackupAttribute {
  key: string;
  guid: string;
  existed: boolean;
  id: number | null;
}

export interface TemplateBackup {
  kind: typeof BACKUP_KIND;
  version: typeof BACKUP_VERSION;
  purpose: 'pre-migration' | 'pre-restore';
  createdAt: string;
  env: RockEnv;
  rockHost: string;
  attributes: BackupAttribute[];
  channels: BackupChannel[];
}

export interface Snapshot {
  attributes: TemplateAttributeState[];
  channels: TemplateChannel[];
}

export interface PlannedWrite extends AttributeWrite {
  campus: RunsheetCampusCode;
  from: string | null;
}

export interface CampusPlan {
  campus: RunsheetCampusCode;
  masterId: number | null;
  status: 'migrate' | 'already-migrated' | 'no-master';
}

export interface MigrationPlan {
  createAttributes: string[];
  writes: PlannedWrite[];
  campuses: CampusPlan[];
}

export interface Diff {
  channelId: number | null;
  key: string;
  expected: string | null;
  actual: string | null;
}

export interface RunOptions {
  apply: boolean;
  env: RockEnv;
  rockHost: string;
  now: () => Date;
  /** Persists a backup and returns where it went. Called before any write. */
  writeBackup: (backup: TemplateBackup) => Promise<string>;
}

export interface MigrationReport {
  mode: 'dry-run' | 'apply';
  backupPath: string;
  plan: MigrationPlan;
  readBack: { ok: boolean; diffs: Diff[] } | null;
}

export async function captureSnapshot(rock: TemplateRock): Promise<Snapshot> {
  const [attributes, channels] = await Promise.all([readTemplateAttributes(rock), listTemplateChannels(rock)]);
  return { attributes, channels };
}

function channelValues(channel: TemplateChannel): AttributeValues {
  return Object.fromEntries(TEMPLATE_ATTRIBUTE_KEYS.map((key) => [key, readTemplateAttribute(channel, key)]));
}

export function buildBackup(
  snapshot: Snapshot,
  meta: { purpose: TemplateBackup['purpose']; env: RockEnv; rockHost: string; now: () => Date },
): TemplateBackup {
  return {
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    purpose: meta.purpose,
    createdAt: meta.now().toISOString(),
    env: meta.env,
    rockHost: meta.rockHost,
    attributes: snapshot.attributes.map((a) => ({ key: a.key, guid: a.guid, existed: a.id !== null, id: a.id })),
    channels: snapshot.channels.flatMap((channel) => {
      const campus = extractRunsheetCampus(channel.Name);
      return campus ? [{ campus, channelId: channel.Id, name: channel.Name, values: channelValues(channel) }] : [];
    }),
  };
}

/**
 * For each campus: the oldest channel with the exact legacy master Name (the
 * one `rockEnsureRunsheetTemplate` returns) becomes the default Sunday
 * template, and any other Sunday default of that campus is cleared.
 *
 * A campus whose master already has a template type is migrated and gets no
 * writes, so a re-run never undoes a default or type chosen in the app since.
 * The type is therefore written last: a run that stops part way leaves the
 * master untyped and the next run finishes the campus.
 */
export function planMigration(snapshot: Snapshot): MigrationPlan {
  const writes: PlannedWrite[] = [];
  const campuses: CampusPlan[] = [];
  const typeKey = TEMPLATE_ATTRIBUTES.type.key;
  const defaultKey = TEMPLATE_ATTRIBUTES.isDefault.key;

  for (const campus of RUNSHEET_CAMPUS_CODES) {
    const master = snapshot.channels.find((c) => isLegacyMasterChannelName(c.Name, campus));
    if (!master) {
      campuses.push({ campus, masterId: null, status: 'no-master' });
      continue;
    }
    if (toTemplateRecord(master)?.migrated) {
      campuses.push({ campus, masterId: master.Id, status: 'already-migrated' });
      continue;
    }
    const before = writes.length;
    const add = (channel: TemplateChannel, key: string, value: string) => {
      const from = readTemplateAttribute(channel, key);
      if (from !== value) writes.push({ campus, channelId: channel.Id, key, value, from });
    };

    for (const channel of snapshot.channels) {
      if (channel.Id === master.Id) continue;
      const record = toTemplateRecord(channel);
      if (record && record.campus === campus && record.type === 'sunday' && record.isDefault) {
        add(channel, defaultKey, FALSE_VALUE);
      }
    }
    add(master, defaultKey, TRUE_VALUE);
    add(master, typeKey, 'sunday');

    campuses.push({ campus, masterId: master.Id, status: writes.length > before ? 'migrate' : 'already-migrated' });
  }

  const createAttributes = writes.length
    ? snapshot.attributes.filter((a) => a.id === null).map((a) => a.key)
    : [];
  return { createAttributes, writes, campuses };
}

/** Checks the invariants the migration promises on a fresh read. */
export function verifyMigration(plan: MigrationPlan, snapshot: Snapshot): Diff[] {
  const diffs: Diff[] = [];
  const needed = new Set(plan.writes.map((w) => w.key));
  for (const attribute of snapshot.attributes) {
    if (needed.has(attribute.key) && attribute.id === null) {
      diffs.push({ channelId: null, key: attribute.key, expected: 'attribute exists', actual: null });
    }
  }
  for (const campusPlan of plan.campuses) {
    if (campusPlan.status !== 'migrate' || campusPlan.masterId === null) continue;
    const master = snapshot.channels.find((c) => c.Id === campusPlan.masterId);
    const expect = (channel: TemplateChannel | undefined, channelId: number, key: string, expected: string) => {
      const actual = channel ? readTemplateAttribute(channel, key) : null;
      if (actual !== expected) diffs.push({ channelId, key, expected, actual });
    };
    expect(master, campusPlan.masterId, TEMPLATE_ATTRIBUTES.type.key, 'sunday');
    expect(master, campusPlan.masterId, TEMPLATE_ATTRIBUTES.isDefault.key, TRUE_VALUE);
    for (const channel of snapshot.channels) {
      if (channel.Id === campusPlan.masterId) continue;
      const record = toTemplateRecord(channel);
      if (record && record.campus === campusPlan.campus && record.type === 'sunday' && record.isDefault) {
        diffs.push({
          channelId: channel.Id,
          key: TEMPLATE_ATTRIBUTES.isDefault.key,
          expected: FALSE_VALUE,
          actual: readTemplateAttribute(channel, TEMPLATE_ATTRIBUTES.isDefault.key),
        });
      }
    }
  }
  return diffs;
}

export async function runMigration(rock: TemplateRock, options: RunOptions): Promise<MigrationReport> {
  const snapshot = await captureSnapshot(rock);
  const plan = planMigration(snapshot);
  const backupPath = await options.writeBackup(
    buildBackup(snapshot, { purpose: 'pre-migration', env: options.env, rockHost: options.rockHost, now: options.now }),
  );

  if (!options.apply) return { mode: 'dry-run', backupPath, plan, readBack: null };

  if (plan.writes.length) {
    if (plan.createAttributes.length) await ensureTemplateAttributes(rock);
    await applyAttributeWrites(rock, plan.writes);
  }

  const diffs = verifyMigration(plan, await captureSnapshot(rock));
  return { mode: 'apply', backupPath, plan, readBack: { ok: diffs.length === 0, diffs } };
}

export class BackupValidationError extends Error {
  constructor(readonly problems: string[]) {
    super(`Backup is not valid: ${problems.join('; ')}`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Structural validation of a backup file, before Rock is touched: kind and
 * version, the target environment, the three attribute GUIDs, and for every
 * channel a positive id, a known campus that matches the Name's own campus
 * marker, and only template attribute values.
 */
export function validateBackup(raw: unknown, target: { env: RockEnv; rockHost: string }): TemplateBackup {
  const problems: string[] = [];
  if (!isRecord(raw)) throw new BackupValidationError(['not a JSON object']);

  if (raw.kind !== BACKUP_KIND) problems.push(`kind must be ${BACKUP_KIND}`);
  if (raw.version !== BACKUP_VERSION) problems.push(`version must be ${BACKUP_VERSION}`);
  if (raw.env !== target.env) problems.push(`backup env ${String(raw.env)} does not match --env ${target.env}`);
  if (raw.rockHost !== target.rockHost) {
    problems.push(`backup host ${String(raw.rockHost)} does not match target host ${target.rockHost}`);
  }

  const attributes = Array.isArray(raw.attributes) ? raw.attributes : null;
  if (!attributes) {
    problems.push('attributes must be an array');
  } else {
    for (const definition of TEMPLATE_ATTRIBUTE_LIST) {
      const entries = attributes.filter((a) => isRecord(a) && a.key === definition.key);
      const entry = entries[0];
      if (entries.length !== 1 || !isRecord(entry)) {
        problems.push(`attributes must list ${definition.key} exactly once`);
        continue;
      }
      if (typeof entry.guid !== 'string' || entry.guid.toLowerCase() !== definition.guid) {
        problems.push(`attribute ${definition.key} has GUID ${String(entry.guid)}, expected ${definition.guid}`);
      }
      if (typeof entry.existed !== 'boolean') problems.push(`attribute ${definition.key} needs a boolean existed`);
    }
    if (attributes.length !== TEMPLATE_ATTRIBUTE_LIST.length) problems.push('attributes has unexpected entries');
  }

  const channels = Array.isArray(raw.channels) ? raw.channels : null;
  if (!channels) {
    problems.push('channels must be an array');
  } else {
    const seen = new Set<number>();
    channels.forEach((channel, index) => {
      const at = `channels[${index}]`;
      if (!isRecord(channel)) return void problems.push(`${at} is not an object`);
      const id = channel.channelId;
      if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) problems.push(`${at}.channelId is not a positive id`);
      else if (seen.has(id)) problems.push(`${at}.channelId ${id} is listed twice`);
      else seen.add(id);
      if (!RUNSHEET_CAMPUS_CODES.includes(channel.campus as RunsheetCampusCode)) {
        problems.push(`${at}.campus ${String(channel.campus)} is not a runsheet campus`);
      }
      if (typeof channel.name !== 'string' || extractRunsheetCampus(channel.name) !== channel.campus) {
        problems.push(`${at}.name does not carry campus ${String(channel.campus)}`);
      }
      if (!isRecord(channel.values)) {
        problems.push(`${at}.values is not an object`);
      } else {
        // A missing key would restore as empty and wipe that value in Rock.
        for (const key of TEMPLATE_ATTRIBUTE_KEYS) {
          if (!(key in channel.values)) problems.push(`${at}.values.${key} is missing (use null for no value)`);
        }
        for (const [key, value] of Object.entries(channel.values)) {
          if (!TEMPLATE_ATTRIBUTE_KEYS.includes(key)) problems.push(`${at}.values.${key} is not a template attribute`);
          else if (value !== null && (typeof value !== 'string' || value.trim() === '')) problems.push(`${at}.values.${key} must be a non-blank string or null (use null for no value)`);
        }
      }
    });
  }

  if (problems.length) throw new BackupValidationError(problems);
  return raw as unknown as TemplateBackup;
}

export interface RestorePlan {
  writes: PlannedWrite[];
  /** Attributes the backup did not have; removed when no channel still holds a value. */
  dropAttributes: string[];
  /** Backup attributes that existed then but are gone now and must be recreated. */
  recreateAttributes: string[];
}

function sameValue(a: string | null | undefined, b: string | null | undefined): boolean {
  return (a ?? '') === (b ?? '');
}

/**
 * Checks the backup against live Rock (every channel still exists with the
 * same campus, no attribute GUID drift) and plans the writes that put each
 * backed-up channel's values back. Throws before any write on a mismatch.
 */
export function planRestore(backup: TemplateBackup, snapshot: Snapshot): RestorePlan {
  const problems: string[] = [];
  const byId = new Map(snapshot.channels.map((c) => [c.Id, c]));
  const writes: PlannedWrite[] = [];

  for (const entry of backup.channels) {
    const live = byId.get(entry.channelId);
    if (!live) {
      problems.push(
        `channel ${entry.channelId} (${entry.name}) is not a template channel in Rock any more; ` +
          'remove its entry from a copy of the backup to restore the rest',
      );
      continue;
    }
    if (extractRunsheetCampus(live.Name) !== entry.campus) {
      problems.push(`channel ${entry.channelId} is now named "${live.Name}", not a ${entry.campus} template`);
      continue;
    }
    for (const key of TEMPLATE_ATTRIBUTE_KEYS) {
      const from = readTemplateAttribute(live, key);
      const to = entry.values[key] ?? null;
      if (!sameValue(from, to)) writes.push({ campus: entry.campus, channelId: entry.channelId, key, value: to ?? '', from });
    }
  }
  if (problems.length) throw new BackupValidationError(problems);

  const liveAttribute = (key: string) => snapshot.attributes.find((a) => a.key === key);
  const dropAttributes = backup.attributes.filter((a) => !a.existed).map((a) => a.key);
  const recreateAttributes = backup.attributes
    .filter((a) => a.existed && liveAttribute(a.key)?.id === null)
    .map((a) => a.key);

  return { writes, dropAttributes, recreateAttributes };
}

export interface RestoreReport {
  mode: 'dry-run' | 'apply';
  preRestoreBackupPath: string;
  plan: RestorePlan;
  keptAttributes: string[];
  readBack: { ok: boolean; diffs: Diff[] } | null;
}

export function verifyRestore(backup: TemplateBackup, snapshot: Snapshot, keptAttributes: string[]): Diff[] {
  const diffs: Diff[] = [];
  const byId = new Map(snapshot.channels.map((c) => [c.Id, c]));
  for (const entry of backup.channels) {
    const live = byId.get(entry.channelId);
    for (const key of TEMPLATE_ATTRIBUTE_KEYS) {
      const actual = live ? readTemplateAttribute(live, key) : null;
      const expected = entry.values[key] ?? null;
      if (!live || !sameValue(actual, expected)) diffs.push({ channelId: entry.channelId, key, expected, actual });
    }
  }
  for (const attribute of backup.attributes) {
    const exists = snapshot.attributes.find((a) => a.key === attribute.key)?.id != null;
    const shouldExist = attribute.existed || keptAttributes.includes(attribute.key);
    if (exists !== shouldExist) {
      diffs.push({
        channelId: null,
        key: attribute.key,
        expected: shouldExist ? 'attribute exists' : 'attribute absent',
        actual: exists ? 'attribute exists' : 'attribute absent',
      });
    }
  }
  return diffs;
}

export async function runRestore(rock: TemplateRock, backup: TemplateBackup, options: RunOptions): Promise<RestoreReport> {
  const snapshot = await captureSnapshot(rock);
  const plan = planRestore(backup, snapshot);
  const preRestoreBackupPath = await options.writeBackup(
    buildBackup(snapshot, { purpose: 'pre-restore', env: options.env, rockHost: options.rockHost, now: options.now }),
  );

  if (!options.apply) return { mode: 'dry-run', preRestoreBackupPath, plan, keptAttributes: [], readBack: null };

  if (plan.recreateAttributes.length) await ensureTemplateAttributes(rock);
  await applyAttributeWrites(rock, plan.writes);

  // An attribute the migration created is removed only when no channel holds
  // a value for it any more (templates created in the app since keep theirs).
  // Read fresh: recreating one attribute above creates any other missing one.
  const live = plan.dropAttributes.length ? await readTemplateAttributes(rock) : [];
  const keptAttributes: string[] = [];
  for (const attribute of live) {
    if (attribute.id === null || !plan.dropAttributes.includes(attribute.key)) continue;
    if (await attributeHasValues(rock, attribute.id)) keptAttributes.push(attribute.key);
    else await rock.delete(`/Attributes/${attribute.id}`);
  }

  const diffs = verifyRestore(backup, await captureSnapshot(rock), keptAttributes);
  return { mode: 'apply', preRestoreBackupPath, plan, keptAttributes, readBack: { ok: diffs.length === 0, diffs } };
}
