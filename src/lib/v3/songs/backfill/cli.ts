/**
 * The command line of the song backfill (runsheet 251), behind scripts/v3-song-key-backfill.ts. Without
 * --apply it is the dry run: it reads the song library and every service from today on, and writes the
 * full list of what would change and what a person must decide, and whether the person of the API key
 * may make those changes. Templates and past services are only counted. With --apply and that list,
 * ./apply writes it. Relative imports only (ts-node).
 */
import { isGlobalRunsheetTitle } from '../../../runsheetCampus';
import { compareRunsheetChannels, formatChannelDateSortKey } from '../../../runsheetDate';
import { hasActiveFillToken } from '../../global/fillToken';
import { campusToday } from '../../schedule/campusTime';
import {
  CliRefusal,
  EXIT_FAILED,
  EXIT_OK,
  EXIT_REFUSED,
  createRockHttpClient,
  parseArgs,
  resolveTarget,
  type CliArgs,
  type CliDeps,
  type Target,
} from '../../templates/cli';
import { RUNSHEET_CONTENT_CHANNEL_TYPE_ID, isTemplateChannelName } from '../../templates/model';
import type { TemplateRock } from '../../templates/rock';
import { FIRST_SERVICE_DATE, accessLines, applyList, checkAccess, checkLocks, lockProblem, type BackfillApp } from './apply';
import { LIST_KIND, readList, sealList, type BackfillReport, type RunsheetReport } from './list';
import { indexSongs, planActivity, type LibrarySong } from './plan';
import { SONG_LIBRARY_CHANNEL_ID, hasSongKeysField, itemValues, readAll, readItems, type Channel } from './read';

const NO_DATE = '9999-99-99';

const USAGE = `Usage: scripts/v3-song-key-backfill.ts --env preview|prod [--first YYYY-MM-DD] [--backup-dir DIR]
       scripts/v3-song-key-backfill.ts --env preview|prod --apply --list FILE [--first YYYY-MM-DD] [--backup-dir DIR]
Without --apply: lists what the song backfill would change, and what a person must decide. It only reads.
--apply writes the list a dry run made, as the person of the API key, one Save per service.
--first names the day whose services come first.
Run --env prod from the same commit as the live app, with its REDIS_URL, and its REDIS_KEY_PREFIX if it sets one.`;

export interface BackfillDeps extends CliDeps {
  /** The app's own code, loaded when first asked for: its modules read the environment as they load. */
  app: () => BackfillApp;
}

function sortChannels(channels: Channel[], now: Date, first: string | null) {
  const services: Channel[] = [];
  let templates = 0;
  const undated: Channel[] = [];
  let past = 0;
  let beingMade = 0;
  for (const channel of channels) {
    const date = formatChannelDateSortKey(channel.Name);
    if (isTemplateChannelName(channel.Name)) templates++;
    else if (isGlobalRunsheetTitle(channel.Name) && hasActiveFillToken(channel)) beingMade++;
    // A date without its year is read as this year's, which is wrong around New Year.
    else if (!/\b\d{4}\b/.test(channel.Name) || date === NO_DATE) undated.push(channel);
    else if (date < FIRST_SERVICE_DATE || date < campusToday('MNL', now)) past++;
    else services.push(channel);
  }
  const isLater = (channel: Channel) => Number(formatChannelDateSortKey(channel.Name) !== first);
  services.sort(
    (a, b) => isLater(a) - isLater(b) || compareRunsheetChannels({ id: a.Id, name: a.Name }, { id: b.Id, name: b.Name }),
  );
  return { services, templates, undated, past, beingMade };
}

const cell = (text: string) => text.replace(/\s+/g, ' ').replace(/\|/g, '\\|');

/** What else would make --apply refuse, besides the access. */
const problemLines = (report: BackfillReport) => {
  const { lockProblem: locks, locksReached, storeProblem: store } = report;
  return [
    ...(report.fieldProblem ? [`SONGKEYS: --apply would be refused. ${report.fieldProblem}`] : []),
    ...(locksReached ? ['Locks: reached.'] : []),
    ...(locks ? [`Locks: --apply would be refused. ${locks}`] : []),
    ...(store ? [`Version store: --apply would be refused. ${store}`] : []),
  ];
};

/** The list for reading: per runsheet, what changes and what is unclear. */
export function reportMarkdown(report: BackfillReport): string {
  const lines = [
    `# Song backfill, dry run on ${report.rockHost}, ${report.createdAt}`,
    '',
    'Nothing was written.',
    '',
    ...(report.access ? accessLines(report.access) : []),
    ...problemLines(report),
    '',
    '| Count | |',
    '|---|---|',
    ...Object.entries(report.counts).map(([name, count]) => `| ${name} | ${count} |`),
  ];
  for (const sheet of report.runsheets.filter((s) => s.changes.length || s.unclear.length)) {
    lines.push('', `## ${sheet.name} (${sheet.channelId})`);
    if (sheet.changes.length) {
      lines.push('', '| Activity | Old title | New title | Key stored | Song linked | Why |', '|---|---|---|---|---|---|');
      for (const c of sheet.changes) {
        const song = c.linked ? `${cell(c.linked.title)} (${c.linked.id})` : '';
        lines.push(`| ${c.itemId} | ${cell(c.title)} | ${cell(c.newTitle)} | ${c.keys ?? ''} | ${song} | ${c.evidence} |`);
      }
    }
    if (sheet.unclear.length) {
      lines.push('', '| Not changed | Title | Reason | Detail |', '|---|---|---|---|');
      for (const u of sheet.unclear) lines.push(`| ${u.itemId} | ${cell(u.title)} | ${u.reason} | ${cell(u.detail)} |`);
    }
  }
  if (report.undated.length) {
    lines.push('', '## No date with a year in the name, not read', '');
    for (const u of report.undated) lines.push(`- ${cell(u.name)} (${u.channelId})`);
  }
  return `${lines.join('\n')}\n`;
}

export async function buildReport(rock: TemplateRock, target: Pick<Target, 'env' | 'host'>, now: Date, first: string | null): Promise<BackfillReport> {
  const library = await readAll<{ Id: number; Title?: string | null }>(
    rock, '/ContentChannelItems', `ContentChannelId eq ${SONG_LIBRARY_CHANNEL_ID}`, { $select: 'Id,Title' },
  );
  if (!library.length) throw new Error('The song library came back empty.');
  const songs = indexSongs(library.map((song): LibrarySong => ({ id: song.Id, title: song.Title ?? '' })));
  const channels = await readAll<Channel>(
    rock, '/ContentChannels', `ContentChannelTypeId eq ${RUNSHEET_CONTENT_CHANNEL_TYPE_ID}`, { $select: 'Id,Name,ForeignId' },
  );
  const { services, templates, undated, past, beingMade } = sortChannels(channels, now, first);

  const runsheets: RunsheetReport[] = [];
  for (const channel of services) {
    const items = await readItems(rock, channel.Id);
    const sheet: RunsheetReport = { channelId: channel.Id, name: channel.Name, activities: items.length, changes: [], unclear: [], fields: [] };
    for (const item of items) {
      const plan = planActivity({ id: item.Id, title: item.Title ?? '', values: itemValues(item) }, songs);
      if (plan.kind === 'change') {
        const { title, newTitle, keys, linked, before, evidence } = plan;
        sheet.changes.push({ itemId: item.Id, title, newTitle, keys, linked, before, evidence });
        sheet.fields.push(...plan.changes);
      } else if (plan.kind === 'unclear') {
        sheet.unclear.push({ itemId: item.Id, reason: plan.reason, title: plan.title, detail: plan.detail });
      }
    }
    runsheets.push(sheet);
  }

  const changes = runsheets.flatMap((sheet) => sheet.changes);
  const unclear = runsheets.flatMap((sheet) => sheet.unclear);
  const reasons = Array.from(new Set(unclear.map((u) => u.reason))).sort();
  return {
    kind: LIST_KIND,
    env: target.env,
    rockHost: target.host,
    createdAt: now.toISOString(),
    songs: library.length,
    counts: {
      'Services from today on': services.length,
      'Services with a change': runsheets.filter((sheet) => sheet.changes.length).length,
      'Activities to change': changes.length,
      'Keys moved out of the title': changes.filter((c) => c.keys).length,
      'Songs linked': changes.filter((c) => c.linked).length,
      'Songs linked on the name alone': changes.filter((c) => c.evidence === 'name').length,
      'Activities to decide': unclear.length,
      ...Object.fromEntries(reasons.map((reason) => [`Decide: ${reason}`, unclear.filter((u) => u.reason === reason).length])),
      'Past services, not read or changed': past,
      'Templates, not read or changed': templates,
      'No date with a year, not read': undated.length,
      'Global services still being made, not read': beingMade,
    },
    undated: undated.map((channel) => ({ channelId: channel.Id, name: channel.Name })),
    runsheets,
  };
}

/** Takes `--name VALUE` out of the arguments; the shared parser knows the rest. */
function takeValue(argv: string[], name: string): { rest: string[]; value: string | null } {
  const at = argv.indexOf(name);
  if (at < 0) return { rest: argv, value: null };
  const value = argv[at + 1];
  if (value === undefined || value.startsWith('--')) throw new CliRefusal(`${name} needs a value.`);
  return { rest: [...argv.slice(0, at), ...argv.slice(at + 2)], value };
}

/** The app reads NEXT_PUBLIC_ROCK_API_URL first: it must not send writes anywhere but the Rock --env named. */
function assertOneRock(env: CliDeps['env'], target: Target): void {
  const appUrl = (env.NEXT_PUBLIC_ROCK_API_URL || env.ROCK_API_URL || '').trim().replace(/\/+$/, '');
  if (appUrl !== target.baseUrl) {
    throw new CliRefusal('ROCK_API_URL and NEXT_PUBLIC_ROCK_API_URL differ, so the app would use another Rock than the one checked.');
  }
}

/** The dry run's answer to whether --apply would be refused. A check that cannot be made is reported, not fatal. */
async function addChecks(report: BackfillReport, deps: BackfillDeps, target: Target, rock: TemplateRock): Promise<void> {
  if (!(await hasSongKeysField(rock))) report.fieldProblem = 'The SONGKEYS field is missing.';
  const sheets = report.runsheets.filter((sheet) => sheet.fields.length > 0);
  try {
    const app = deps.app();
    const locks = await checkLocks(app, target.env);
    report.locksReached = locks === 'reached';
    report.lockProblem = lockProblem(locks, target.env);
    report.access = (await checkAccess(app, sheets)).check;
    if (sheets.length) report.storeProblem = await app.storeProblem(target.env, sheets[0].channelId);
  } catch (error) {
    report.access = { person: null, problem: `It could not be checked: ${error instanceof Error ? error.message : String(error)}`, refused: [] };
  }
}

export async function runSongBackfillCli(argv: string[], deps: BackfillDeps): Promise<number> {
  let args: CliArgs;
  let target: Target;
  let dir: string;
  let first: string | null;
  let listPath: string | null;
  try {
    const takenFirst = takeValue(argv, '--first');
    first = takenFirst.value;
    if (first !== null && !/^\d{4}-\d{2}-\d{2}$/.test(first)) throw new CliRefusal('--first needs a date as YYYY-MM-DD.');
    const takenList = takeValue(takenFirst.rest, '--list');
    listPath = takenList.value;
    args = parseArgs(takenList.rest, false);
    if (args.help) {
      deps.log(USAGE);
      return EXIT_OK;
    }
    if (args.apply && !listPath) throw new CliRefusal('--apply needs --list FILE, a list the dry run made.');
    if (!args.apply && listPath) throw new CliRefusal('--list goes with --apply.');
    target = resolveTarget(args, deps.env);
    assertOneRock(deps.env, target);
    dir = (args.backupDir || deps.defaultBackupDir).replace(/\/+$/, '');
  } catch (error) {
    if (!(error instanceof CliRefusal)) throw error;
    deps.log(`Refused: ${error.message}\n${USAGE}`);
    return EXIT_REFUSED;
  }

  const rock = createRockHttpClient(target, deps.fetch, { allowWrites: false });
  if (listPath) return runApply(deps, rock, target, listPath, dir, first);

  deps.log(`DRY RUN against ${target.host} (${target.env}): this run only reads.`);
  try {
    const report = await buildReport(rock, target, deps.now(), first);
    await addChecks(report, deps, target, rock);
    const path = `${dir}/song-key-backfill-${target.env}-${report.createdAt.replace(/[:.]/g, '-')}`;
    await deps.writeFile(`${path}.json`, `${JSON.stringify(sealList(report), null, 2)}\n`);
    await deps.writeFile(`${path}.md`, reportMarkdown(report));
    for (const [name, count] of Object.entries(report.counts)) deps.log(`${name}: ${count}`);
    for (const line of report.access ? accessLines(report.access) : []) deps.log(line);
    for (const line of problemLines(report)) deps.log(line);
    deps.log(`Full list: ${path}.md\nFor --apply --list: ${path}.json`);
    return EXIT_OK;
  } catch (error) {
    deps.log(`Failed, nothing was written to Rock: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT_FAILED;
  }
}

/** This script's own Rock client stays read only; the writes are the app's Save, inside `BackfillApp`. */
async function runApply(deps: BackfillDeps, rock: TemplateRock, target: Target, listPath: string, dir: string, first: string | null) {
  deps.log(`APPLY against ${target.host} (${target.env}).`);
  try {
    let text: string;
    try {
      text = await deps.readFile(listPath);
    } catch (error) {
      throw new CliRefusal(`The list cannot be read: ${error instanceof Error ? error.message : String(error)}`);
    }
    const list = readList(text, target);
    return await applyList({ deps, rock, app: deps.app(), target, list, listPath, dir, first });
  } catch (error) {
    if (error instanceof CliRefusal) {
      deps.log(`Refused: ${error.message}\nNothing was written.`);
      return EXIT_REFUSED;
    }
    deps.log(`Failed: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT_FAILED;
  }
}
