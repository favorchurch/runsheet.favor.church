/**
 * The one Rock field a service's song key is stored in (runsheet 251): a Text item attribute keyed
 * SONGKEYS on runsheet activities. Behind scripts/v3-song-keys-field.ts, modelled on the section field
 * script (lib/v3/sections/field/cli.ts). The environment guard, the client that refuses writes in a dry
 * run and the file rules are the template scripts'. Relative imports only (ts-node).
 */
import {
  CliRefusal,
  EXIT_FAILED,
  EXIT_OK,
  EXIT_REFUSED,
  createRockHttpClient,
  parseArgs,
  resolveTarget,
  type CliDeps,
  type Target,
} from '../../templates/cli';
import { RUNSHEET_CONTENT_CHANNEL_TYPE_ID } from '../../templates/model';
import { getTemplateChannel, resolveFieldTypeId, type RockParams, type TemplateRock } from '../../templates/rock';
import { SONG_KEYS_FIELD_KEY } from '../serviceKey';

export const SONG_KEYS_ATTRIBUTE_GUID = 'b7a1d3c6-52f4-4c8e-9a0d-6f2e81c4b95a';

const ITEM_ENTITY_TYPE_NAME = 'Rock.Model.ContentChannelItem';
const TEXT_FIELD_TYPE_CLASS = 'Rock.Field.Types.TextFieldType';
const TYPE_ID = String(RUNSHEET_CONTENT_CHANNEL_TYPE_ID);
/** Ids per `Id eq … or …` read: Rock refuses a filter past 100 nodes. */
const ID_BATCH = 10;

const USAGE = `Usage: scripts/v3-song-keys-field.ts --env preview|prod [--remove] [--apply] [--backup-dir DIR]
Creates the SONGKEYS field on runsheet activities, or with --remove deletes it while its settings are
as created and it holds no value. Dry run unless --apply. Production writes need --env prod and --apply.
Nobody may edit runsheets while --remove --apply runs: the values are counted again right before the
delete, but a small gap remains, and a value saved in it is lost.`;

interface Attribute {
  Id: number;
  Guid?: string;
  Key?: string;
  Name?: string;
  FieldTypeId?: number;
  EntityTypeId?: number;
  EntityTypeQualifierColumn?: string;
  EntityTypeQualifierValue?: string;
  Order?: number;
  IsGridColumn?: boolean;
  IsMultiValue?: boolean;
  IsRequired?: boolean;
}

/** A list read. Anything else from Rock is an error, never an empty list. */
async function read<T>(rock: TemplateRock, path: string, params: RockParams): Promise<T[]> {
  const rows = await rock.get(path, params);
  if (!Array.isArray(rows)) throw new Error(`Rock did not return a list from ${path}.`);
  return rows as T[];
}

const list = (rock: TemplateRock, filter: string) => read<Attribute>(rock, '/Attributes', { $filter: filter });

/** The field's stored values: on activities that still exist, left by deleted ones, or naming none. */
async function countValues(rock: TemplateRock, attributeId: number): Promise<{ live: number; deleted: number; unknown: number }> {
  const values = await read<{ EntityId?: number }>(rock, '/AttributeValues', {
    $filter: `AttributeId eq ${attributeId} and Value ne ''`,
    $select: 'Id,EntityId',
  });
  const entities = values.map((value) => Number(value.EntityId)).filter((id) => Number.isSafeInteger(id) && id > 0);
  const ids = Array.from(new Set(entities));
  const existing = new Set<number>();
  for (let start = 0; start < ids.length; start += ID_BATCH) {
    const rows = await read<{ Id: number }>(rock, '/ContentChannelItems', {
      $filter: ids.slice(start, start + ID_BATCH).map((id) => `Id eq ${id}`).join(' or '),
      $select: 'Id',
    });
    for (const row of rows) existing.add(row.Id);
  }
  const live = entities.filter((id) => existing.has(id)).length;
  return { live, deleted: entities.length - live, unknown: values.length - entities.length };
}

/** The refusal for the values stored now, or null when there are none. */
async function refusalForValues(rock: TemplateRock, attributeId: number): Promise<string | null> {
  const { live, deleted, unknown } = await countValues(rock, attributeId);
  if (!live && !deleted && !unknown) return null;
  return (
    `Refused: attribute ${attributeId} still holds SONGKEYS values: ${live} on activities that exist, ${deleted} on deleted activities` +
    `${unknown ? `, ${unknown} with no usable activity id` : ''}.` +
    (live ? ' Clear the keys on the activities that still exist first.' : '')
  );
}

/** What the field must be, resolved against this Rock. */
async function wanted(rock: TemplateRock) {
  const types = (await rock.get('/EntityTypes', { $filter: `Name eq '${ITEM_ENTITY_TYPE_NAME}'`, $select: 'Id' })) as Array<{ Id: number }>;
  const entityTypeId = types?.[0]?.Id;
  if (!entityTypeId) throw new Error(`Could not resolve EntityTypeId for ${ITEM_ENTITY_TYPE_NAME}.`);
  return {
    Guid: SONG_KEYS_ATTRIBUTE_GUID,
    Key: SONG_KEYS_FIELD_KEY,
    Name: 'Song keys',
    FieldTypeId: await resolveFieldTypeId(rock, TEXT_FIELD_TYPE_CLASS),
    EntityTypeId: entityTypeId,
    EntityTypeQualifierColumn: 'ContentChannelTypeId',
    EntityTypeQualifierValue: TYPE_ID,
    Order: 102,
    IsGridColumn: false,
    IsMultiValue: false,
    IsRequired: false,
  };
}
type Wanted = Awaited<ReturnType<typeof wanted>>;

const CHECKED = [
  'Key',
  'Name',
  'FieldTypeId',
  'EntityTypeId',
  'EntityTypeQualifierColumn',
  'EntityTypeQualifierValue',
  'Order',
  'IsGridColumn',
  'IsMultiValue',
  'IsRequired',
] as const;

/** How the attribute differs from the one this script creates. */
function differences(found: Attribute, want: Wanted): string[] {
  return CHECKED.filter((key) => String(found[key] ?? '') !== String(want[key])).map(
    (key) => `${key} is ${JSON.stringify(found[key] ?? null)}, expected ${JSON.stringify(want[key])}`,
  );
}

/** Whether it sits on activities of the runsheet type. */
function isOnRunsheetType(found: Attribute, want: Wanted): boolean {
  return (
    found.EntityTypeId === want.EntityTypeId &&
    found.EntityTypeQualifierColumn === want.EntityTypeQualifierColumn &&
    found.EntityTypeQualifierValue === want.EntityTypeQualifierValue
  );
}

/** Whether it is the field the app reads: keyed SONGKEYS on activities of the runsheet type. */
const isRunsheetKeyField = (found: Attribute, want: Wanted) => found.Key === want.Key && isOnRunsheetType(found, want);

const byGuid = async (rock: TemplateRock) => (await list(rock, `Guid eq guid'${SONG_KEYS_ATTRIBUTE_GUID}'`))[0] ?? null;

const typeFields = (rock: TemplateRock, want: Wanted) =>
  list(
    rock,
    `EntityTypeId eq ${want.EntityTypeId} and EntityTypeQualifierColumn eq 'ContentChannelTypeId' and EntityTypeQualifierValue eq '${TYPE_ID}'`,
  );

/**
 * Another SONGKEYS field a runsheet would also hold: on the type, or on one runsheet channel. Rock
 * matches keys without case, so 'SongKeys' counts too.
 */
async function otherKeyFields(rock: TemplateRock, want: Wanted): Promise<Attribute[]> {
  const keyed = (await list(rock, `EntityTypeId eq ${want.EntityTypeId} and Key eq '${want.Key}'`)).filter(
    (a) => a.Guid?.toLowerCase() !== SONG_KEYS_ATTRIBUTE_GUID,
  );
  const found: Attribute[] = [];
  for (const attribute of keyed.filter((a) => a.Key?.toUpperCase() === want.Key)) {
    if (isOnRunsheetType(attribute, want)) found.push(attribute);
    else if (
      attribute.EntityTypeQualifierColumn === 'ContentChannelId' &&
      (await getTemplateChannel(rock, Number(attribute.EntityTypeQualifierValue)))
    ) {
      found.push(attribute);
    }
  }
  return found;
}

export async function runSongKeysFieldCli(argv: string[], deps: CliDeps): Promise<number> {
  const remove = argv.includes('--remove');
  let apply: boolean;
  let backupDir: string;
  let target: Target;
  try {
    const args = parseArgs(argv.filter((arg) => arg !== '--remove'), false);
    if (args.help) {
      deps.log(USAGE);
      return EXIT_OK;
    }
    target = resolveTarget(args, deps.env);
    apply = args.apply;
    backupDir = (args.backupDir || deps.defaultBackupDir).replace(/\/+$/, '');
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

  /** The type's field list as it was, saved before any write. */
  const save = async (fields: Attribute[]) => {
    const createdAt = deps.now().toISOString();
    const path = `${backupDir}/song-keys-field-${remove ? 'remove' : 'create'}-${target.env}-${createdAt.replace(/[:.]/g, '-')}.json`;
    await deps.writeFile(path, `${JSON.stringify({ env: target.env, rockHost: target.host, createdAt, fields }, null, 2)}\n`);
    deps.log(`Field list of content channel type ${TYPE_ID} written to ${path}`);
  };

  try {
    const want = await wanted(rock);
    const existing = await byGuid(rock);
    if (existing && !isRunsheetKeyField(existing, want)) {
      deps.log(`Refused: attribute ${existing.Id} has this field's Guid but is another field: ${differences(existing, want).join('; ')}.`);
      return EXIT_REFUSED;
    }

    if (remove) {
      if (!existing) {
        deps.log('There is no SONGKEYS field to remove. Nothing to do.');
        return EXIT_OK;
      }
      const wrong = differences(existing, want);
      if (wrong.length) {
        deps.log(`Refused: the SONGKEYS field (attribute ${existing.Id}) is not as this script creates it: ${wrong.join('; ')}.`);
        return EXIT_REFUSED;
      }
      const held = await refusalForValues(rock, existing.Id);
      if (held) {
        deps.log(held);
        return EXIT_REFUSED;
      }
      if (!apply) {
        deps.log(`Would delete attribute ${existing.Id}. It holds no value.`);
        return EXIT_OK;
      }
      await save(await typeFields(rock, want));
      // Counted again as close to the delete as it can be: the delete takes any value saved since.
      const since = await refusalForValues(rock, existing.Id);
      if (since) {
        deps.log(since);
        return EXIT_REFUSED;
      }
      await rock.delete(`/Attributes/${existing.Id}`);
      if (await byGuid(rock)) {
        deps.log('Read-back failed: the field is still there.');
        return EXIT_FAILED;
      }
      deps.log(`Deleted attribute ${existing.Id}; read back as gone.`);
      return EXIT_OK;
    }

    // Also beside the field itself: the app would not know which of two to read.
    const others = await otherKeyFields(rock, want);
    if (others.length) {
      deps.log(`Refused: runsheet activities already have another field keyed SONGKEYS (attribute ${others.map((a) => a.Id).join(', ')}).`);
      return EXIT_REFUSED;
    }
    if (existing) {
      const wrong = differences(existing, want);
      deps.log(
        wrong.length
          ? `The SONGKEYS field exists (attribute ${existing.Id}) but ${wrong.join('; ')}. Nothing was changed.`
          : `The SONGKEYS field already exists (attribute ${existing.Id}). Nothing to do.`,
      );
      return wrong.length ? EXIT_FAILED : EXIT_OK;
    }
    if (!apply) {
      deps.log(`Would create:\n${JSON.stringify(want, null, 2)}`);
      return EXIT_OK;
    }
    const before = await typeFields(rock, want);
    await save(before);
    await rock.post('/Attributes', want);

    const made = await byGuid(rock);
    const after = await typeFields(rock, want);
    const lost = before.filter((field) => !after.some((now) => now.Id === field.Id)).map((field) => field.Id);
    const problems = [
      ...(made ? differences(made, want) : ['the field was not found after the write']),
      ...(made && !after.some((field) => field.Id === made.Id) ? ['the type\'s field list does not include it'] : []),
      ...(lost.length ? [`fields gone from the type: ${lost.join(', ')}`] : []),
    ];
    if (problems.length) {
      deps.log(`Read-back failed: ${problems.join('; ')}.`);
      return EXIT_FAILED;
    }
    deps.log(`Created attribute ${made!.Id} and read it back.`);
    return EXIT_OK;
  } catch (error) {
    deps.log(`Failed after ${rock.writeCount()} Rock write(s): ${error instanceof Error ? error.message : String(error)}`);
    return EXIT_FAILED;
  }
}
