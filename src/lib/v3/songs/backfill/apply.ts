/**
 * The backfill's write run (runsheet 251): takes the list of a dry run and writes it through the app's
 * own Save, one Save and one version per service. Everything is checked before the first write, every
 * activity of every listed service is backed up, and all of it is read again at the end. Nothing is
 * forced: a service that is busy, changed or saved in part is reported and left. Relative imports only
 * (ts-node); the app's own code comes in through `BackfillApp`.
 */
import { htmlToPlainText } from '../../../richText';
import { isGlobalRunsheetTitle } from '../../../runsheetCampus';
import { formatChannelDateSortKey } from '../../../runsheetDate';
import { campusToday } from '../../schedule/campusTime';
import { hasActiveFillToken } from '../../global/fillToken';
import type { SaveDraftInput, SaveDraftResult } from '../../plan/draft/types';
import { CliRefusal, EXIT_FAILED, EXIT_OK, type CliDeps, type Target } from '../../templates/cli';
import type { RockEnv } from '../../templates/migration';
import { RUNSHEET_CONTENT_CHANNEL_TYPE_ID, isTemplateChannelName } from '../../templates/model';
import type { TemplateRock } from '../../templates/rock';
import { hashOf, type AccessCheck, type BackfillReport, type RunsheetReport } from './list';
import { SONG_KEY, SONG_KEYS_KEY, TITLE_KEY } from './plan';
import { SONG_LIBRARY_CHANNEL_ID, hasSongKeysField, itemValues, readAll, readItems, type Channel, type Item } from './read';

/** No runsheet of a service before this day is written. */
export const FIRST_SERVICE_DATE = '2026-12-31';

/** The person of the API key in use, with their own access. */
export interface KeyRunner {
  person: { id: number; name: string };
  /** Why this person may not edit the service, or null. Reads only. */
  editRefusal(channelId: number): Promise<string | null>;
  /** The app's Save, as this person, recorded under `BackfillApp.author`. */
  save(input: SaveDraftInput, isPast: () => boolean): Promise<SaveDraftResult>;
}

export interface BackfillApp {
  /** The name version history shows. */
  author: string;
  /** Why versions would not be recorded where this environment reads them, or null. */
  storeProblem(env: RockEnv, channelId: number): Promise<string | null>;
  /** Whether the Save's locks can reach the live app. Production takes a Redis that is not on this machine. */
  locksAreShared(env: RockEnv): boolean;
  /** Takes and releases one lock that no editor uses. False when it is not granted. */
  locksReached(): Promise<boolean>;
  /** Asks Rock whose key this is. A string says why nobody can be used. */
  signIn(): Promise<KeyRunner | string>;
}

export type Locks = 'reached' | 'not-shared' | 'unreachable';

export async function checkLocks(app: BackfillApp, env: RockEnv): Promise<Locks> {
  if (!app.locksAreShared(env)) return 'not-shared';
  return (await app.locksReached()) ? 'reached' : 'unreachable';
}

/** Why production is not written without the live app's locks, or null. Preview goes on with a warning. */
export function lockProblem(locks: Locks, env: RockEnv): string | null {
  if (env !== 'prod' || locks === 'reached') return null;
  return locks === 'unreachable'
    ? "the live app's locks cannot be reached."
    : 'The locks would not reach the live app: --env prod needs REDIS_URL to name its Redis, and not one on this machine.';
}

type Sheet = Pick<RunsheetReport, 'channelId' | 'name' | 'changes' | 'fields'>;

export async function checkAccess(app: BackfillApp, sheets: Sheet[]): Promise<{ runner: KeyRunner | null; check: AccessCheck }> {
  const runner = await app.signIn();
  if (typeof runner === 'string') return { runner: null, check: { person: null, problem: runner, refused: [] } };
  const refused: AccessCheck['refused'] = [];
  for (const { channelId, name } of sheets) {
    const error = await runner.editRefusal(channelId);
    if (error) refused.push({ channelId, name, error });
  }
  return { runner, check: { person: runner.person, problem: null, refused } };
}

export function accessLines({ person, problem, refused }: AccessCheck): string[] {
  if (!person) return [`Access: --apply would be refused. ${problem}`];
  const who = `${person.name} (person ${person.id}), the person of the API key in use`;
  if (!refused.length) return [`Access: ${who}, may edit every listed service.`];
  return [
    `Access: --apply would be refused. ${who}, may not edit:`,
    ...refused.map((r) => `  ${r.name} (${r.channelId}): ${r.error}`),
  ];
}

/** Why this runsheet is not one the backfill writes, or null. */
function notAService(channel: Channel | undefined): string | null {
  if (!channel) return 'is not a runsheet in Rock';
  if (isTemplateChannelName(channel.Name)) return 'is a template';
  if (isGlobalRunsheetTitle(channel.Name) && hasActiveFillToken(channel)) return 'is still being made';
  const date = formatChannelDateSortKey(channel.Name);
  // A date without its year is read as this year's, which is wrong around New Year.
  if (!/\b\d{4}\b/.test(channel.Name) || date === '9999-99-99') return 'has no date with a year';
  return date < FIRST_SERVICE_DATE ? `is dated before ${FIRST_SERVICE_DATE}` : null;
}

const PART = { [TITLE_KEY]: 'title', [SONG_KEY]: 'song', [SONG_KEYS_KEY]: 'keys' } as Record<string, 'title' | 'song' | 'keys'>;

/** The three cells the backfill looks at, read as the dry run reads them. */
function targetOf(item: Item) {
  const values = itemValues(item);
  return { title: values[TITLE_KEY] || item.Title || '', song: (values[SONG_KEY] ?? '').trim(), keys: (values[SONG_KEYS_KEY] ?? '').trim() };
}

/** The listed activities whose title, song or key is neither as listed before nor as the list leaves it. */
function movedOn(sheet: Sheet, items: Item[]): string[] {
  const byId = new Map(items.map((item) => [item.Id, item]));
  return sheet.changes.flatMap(({ itemId, before }) => {
    const item = byId.get(itemId);
    if (!item) return [`Activity ${itemId} is no longer there.`];
    const now = targetOf(item);
    const after = { ...before };
    for (const field of sheet.fields) if (field.itemId === itemId) after[PART[field.field]] = field.value;
    return (['title', 'song', 'keys'] as const)
      .filter((part) => now[part] !== before[part] && now[part] !== after[part])
      .map((part) => `Activity ${itemId}: its ${part === 'keys' ? 'key' : part} is no longer what the list was made from.`);
  });
}

/** The listed cells that do not hold their new value. */
function unstored(sheet: Sheet, items: Item[]) {
  const byId = new Map(items.map((item) => [item.Id, targetOf(item)]));
  return sheet.fields.filter((field) => byId.get(field.itemId)?.[PART[field.field]] !== field.value);
}

export interface ServiceOutcome {
  channelId: number;
  name: string;
  state: 'saved' | 'already-stored' | 'left' | 'not-reached';
  detail: string[];
}

interface Snapshot {
  services: Array<{ channelId: number; name: string; items: Item[] }>;
  songs: Item[];
}

async function snapshot(rock: TemplateRock, sheets: Sheet[]): Promise<Snapshot> {
  const services: Snapshot['services'] = [];
  for (const { channelId, name } of sheets) services.push({ channelId, name, items: await readItems(rock, channelId) });
  const songs = await readAll<Item>(rock, '/ContentChannelItems', `ContentChannelId eq ${SONG_LIBRARY_CHANNEL_ID}`, { loadAttributes: 'simple' });
  return { services, songs };
}

/** Rock's own columns of a row that a Save of these fields leaves alone. */
const ROW_COLUMNS = ['Order', 'Status', 'ForeignKey', 'Content', 'StartDateTime', 'Priority'];
const column = (item: Item, key: string) => String((item as unknown as Record<string, unknown>)[key] ?? '');
/** The plain copy of a title that the Save keeps in Rock's own Title. */
const plainTitle = (title: string) => htmlToPlainText(title) || 'New Segment';

/** Every difference between two reads of the listed services and the song library that the list does not explain. */
export function differences(before: Snapshot, after: Snapshot, sheets: Sheet[], written: ReadonlySet<number>): string[] {
  const problems: string[] = [];
  const compare = (where: string, was: Item[], now: Item[], fields: Sheet['fields'], complete: boolean) => {
    const byId = new Map(now.map((item) => [item.Id, item]));
    if (now.length !== was.length || was.some((item) => !byId.has(item.Id))) {
      problems.push(`${where}: the rows are not the same (${was.length} before, ${now.length} after).`);
    }
    for (const old of was) {
      const item = byId.get(old.Id);
      if (!item) continue;
      const oldValues = itemValues(old);
      const newValues = itemValues(item);
      const listed = new Map(fields.filter((f) => f.itemId === old.Id).map((f) => [f.field, f.value]));
      for (const key of new Set([...Object.keys(oldValues), ...Object.keys(newValues), ...listed.keys()])) {
        const held = newValues[key] ?? '';
        const value = listed.get(key);
        const unchanged = held === (oldValues[key] ?? '');
        if (value === undefined ? unchanged : held === value || (!complete && unchanged)) continue;
        problems.push(`${where}, row ${old.Id}: ${key} ${value === undefined ? 'changed, and the list does not name it' : 'does not hold the new value'}.`);
      }
      const title = listed.get(TITLE_KEY);
      const keptTitle = (item.Title ?? '') === (old.Title ?? '');
      const newTitle = title !== undefined && (item.Title ?? '') === plainTitle(title);
      if (title === undefined ? !keptTitle : !newTitle && !(keptTitle && (!complete || oldValues[TITLE_KEY] === title))) {
        problems.push(`${where}, row ${old.Id}: Title is not as expected.`);
      }
      for (const key of ROW_COLUMNS) {
        if (column(old, key) !== column(item, key)) problems.push(`${where}, row ${old.Id}: ${key} changed.`);
      }
    }
  };
  for (const [at, sheet] of sheets.entries()) {
    compare(sheet.name, before.services[at].items, after.services[at].items, sheet.fields, written.has(sheet.channelId));
  }
  compare('Song library', before.songs, after.songs, [], true);
  return problems;
}

/** One Save key per service and list, so the same list sent again is the same Save. */
const saveKey = (list: BackfillReport, sheet: Sheet) =>
  `songkeys-${sheet.channelId}-${hashOf([list.createdAt, sheet.fields]).slice(0, 16)}`;

/** What one service's Save left behind. `stop` ends the run: a change may stand without its version. */
async function writeService(rock: TemplateRock, runner: KeyRunner, list: BackfillReport, sheet: Sheet, isPast: () => boolean): Promise<ServiceOutcome & { stop?: string }> {
  const outcome = (state: ServiceOutcome['state'], detail: string[] = [], stop?: string) => ({
    channelId: sheet.channelId,
    name: sheet.name,
    state,
    detail,
    ...(stop ? { stop } : {}),
  });
  let items: Item[];
  try {
    items = await readItems(rock, sheet.channelId);
  } catch (error) {
    return outcome('left', [`Could not read it, so nothing was written: ${message(error)}`]);
  }
  const moved = movedOn(sheet, items);
  if (moved.length) return outcome('left', ['Changed since the list was made. Nothing was written.', ...moved]);
  // Sent also when every cell is stored already: the Save writes nothing then, and records a version an
  // earlier run wrote the cells for and failed to record.
  const pending = unstored(sheet, items);

  try {
    if (isPast()) return outcome('left', ['is in the past']);
    const result = await runner.save({
      channelId: sheet.channelId,
      saveKey: saveKey(list, sheet),
      baseOrder: items.map((item) => item.Id),
      fields: sheet.fields.map((field) => {
        if (field.field !== SONG_KEYS_KEY) return field;
        const songChange = sheet.fields.find((entry) => entry.itemId === field.itemId && entry.field === SONG_KEY);
        const song = songChange?.value ?? sheet.changes.find((entry) => entry.itemId === field.itemId)?.before.song;
        return { ...field, songItemId: Number(song) || null };
      }),
      newRows: [],
      groups: [],
      moves: [],
      deletes: [],
    }, isPast);
    if (result.status === 'failed') {
      const where = result.target && 'itemId' in result.target ? `Activity ${result.target.itemId}: ` : '';
      return outcome('left', [`${where}${result.error}`]);
    }
    if (result.status === 'review') {
      return outcome('left', [
        'Changed since the list was made. Nothing was written.',
        ...result.conflicts.map((c) => `Activity ${'itemId' in c ? c.itemId : ''}: ${c.kind === 'value' ? c.field : c.kind}`),
      ]);
    }
    const left = unstored(sheet, await readItems(rock, sheet.channelId));
    const stored = pending.filter((field) => !left.includes(field));
    const { history } = result;
    const unrecorded = !history.recorded && (history.reason !== 'unchanged' || stored.length > 0);
    const notStored = left.map((field) => `Activity ${field.itemId}: ${field.field} is not stored (${field.value}).`);
    if (unrecorded) {
      return outcome(
        'left',
        ['Its version was not recorded. Apply this same list again once the version store works.', ...notStored],
        `The version of ${sheet.name} (${sheet.channelId}) was not recorded.`,
      );
    }
    if (result.status === 'saved' && !left.length) {
      if (pending.length) return outcome('saved');
      return outcome('already-stored', history.recorded ? ['Its version, missed earlier, is recorded now.'] : []);
    }
    return outcome('left', [
      ...(result.status === 'partial'
        ? ['Saved only in part.', SAME_LIST]
        : ['An earlier run of this list stored it and it was changed since, so the Save leaves it. Check it, then make a new list.']),
      ...result.items.flatMap((one) => (one.error ? [one.error] : [])),
      ...notStored,
    ]);
  } catch (error) {
    const reason = `The save of ${sheet.name} (${sheet.channelId}) failed: ${message(error)}`;
    return outcome('left', [reason, 'It may be saved in part, and its version is not known.', SAME_LIST], reason);
  }
}

/** A key is written after its title lost it, so only the list still knows a key that was not stored. */
const SAME_LIST =
  'Apply this same list again once the cause is cleared. Do not make a new one: a key that has left its title is not found again.';

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export interface ApplyOptions {
  deps: Pick<CliDeps, 'now' | 'log' | 'writeFile' | 'readFile'>;
  rock: TemplateRock;
  app: BackfillApp;
  target: Pick<Target, 'env' | 'host'>;
  list: BackfillReport;
  listPath: string;
  dir: string;
  /** The day whose services are written first. */
  first: string | null;
}

/** Throws CliRefusal for anything that stops the run before the first write. */
export async function applyList({ deps, rock, app, target, list, listPath, dir, first }: ApplyOptions): Promise<number> {
  const isLater = (sheet: Sheet) => Number(formatChannelDateSortKey(sheet.name) !== first);
  const sheets = list.runsheets.filter((sheet) => sheet.fields.length > 0).sort((a, b) => isLater(a) - isLater(b));
  if (!sheets.length) {
    if (!(await hasSongKeysField(rock))) throw new CliRefusal('The SONGKEYS field is missing.');
    deps.log('The list names no change. Nothing was written.');
    return EXIT_OK;
  }

  const locks = await checkLocks(app, target.env);
  const refusal = lockProblem(locks, target.env) ?? (await app.storeProblem(target.env, sheets[0].channelId));
  if (refusal) throw new CliRefusal(refusal);
  if (!(await hasSongKeysField(rock))) throw new CliRefusal('The SONGKEYS field is missing.');

  const channels = await readAll<Channel>(rock, '/ContentChannels', `ContentChannelTypeId eq ${RUNSHEET_CONTENT_CHANNEL_TYPE_ID}`, {
    $select: 'Id,Name,ForeignId',
  });
  const byId = new Map(channels.map((channel) => [channel.Id, channel]));
  const wrong = sheets.flatMap((sheet) => {
    const why = notAService(byId.get(sheet.channelId));
    return why ? [`${byId.get(sheet.channelId)?.Name ?? sheet.name} (${sheet.channelId}) ${why}.`] : [];
  });
  if (wrong.length) throw new CliRefusal(`The list names what the backfill does not write:\n${wrong.join('\n')}`);

  const today = campusToday('MNL', deps.now());
  const eligible = sheets.filter((sheet) => formatChannelDateSortKey(byId.get(sheet.channelId)!.Name) >= today);
  const eligibleIds = new Set(eligible.map((sheet) => sheet.channelId));
  const services: ServiceOutcome[] = sheets.filter((sheet) => !eligibleIds.has(sheet.channelId)).map((sheet) => ({
    channelId: sheet.channelId, name: sheet.name, state: 'left', detail: ['is in the past'],
  }));
  for (const service of services) deps.log(`${service.name} (${service.channelId}): left, is in the past`);
  if (!eligible.length) return EXIT_FAILED;

  const { runner, check } = await checkAccess(app, eligible);
  if (!runner || check.refused.length) throw new CliRefusal(accessLines(check).join('\n'));
  const { person } = runner;
  deps.log(`Writing as ${person.name} (person ${person.id}), the person of the API key in use. Version history shows "${app.author}".`);
  const sharedLocks = locks === 'reached';
  if (locks === 'not-shared') {
    deps.log('No REDIS_URL: the locks do not reach the live app. Only the check for changes made since protects an open editor.');
  }
  if (locks === 'unreachable') deps.log("The live app's locks cannot be reached, so every service will be left as busy.");

  const createdAt = deps.now().toISOString();
  const run = { env: target.env, rockHost: target.host, createdAt, list: listPath, person, author: app.author, sharedLocks };
  const stamp = createdAt.replace(/[:.]/g, '-');
  const backupPath = `${dir}/song-key-backfill-backup-${target.env}-${stamp}.json`;
  const reportPath = `${dir}/song-key-backfill-apply-${target.env}-${stamp}.json`;
  const before = await snapshot(rock, eligible);
  // A minute is how long a lock that a stopped run left behind lasts.
  const ifStopped =
    `If this run stops for any reason, wait a minute, then apply this same list again: ${listPath}. ` +
    'Do not make a new list, because a key that has left its title is not found again.';
  const backup = JSON.stringify({ kind: 'song-key-backfill-backup', ...run, ifStopped, ...before });
  await deps.writeFile(backupPath, `${backup}\n`);
  if ((await deps.readFile(backupPath)) !== `${backup}\n`) throw new Error(`The backup at ${backupPath} does not read back as written.`);
  deps.log(`Backup of ${eligible.length} service(s) written and read back: ${backupPath}`);
  deps.log(ifStopped);

  let stopped: string | null = null;
  for (const sheet of eligible) {
    if (stopped) {
      services.push({ channelId: sheet.channelId, name: sheet.name, state: 'not-reached', detail: [] });
      continue;
    }
    const { stop, ...outcome } = await writeService(rock, runner, list, sheet, () => formatChannelDateSortKey(byId.get(sheet.channelId)!.Name) < campusToday('MNL', deps.now()));
    services.push(outcome);
    stopped = stop ?? null;
    deps.log(`${outcome.name} (${outcome.channelId}): ${outcome.state}`);
    for (const line of outcome.detail) deps.log(`  ${line}`);
  }
  if (stopped) deps.log(`Stopped. ${stopped}`);

  const written = new Set(services.filter((s) => s.state === 'saved' || s.state === 'already-stored').map((s) => s.channelId));
  let problems: string[];
  try {
    problems = differences(before, await snapshot(rock, eligible), eligible, written);
  } catch (error) {
    problems = [`Could not read everything again: ${message(error)}`];
  }
  for (const problem of problems) deps.log(`Check: ${problem}`);
  await deps.writeFile(
    reportPath,
    `${JSON.stringify({ kind: 'song-key-backfill-apply', ...run, backup: backupPath, stopped, services, problems }, null, 2)}\n`,
  );
  deps.log(`${written.size} of ${sheets.length} service(s) hold the listed values. Report: ${reportPath}`);
  return written.size === sheets.length && !problems.length && !stopped ? EXIT_OK : EXIT_FAILED;
}
