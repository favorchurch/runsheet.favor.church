/**
 * Builds the template "Sunday with sections" (runsheet 255) for one campus from that campus's current
 * default Sunday template, or with --remove takes it away again. Behind
 * scripts/v3-sunday-sections-template.ts. The environment guard and the client that refuses writes in a
 * dry run are the template scripts'. It writes only to the channel it creates, and never sets its default
 * flag. Relative imports only (ts-node).
 */
import { randomUUID } from 'crypto';
import { assertAskedChannel } from '../../../rockChannelAnswer';
import { RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '../../../runsheetCampus';
import { formatMinutesToTimeWithSeconds, parseStartTimeFromRunsheetName, parseTimeToMinutes } from '../../../runsheetTime';
import { SECTION_FIELD_KEY } from '../../plan/sections';
import { DURATION_FIELD_KEY } from '../../plan/types';
import {
  CliRefusal,
  EXIT_FAILED,
  EXIT_OK,
  EXIT_REFUSED,
  createRockHttpClient,
  parseArgs,
  resolveTarget,
  type CliDeps,
  type RockHttpClient,
  type Target,
} from '../../templates/cli';
import {
  RUNSHEET_CONTENT_CHANNEL_TYPE_ID,
  TEMPLATE_ATTRIBUTES,
  buildTemplateChannelName,
  parseBoolean,
  resolveDefaultTemplate,
  toTemplateRecord,
  type TemplateChannel,
} from '../../templates/model';
import {
  TemplateAttributeConflictError,
  createRunsheetChannel,
  isRockNotFoundError,
  listTemplateChannels,
  readTemplateAttributes,
  setTemplateAttribute,
  type TemplateRock,
} from '../../templates/rock';
import {
  TEMPLATE_DISPLAY_NAME,
  TemplateShapeError,
  describeRows,
  planSundayTemplate,
  type PlannedRow,
  type SourceRow,
  type TemplatePlan,
} from './plan';

const ITEM_ENTITY_TYPE_NAME = 'Rock.Model.ContentChannelItem';
const TYPE_ID = String(RUNSHEET_CONTENT_CHANNEL_TYPE_ID);
/** ContentChannelItem status Approved, as the app creates rows. */
const APPROVED = 2;
/** The shared row key belongs to the runsheets of one day; a new template starts without it. */
const SIBLING_KEY = 'SIBLINGKEY';
const CREATED_KIND = 'sunday-sections-created';

const USAGE = `Usage: scripts/v3-sunday-sections-template.ts --env preview|prod --campus ${RUNSHEET_CAMPUS_CODES.join('|')} [--apply] [--accept-times] [--backup-dir DIR]
       scripts/v3-sunday-sections-template.ts --env preview|prod --remove FILE [--apply] [--backup-dir DIR]
Creates the template "${TEMPLATE_DISPLAY_NAME}" from the campus's default Sunday template, or with --remove
deletes the one that FILE records. Dry run unless --apply. --accept-times applies although the source
template's times do not fit. Production writes need --env prod and --apply.`;

interface ItemAttribute {
  Id: number;
  Key: string;
  DefaultValue?: string | null;
}

type AttributeValues = TemplateChannel['AttributeValues'];

interface Channel extends TemplateChannel {
  Guid?: string;
  ForeignKey?: string | null;
  ChannelUrl?: string | null;
  Description?: string | null;
}

/** One channel and its rows as Rock has them, in a form two reads can be compared by. */
interface Snapshot {
  channel: {
    Id: number;
    Name: string;
    Guid: string;
    ForeignKey: string;
    ChannelUrl: string;
    Description: string;
    values: Record<string, string>;
  };
  items: Array<SourceRow & { order: number }>;
}

/** What --remove needs to be sure it deletes the channel this script made. */
interface CreatedRecord {
  kind: typeof CREATED_KIND;
  env: string;
  rockHost: string;
  campus: RunsheetCampusCode;
  channelName: string;
  channelId: number;
  guid: string;
}

const nonEmpty = (values: AttributeValues): Record<string, string> =>
  Object.fromEntries(
    Object.entries(values ?? {})
      .flatMap(([key, entry]) => (entry?.Value ? [[key, entry.Value] as const] : []))
      .sort(([a], [b]) => a.localeCompare(b)),
  );

const sameGuid = (a: string | undefined, b: string) => (a ?? '').toLowerCase() === b.toLowerCase();
const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().toLowerCase();
const isDefault = (values: Record<string, string>) => parseBoolean(values[TEMPLATE_ATTRIBUTES.isDefault.key]);

async function getList<T>(rock: TemplateRock, path: string, params: Record<string, string>): Promise<T[]> {
  const rows = await rock.get(path, params);
  if (!Array.isArray(rows)) throw new Error(`Rock did not return a list for ${path}.`);
  return rows as T[];
}

async function getChannel(rock: TemplateRock, channelId: number): Promise<Channel | null> {
  try {
    const channel = (await rock.get(`/ContentChannels/${channelId}`, { loadAttributes: 'simple' })) as Channel | null;
    assertAskedChannel(channel, channelId);
    return channel || null;
  } catch (error) {
    if (isRockNotFoundError(error)) return null;
    throw error;
  }
}

async function snapshot(rock: TemplateRock, channelId: number): Promise<Snapshot> {
  const channel = await getChannel(rock, channelId);
  if (!channel) throw new Error(`Channel ${channelId} was not found.`);
  const items = await getList<{ Id: number; Title?: string | null; Order?: number; AttributeValues?: AttributeValues }>(
    rock,
    '/ContentChannelItems',
    { $filter: `ContentChannelId eq ${channelId}`, $orderby: 'Order asc', loadAttributes: 'simple' },
  );
  return {
    channel: {
      Id: channel.Id,
      Name: channel.Name,
      Guid: channel.Guid ?? '',
      ForeignKey: channel.ForeignKey ?? '',
      ChannelUrl: channel.ChannelUrl ?? '',
      Description: channel.Description ?? '',
      values: nonEmpty(channel.AttributeValues),
    },
    items: items
      .map((item) => ({ id: item.Id, title: item.Title ?? '', order: item.Order ?? 0, values: nonEmpty(item.AttributeValues) }))
      .sort((a, b) => a.order - b.order || a.id - b.id),
  };
}

/** The fields activities of the runsheet type have; a new template can hold no others. */
async function itemAttributes(rock: TemplateRock): Promise<Map<string, ItemAttribute>> {
  const types = await getList<{ Id: number }>(rock, '/EntityTypes', { $filter: `Name eq '${ITEM_ENTITY_TYPE_NAME}'`, $select: 'Id' });
  if (!types[0]?.Id) throw new Error(`Could not resolve EntityTypeId for ${ITEM_ENTITY_TYPE_NAME}.`);
  const rows = await getList<ItemAttribute>(rock, '/Attributes', {
    $filter: `EntityTypeId eq ${types[0].Id} and EntityTypeQualifierColumn eq 'ContentChannelTypeId' and EntityTypeQualifierValue eq '${TYPE_ID}'`,
  });
  return new Map(rows.map((row) => [row.Key, row]));
}

/** The rows the new template is planned from: as the app copies a template, without roster rows. */
function sourceRows(source: Snapshot, attributes: Map<string, ItemAttribute>): SourceRow[] {
  return source.items
    .filter((item) => !item.title.startsWith('Roster:'))
    .map((item) => {
      const values = { ...item.values };
      delete values[SIBLING_KEY];
      const lost = Object.keys(values).filter((key) => !attributes.has(key));
      if (lost.length) {
        throw new CliRefusal(`Row "${item.title}" holds ${lost.join(', ')}, which only the source channel has. A new template would lose it.`);
      }
      return { id: item.id, title: item.title, values };
    });
}

function clockFor(source: Snapshot) {
  const start = parseTimeToMinutes(source.channel.ForeignKey.trim() || parseStartTimeFromRunsheetName(source.channel.Name));
  return (minutesAfterStart: number) => formatMinutesToTimeWithSeconds(start + minutesAfterStart).replace(/:00(?= [AP]M$)/, '');
}

function report(log: CliDeps['log'], plan: TemplatePlan, clock: (minutes: number) => string): void {
  for (const line of describeRows(plan.rows, clock)) log(line);
  for (const note of plan.notes) log(`Note: ${note}`);
  if (!plan.mismatches.length) {
    log("The source template's times fit: no row moves.");
    return;
  }
  log("MISMATCH: the source template's times do not fit.");
  for (const mismatch of plan.mismatches) log(`  ${mismatch}`);
  for (const row of plan.moved) log(`  Moves: ${row.title} from ${clock(row.from)} to ${clock(row.to)}.`);
}

async function createRows(
  rock: TemplateRock,
  channelId: number,
  rows: readonly PlannedRow[],
  attributes: Map<string, ItemAttribute>,
): Promise<void> {
  for (const [index, row] of rows.entries()) {
    const created = await rock.post('/ContentChannelItems', {
      ContentChannelId: channelId,
      ContentChannelTypeId: RUNSHEET_CONTENT_CHANNEL_TYPE_ID,
      Title: row.title,
      Order: index + 1,
      Status: APPROVED,
    });
    const itemId = Number((created as { Id?: unknown } | null)?.Id ?? created);
    if (!Number.isSafeInteger(itemId) || itemId <= 0) throw new Error(`Rock did not return the id of row ${index + 1}.`);
    for (const [key, value] of Object.entries(row.values)) {
      await rock.post('/AttributeValues', { AttributeId: attributes.get(key)!.Id, EntityId: itemId, Value: value });
    }
  }
}

/** How the channel Rock now has differs from the plan. */
function readBackProblems(
  made: Snapshot,
  wanted: { channelName: string; guid: string; source: Snapshot; rows: readonly PlannedRow[] },
  attributes: Map<string, ItemAttribute>,
): string[] {
  const problems: string[] = [];
  const check = (what: string, found: unknown, expected: unknown) => {
    if (found !== expected) problems.push(`${what} is ${JSON.stringify(found ?? null)}, expected ${JSON.stringify(expected ?? null)}`);
  };
  check('channel name', made.channel.Name, wanted.channelName);
  check('channel guid', made.channel.Guid.toLowerCase(), wanted.guid.toLowerCase());
  check('start time', made.channel.ForeignKey, wanted.source.channel.ForeignKey);
  check('column layout', made.channel.ChannelUrl, wanted.source.channel.ChannelUrl);
  check('template type', made.channel.values[TEMPLATE_ATTRIBUTES.type.key], 'sunday');
  check('template name', made.channel.values[TEMPLATE_ATTRIBUTES.name.key], TEMPLATE_DISPLAY_NAME);
  check('default flag', isDefault(made.channel.values), false);
  check('row count', made.items.length, wanted.rows.length);
  wanted.rows.forEach((row, index) => {
    const found = made.items[index];
    if (!found) return;
    const at = `row ${index + 1}`;
    check(`${at} title`, found.title, row.title);
    check(`${at} order`, found.order, index + 1);
    for (const key of new Set([...Object.keys(row.values), ...Object.keys(found.values)])) {
      // Rock reports an attribute's default for a row that holds no value of its own.
      if (row.values[key] === undefined && found.values[key] === attributes.get(key)?.DefaultValue) continue;
      check(`${at} ${key}`, found.values[key], row.values[key]);
    }
  });
  return problems;
}

interface Run {
  deps: CliDeps;
  target: Target;
  rock: RockHttpClient;
  apply: boolean;
  /** Writes one JSON file into the backup folder and returns its path. */
  save: (name: string, content: object) => Promise<string>;
}

async function create({ deps, target, rock, apply, save }: Run, campus: RunsheetCampusCode, acceptTimes: boolean): Promise<number> {
  const attributes = await itemAttributes(rock);
  if (!attributes.has(SECTION_FIELD_KEY)) {
    throw new CliRefusal('The SECTION field is missing. Create it first with scripts/v3-section-field.ts.');
  }
  if (!attributes.has(DURATION_FIELD_KEY)) throw new CliRefusal('Runsheet activities have no DURATION field.');
  if ((await readTemplateAttributes(rock)).some((attribute) => attribute.id === null)) {
    throw new CliRefusal('The template attributes are missing. Run scripts/v3-migrate-templates.ts first.');
  }

  const channelName = buildTemplateChannelName(campus, TEMPLATE_DISPLAY_NAME);
  const channels = await listTemplateChannels(rock);
  const records = channels.flatMap((channel) => toTemplateRecord(channel) ?? []);
  const taken =
    channels.find((channel) => sameName(channel.Name, channelName))?.Id ??
    records.find((record) => record.campus === campus && sameName(record.name, TEMPLATE_DISPLAY_NAME))?.id;
  if (taken !== undefined) throw new CliRefusal(`A ${campus} template named "${TEMPLATE_DISPLAY_NAME}" already exists (channel ${taken}).`);
  const current = resolveDefaultTemplate(records, campus, 'sunday');
  if (!current) throw new CliRefusal(`${campus} has no default Sunday template.`);

  const source = await snapshot(rock, current.id);
  const clock = clockFor(source);
  const plan = planSundayTemplate(sourceRows(source, attributes), clock);
  const unknown = [...new Set(plan.rows.flatMap((row) => Object.keys(row.values)))].filter((key) => !attributes.has(key));
  if (unknown.length) throw new CliRefusal(`Runsheet activities have no ${unknown.join(', ')} field.`);

  deps.log(`Source: ${source.channel.Name} (channel ${current.id}).`);
  deps.log(`New template: ${channelName}, ${plan.rows.length} rows.`);
  report(deps.log, plan, clock);
  const needsAccept = plan.mismatches.length > 0 && !acceptTimes;
  if (!apply) {
    deps.log(`Nothing was written.${needsAccept ? ' --apply will also need --accept-times.' : ''}`);
    return EXIT_OK;
  }
  if (needsAccept) throw new CliRefusal('The times do not fit (above). If that is right, add --accept-times.');

  const guid = randomUUID();
  const identity = { env: target.env, rockHost: target.host, campus, channelName, guid };
  await save('before', { ...identity, source, rows: plan.rows });

  let recordPath = '';
  const record = async (channelId: number) => {
    const content: CreatedRecord = { kind: CREATED_KIND, ...identity, channelId };
    try {
      recordPath = await save('created', content);
    } catch (error) {
      deps.log(`Channel ${channelId} "${channelName}" was made, but its record could not be saved. Delete it from Templates.`);
      throw error;
    }
  };
  try {
    // The same channel the app creates, with our Guid and the source's start time and column layout.
    const withExtras: TemplateRock = {
      ...rock,
      post: (path, body) =>
        rock.post(path, {
          ...(body as object),
          Guid: guid,
          ...(source.channel.ForeignKey && { ForeignKey: source.channel.ForeignKey }),
          ...(source.channel.ChannelUrl && { ChannelUrl: source.channel.ChannelUrl }),
        }),
    };
    let channelId: number;
    try {
      channelId = await createRunsheetChannel(withExtras, channelName);
    } catch (error) {
      // Rock may have made the channel before the answer was lost; the Guid finds it.
      // A lookup that fails too must not replace the first error.
      const found = await getList<{ Id: number }>(rock, '/ContentChannels', { $filter: `Guid eq guid'${guid}'` }).catch(() => []);
      if (found[0]) await record(found[0].Id);
      else deps.log(`Rock may still have made "${channelName}" (guid ${guid}), with no rows. If Templates shows it, delete it there.`);
      throw error;
    }
    await record(channelId);
    await setTemplateAttribute(rock, { channelId, key: TEMPLATE_ATTRIBUTES.type.key, value: 'sunday' });
    await setTemplateAttribute(rock, { channelId, key: TEMPLATE_ATTRIBUTES.name.key, value: TEMPLATE_DISPLAY_NAME });
    await createRows(rock, channelId, plan.rows, attributes);

    const problems = readBackProblems(await snapshot(rock, channelId), { channelName, guid, source, rows: plan.rows }, attributes);
    if (JSON.stringify(await snapshot(rock, current.id)) !== JSON.stringify(source)) {
      problems.push('the source template is not as it was before the write');
    }
    const after = (await listTemplateChannels(rock)).flatMap((channel) => toTemplateRecord(channel) ?? []);
    const nowDefault = resolveDefaultTemplate(after, campus, 'sunday')?.id;
    if (nowDefault !== current.id) problems.push(`the default Sunday template is now channel ${nowDefault ?? 'none'}`);
    if (problems.length) {
      deps.log(`Read-back failed: ${problems.join('; ')}.\nTake the new template away with --remove ${recordPath}`);
      return EXIT_FAILED;
    }
    deps.log(`Created channel ${channelId} and read it back; the source template is unchanged and still the default.`);
    deps.log(`To take it away again: --remove ${recordPath}`);
    return EXIT_OK;
  } catch (error) {
    if (recordPath) deps.log(`The new template is incomplete. Take it away with --remove ${recordPath}`);
    throw error;
  }
}

async function readCreatedRecord({ deps, target }: Run, path: string): Promise<CreatedRecord> {
  let record: Partial<CreatedRecord> | null;
  try {
    record = JSON.parse(await deps.readFile(path));
  } catch (error) {
    throw new CliRefusal(`Cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (
    record?.kind !== CREATED_KIND ||
    !Number.isSafeInteger(record.channelId) ||
    !record.guid ||
    !RUNSHEET_CAMPUS_CODES.includes(record.campus as RunsheetCampusCode) ||
    record.channelName !== buildTemplateChannelName(record.campus as RunsheetCampusCode, TEMPLATE_DISPLAY_NAME)
  ) {
    throw new CliRefusal(`${path} is not the record of a template this script created.`);
  }
  if (record.env !== target.env || record.rockHost !== target.host) {
    throw new CliRefusal(`${path} was written against ${record.rockHost} (${record.env}), not ${target.host}.`);
  }
  return record as CreatedRecord;
}

async function remove(run: Run, path: string): Promise<number> {
  const { deps, rock, apply, save } = run;
  const { channelId, channelName, guid } = await readCreatedRecord(run, path);
  const channel = await getChannel(rock, channelId);
  if (!channel) {
    deps.log(`Channel ${channelId} is already gone. Nothing to do.`);
    return EXIT_OK;
  }
  if (channel.ContentChannelTypeId !== RUNSHEET_CONTENT_CHANNEL_TYPE_ID || channel.Name !== channelName || !sameGuid(channel.Guid, guid)) {
    throw new CliRefusal(`Channel ${channelId} is "${channel.Name}" (guid ${channel.Guid}), not the template ${path} records.`);
  }
  if (isDefault(nonEmpty(channel.AttributeValues))) {
    throw new CliRefusal('It is now the default Sunday template. Make another one the default first.');
  }
  const before = await snapshot(rock, channelId);
  const what = `channel ${channelId} "${channelName}" and its ${before.items.length} row(s)`;
  if (!apply) {
    deps.log(`Would delete ${what}.`);
    return EXIT_OK;
  }
  await save('removed', { channelId, ...before });
  const deleteIfThere = async (target: string) => {
    try {
      await rock.delete(target);
    } catch (error) {
      if (!isRockNotFoundError(error)) throw error;
    }
  };
  for (const item of before.items) await deleteIfThere(`/ContentChannelItems/${item.id}`);
  await deleteIfThere(`/ContentChannels/${channelId}`);
  if (await getChannel(rock, channelId)) {
    deps.log('Read-back failed: the channel is still there.');
    return EXIT_FAILED;
  }
  deps.log(`Deleted ${what}; read back as gone.`);
  return EXIT_OK;
}

/** Takes this script's own flags out of argv; the rest are the template scripts'. */
function takeOwnFlags(argv: string[]) {
  const rest: string[] = [];
  let campus: string | null = null;
  let removeFile: string | null = null;
  let acceptTimes = false;
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split(/=(.*)/s, 2);
    const value = () => {
      const v = inline ?? argv[++i];
      if (!v || v.startsWith('--')) throw new CliRefusal(`${flag} needs a value.`);
      return v;
    };
    if (flag === '--campus') campus = value();
    else if (flag === '--remove') removeFile = value();
    else if (argv[i] === '--accept-times') acceptTimes = true;
    else rest.push(argv[i]);
  }
  return { campus, removeFile, acceptTimes, rest };
}

export async function runSundaySectionsCli(argv: string[], deps: CliDeps): Promise<number> {
  let own: ReturnType<typeof takeOwnFlags>;
  let apply: boolean;
  let backupDir: string;
  let target: Target;
  try {
    own = takeOwnFlags(argv);
    const args = parseArgs(own.rest, false);
    if (args.help) {
      deps.log(USAGE);
      return EXIT_OK;
    }
    target = resolveTarget(args, deps.env);
    apply = args.apply;
    backupDir = (args.backupDir || deps.defaultBackupDir).replace(/\/+$/, '');
    if (own.removeFile && (own.campus || own.acceptTimes)) throw new CliRefusal('--remove takes no --campus or --accept-times.');
    if (!own.removeFile && !RUNSHEET_CAMPUS_CODES.includes(own.campus as RunsheetCampusCode)) {
      throw new CliRefusal(`--campus ${RUNSHEET_CAMPUS_CODES.join('|')} is required.`);
    }
  } catch (error) {
    if (!(error instanceof CliRefusal)) throw error;
    deps.log(`Refused: ${error.message}\n${USAGE}`);
    return EXIT_REFUSED;
  }

  const rock = createRockHttpClient(target, deps.fetch, { allowWrites: apply });
  deps.log(
    apply
      ? `APPLY against ${target.host} (${target.env}).`
      : `DRY RUN against ${target.host} (${target.env}): no writes. Writes need --apply.`,
  );
  const save = async (name: string, content: object) => {
    const createdAt = deps.now().toISOString();
    const path = `${backupDir}/sunday-sections-${name}-${target.env}-${createdAt.replace(/[:.]/g, '-')}.json`;
    await deps.writeFile(path, `${JSON.stringify({ createdAt, ...content }, null, 2)}\n`);
    deps.log(`Saved ${path}`);
    return path;
  };
  const run: Run = { deps, target, rock, apply, save };

  try {
    return own.removeFile
      ? await remove(run, own.removeFile)
      : await create(run, own.campus as RunsheetCampusCode, own.acceptTimes);
  } catch (error) {
    const refused =
      error instanceof CliRefusal || error instanceof TemplateShapeError || error instanceof TemplateAttributeConflictError;
    const message = error instanceof Error ? error.message : String(error);
    deps.log(refused ? `Refused: ${message}` : `Failed after ${rock.writeCount()} Rock write(s): ${message}`);
    return refused ? EXIT_REFUSED : EXIT_FAILED;
  }
}
