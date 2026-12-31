/**
 * Rock storage for named templates, behind a minimal client interface so the
 * same code runs in server actions (through rockFetch) and in the migration
 * scripts (through a plain fetch client). Pure: relative imports only.
 */
import { assertAskedChannel } from '../../rockChannelAnswer';
import {
  RUNSHEET_CONTENT_CHANNEL_TYPE_ID,
  TEMPLATE_ATTRIBUTE_LIST,
  TEMPLATE_NAME_SUFFIX,
  isTemplateChannelName,
  type AttributeWrite,
  type TemplateChannel,
} from './model';

export type RockParams = Record<string, string | number | boolean | undefined>;

export interface TemplateRock {
  get(path: string, params?: RockParams): Promise<unknown>;
  post(path: string, body?: unknown, params?: RockParams): Promise<unknown>;
  patch(path: string, body: unknown): Promise<unknown>;
  delete(path: string): Promise<unknown>;
}

export const CONTENT_CHANNEL_ENTITY_TYPE_NAME = 'Rock.Model.ContentChannel';

export interface TemplateAttributeState {
  key: string;
  guid: string;
  id: number | null;
}

export class TemplateAttributeConflictError extends Error {}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function newId(result: unknown): number | null {
  const id = typeof result === 'number' ? result : Number((result as { Id?: unknown } | null)?.Id ?? result);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function isRockNotFoundError(error: unknown): boolean {
  return error instanceof Error && /^Rock API error: 404\b/.test(error.message);
}

export async function resolveContentChannelEntityTypeId(rock: TemplateRock): Promise<number> {
  const rows = asArray<{ Id: number }>(
    await rock.get('/EntityTypes', { $filter: `Name eq '${CONTENT_CHANNEL_ENTITY_TYPE_NAME}'`, $select: 'Id' }),
  );
  const id = rows[0]?.Id;
  if (!id) throw new Error(`Could not resolve EntityTypeId for ${CONTENT_CHANNEL_ENTITY_TYPE_NAME}.`);
  return id;
}

/**
 * Finds the three template attributes by their fixed GUIDs. An attribute that
 * already uses one of our keys on runsheet channels under another GUID is a
 * conflict: creating ours next to it would give Rock two attributes with one
 * key, so this throws instead.
 */
export async function readTemplateAttributes(rock: TemplateRock): Promise<TemplateAttributeState[]> {
  const entityTypeId = await resolveContentChannelEntityTypeId(rock);
  const guidClauses = TEMPLATE_ATTRIBUTE_LIST.map((a) => `Guid eq guid'${a.guid}'`).join(' or ');
  const keyClauses = TEMPLATE_ATTRIBUTE_LIST.map((a) => `Key eq '${a.key}'`).join(' or ');
  const rows = asArray<{ Id: number; Guid?: string; Key?: string }>(
    await rock.get('/Attributes', {
      $filter:
        `${guidClauses} or (EntityTypeId eq ${entityTypeId} and EntityTypeQualifierColumn eq 'ContentChannelTypeId' ` +
        `and EntityTypeQualifierValue eq '${RUNSHEET_CONTENT_CHANNEL_TYPE_ID}' and (${keyClauses}))`,
      $select: 'Id,Guid,Key',
    }),
  );

  return TEMPLATE_ATTRIBUTE_LIST.map((definition) => {
    const byGuid = rows.find((row) => (row.Guid || '').toLowerCase() === definition.guid);
    const byKey = rows.find((row) => row.Key === definition.key && (row.Guid || '').toLowerCase() !== definition.guid);
    if (byKey && !byGuid) {
      throw new TemplateAttributeConflictError(
        `Rock already has a runsheet channel attribute keyed ${definition.key} with another GUID (attribute ${byKey.Id}).`,
      );
    }
    return { key: definition.key, guid: definition.guid, id: byGuid?.Id ?? null };
  });
}

export async function resolveFieldTypeId(rock: TemplateRock, fieldTypeClass: string): Promise<number> {
  const rows = asArray<{ Id: number }>(
    await rock.get('/FieldTypes', { $filter: `Class eq '${fieldTypeClass}'`, $select: 'Id' }),
  );
  const id = rows[0]?.Id;
  if (!id) throw new Error(`Could not resolve FieldTypeId for ${fieldTypeClass}.`);
  return id;
}

/** Creates any missing template attribute with its fixed GUID. Idempotent. */
export async function ensureTemplateAttributes(rock: TemplateRock): Promise<TemplateAttributeState[]> {
  const current = await readTemplateAttributes(rock);
  const missing = TEMPLATE_ATTRIBUTE_LIST.filter((d) => current.find((s) => s.key === d.key)?.id === null);
  if (missing.length === 0) return current;

  const entityTypeId = await resolveContentChannelEntityTypeId(rock);
  for (const definition of missing) {
    await rock.post('/Attributes', {
      Guid: definition.guid,
      Key: definition.key,
      Name: definition.name,
      FieldTypeId: await resolveFieldTypeId(rock, definition.fieldTypeClass),
      EntityTypeId: entityTypeId,
      EntityTypeQualifierColumn: 'ContentChannelTypeId',
      EntityTypeQualifierValue: String(RUNSHEET_CONTENT_CHANNEL_TYPE_ID),
      IsGridColumn: false,
      IsMultiValue: false,
      IsRequired: false,
    });
  }

  const after = await readTemplateAttributes(rock);
  const stillMissing = after.filter((state) => state.id === null).map((state) => state.key);
  if (stillMissing.length) throw new Error(`Rock did not create template attributes: ${stillMissing.join(', ')}.`);
  return after;
}

/**
 * Writes one template attribute value. An empty value clears it instead: Rock
 * rejects an empty attributeValue on the endpoint below, and "no value" is
 * stored as no AttributeValue row at all.
 */
export async function setTemplateAttribute(rock: TemplateRock, write: AttributeWrite): Promise<void> {
  if (write.value === '') {
    await clearTemplateAttribute(rock, write);
    return;
  }
  // Same Rock endpoint the preacher-notes attribute uses for channel attribute values.
  await rock.post(`/ContentChannels/AttributeValue/${write.channelId}`, undefined, {
    attributeKey: write.key,
    attributeValue: write.value,
  });
}

/** Deletes the channel's AttributeValue row for the key. A missing row or attribute is already clear. */
async function clearTemplateAttribute(rock: TemplateRock, write: AttributeWrite): Promise<void> {
  const attribute = (await readTemplateAttributes(rock)).find((a) => a.key === write.key);
  if (attribute?.id == null) return;
  const rows = asArray<{ Id: number }>(
    await rock.get('/AttributeValues', {
      $filter: `AttributeId eq ${attribute.id} and EntityId eq ${write.channelId}`,
      $select: 'Id',
    }),
  );
  for (const row of rows) {
    try {
      await rock.delete(`/AttributeValues/${row.Id}`);
    } catch (error) {
      if (!isRockNotFoundError(error)) throw error;
    }
  }
}

export async function applyAttributeWrites(rock: TemplateRock, writes: AttributeWrite[]): Promise<void> {
  // Sequential on purpose: clears must land before the new default is set.
  for (const write of writes) await setTemplateAttribute(rock, write);
}

/** Every template channel (all campuses), with attribute values, oldest first. */
export async function listTemplateChannels(rock: TemplateRock): Promise<TemplateChannel[]> {
  const rows = await rock.get('/ContentChannels', {
    $filter: `ContentChannelTypeId eq ${RUNSHEET_CONTENT_CHANNEL_TYPE_ID} and substringof('${TEMPLATE_NAME_SUFFIX}', Name)`,
    $orderby: 'Id asc',
    loadAttributes: 'simple',
  });
  // Rock says "none" with an empty list. Anything else is a failed read.
  if (!Array.isArray(rows)) throw new Error('Rock API returned an invalid list for /ContentChannels');
  return (rows as TemplateChannel[])
    .filter((row) => typeof row?.Name === 'string' && isTemplateChannelName(row.Name))
    .sort((a, b) => a.Id - b.Id);
}

/** One runsheet channel with attribute values, or null when it is gone or not a runsheet. */
export async function getTemplateChannel(rock: TemplateRock, channelId: number): Promise<TemplateChannel | null> {
  if (!Number.isSafeInteger(channelId) || channelId <= 0) return null;
  try {
    const channel = (await rock.get(`/ContentChannels/${channelId}`, { loadAttributes: 'simple' })) as TemplateChannel | null;
    assertAskedChannel(channel, channelId);
    if (!channel || channel.ContentChannelTypeId !== RUNSHEET_CONTENT_CHANNEL_TYPE_ID) return null;
    return channel;
  } catch (error) {
    if (isRockNotFoundError(error)) return null;
    throw error;
  }
}

export async function createRunsheetChannel(rock: TemplateRock, name: string): Promise<number> {
  const result = await rock.post('/ContentChannels', {
    Name: name,
    ContentChannelTypeId: RUNSHEET_CONTENT_CHANNEL_TYPE_ID,
    RequiresApproval: false,
    IsIndexEnabled: true,
    EnablePersonalization: true,
    IsStructuredContent: true,
    ItemsManuallyOrdered: true,
  });
  const id = newId(result);
  if (!id) throw new Error('Rock did not return the new ContentChannel id.');
  return id;
}

export async function attributeHasValues(rock: TemplateRock, attributeId: number): Promise<boolean> {
  const rows = await rock.get('/AttributeValues', {
    $filter: `AttributeId eq ${attributeId} and Value ne ''`,
    $select: 'Id',
    $top: 1,
  });
  // The caller deletes an attribute with no values: an answer that is not a list says nothing about them.
  if (!Array.isArray(rows)) throw new Error(`Rock returned an invalid list of values for attribute ${attributeId}.`);
  return rows.length > 0;
}
