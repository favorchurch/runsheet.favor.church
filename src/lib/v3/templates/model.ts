/**
 * Named runsheet templates (V3, F6).
 *
 * A template is still an ordinary runsheet content channel (type 13), so the
 * existing campus gates (`assertRunsheetEditAccess`, `canViewRunsheetChannel`)
 * isolate it with no special case:
 *
 * - The channel Name always starts with the campus code and ends with the
 *   legacy master suffix, e.g. `MNL // Youth Night // Runsheet Master Template`.
 *   The suffix keeps every template out of the legacy service lists
 *   (`isMasterTemplateName`), and the campus prefix is fixed at creation.
 * - Type, default flag and display name live in three ContentChannel
 *   attributes qualified to ContentChannelTypeId 13, created with fixed GUIDs.
 * - The legacy per-campus master (`MNL // Runsheet Master Template`) keeps its
 *   exact channel Name forever, so `masterTemplateName` /
 *   `rockEnsureRunsheetTemplate` keep finding it after migration.
 *
 * This module is pure and imports only by relative path so the migration
 * scripts can load it under ts-node.
 */
import { extractRunsheetCampus, extractRunsheetCampuses, type RunsheetCampusCode } from '../../runsheetCampus';

export const RUNSHEET_CONTENT_CHANNEL_TYPE_ID = 13;

/**
 * Same text as `MASTER_TEMPLATE_SUFFIX` in src/lib/runsheetTemplate.ts. That
 * module imports through the `@/` alias, which ts-node scripts cannot resolve,
 * so the value is mirrored here and a unit test pins the two together.
 */
export const TEMPLATE_NAME_SUFFIX = 'Runsheet Master Template';

export const TEMPLATE_TYPES = ['sunday', 'youth', 'kids', 'events', 'grow'] as const;
export type TemplateType = (typeof TEMPLATE_TYPES)[number];

export const TEMPLATE_TYPE_LABELS: Record<TemplateType, string> = {
  sunday: 'Sunday services',
  youth: 'Youth services',
  kids: 'Kids services',
  events: 'Events',
  grow: 'Grow',
};

export interface TemplateAttributeDefinition {
  key: string;
  guid: string;
  name: string;
  fieldTypeClass: string;
}

export const TEMPLATE_ATTRIBUTES = {
  type: {
    key: 'RunsheetTemplateType',
    guid: '1d208c30-3045-407b-9ef6-9d8bb07a420b',
    name: 'Runsheet Template Type',
    fieldTypeClass: 'Rock.Field.Types.TextFieldType',
  },
  isDefault: {
    key: 'RunsheetTemplateDefault',
    guid: 'a2bcf9c6-58fd-4f69-83f3-e23e22405ed7',
    name: 'Runsheet Template Default',
    fieldTypeClass: 'Rock.Field.Types.BooleanFieldType',
  },
  name: {
    key: 'RunsheetTemplateName',
    guid: '79b32d5c-fa6e-42ce-b959-65def922fafa',
    name: 'Runsheet Template Name',
    fieldTypeClass: 'Rock.Field.Types.TextFieldType',
  },
} as const satisfies Record<string, TemplateAttributeDefinition>;

export const TEMPLATE_ATTRIBUTE_LIST: TemplateAttributeDefinition[] = Object.values(TEMPLATE_ATTRIBUTES);
export const TEMPLATE_ATTRIBUTE_KEYS: string[] = TEMPLATE_ATTRIBUTE_LIST.map((attribute) => attribute.key);

export const TRUE_VALUE = 'True';
export const FALSE_VALUE = 'False';
export const MAX_TEMPLATE_NAME_LENGTH = 80;
export const LEGACY_MASTER_DISPLAY_NAME = 'Master template';

const SEPARATOR = ' // ';

/** The channel a ContentChannel list or detail GET returns with `loadAttributes=simple`. */
export interface TemplateChannel {
  Id: number;
  Name: string;
  Guid?: string | null;
  ContentChannelTypeId?: number;
  ModifiedDateTime?: string | null;
  AttributeValues?: Record<string, { Value?: string | null } | null> | null;
}

export interface TemplateRecord {
  id: number;
  /** Rock's fixed id of the channel, which a rename does not change. */
  guid?: string;
  channelName: string;
  campus: RunsheetCampusCode;
  name: string;
  type: TemplateType;
  isDefault: boolean;
  /** The pre-V3 per-campus master, found by its exact channel Name. */
  isLegacyMaster: boolean;
  /** False until the type attribute has been written (before migration). */
  migrated: boolean;
  modifiedDateTime: string | null;
}

export function legacyMasterChannelName(campus: RunsheetCampusCode): string {
  return `${campus}${SEPARATOR}${TEMPLATE_NAME_SUFFIX}`;
}

function normalize(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function isTemplateChannelName(name: string): boolean {
  return normalize(name).endsWith(TEMPLATE_NAME_SUFFIX.toLowerCase());
}

/** Rock compares Names case-insensitively, so the legacy lookup does too. */
export function isLegacyMasterChannelName(name: string, campus: RunsheetCampusCode): boolean {
  return normalize(name) === normalize(legacyMasterChannelName(campus));
}

export function buildTemplateChannelName(campus: RunsheetCampusCode, displayName: string): string {
  return `${campus}${SEPARATOR}${displayName}${SEPARATOR}${TEMPLATE_NAME_SUFFIX}`;
}

export type NameCheck = { ok: true; name: string } | { ok: false; error: string };

/**
 * A display name is embedded in the channel Name, so it must not add a second
 * campus marker (the campus gate would then fail closed) or the separator.
 */
export function validateTemplateName(raw: unknown, campus: RunsheetCampusCode): NameCheck {
  if (typeof raw !== 'string') return { ok: false, error: 'Template name is required.' };
  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name) return { ok: false, error: 'Template name is required.' };
  if (name.length > MAX_TEMPLATE_NAME_LENGTH) {
    return { ok: false, error: `Template names can be at most ${MAX_TEMPLATE_NAME_LENGTH} characters.` };
  }
  if (name.includes('//')) return { ok: false, error: 'Template names cannot contain "//".' };
  const campuses = extractRunsheetCampuses(buildTemplateChannelName(campus, name));
  if (campuses.length !== 1 || campuses[0] !== campus) {
    return { ok: false, error: 'Template names cannot mention another campus.' };
  }
  return { ok: true, name };
}

export function isTemplateType(value: unknown): value is TemplateType {
  return typeof value === 'string' && (TEMPLATE_TYPES as readonly string[]).includes(value);
}

export function parseBoolean(value: string | null | undefined): boolean {
  return /^(true|yes|1)$/i.test((value || '').trim());
}

/** An attribute value as a string, with an empty or missing value as null. */
export function readTemplateAttribute(channel: TemplateChannel, key: string): string | null {
  const value = channel.AttributeValues?.[key]?.Value;
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function displayNameFromChannelName(channelName: string, campus: RunsheetCampusCode): string {
  if (isLegacyMasterChannelName(channelName, campus)) return LEGACY_MASTER_DISPLAY_NAME;
  const parts = channelName.split('//').map((part) => part.trim()).filter(Boolean);
  const middle = parts.slice(1, -1).join(' / ');
  return middle || LEGACY_MASTER_DISPLAY_NAME;
}

/** Reads a template channel, or null when the channel is not a single-campus template. */
export function toTemplateRecord(channel: TemplateChannel | null | undefined): TemplateRecord | null {
  if (!channel || typeof channel.Name !== 'string' || !isTemplateChannelName(channel.Name)) return null;
  if (channel.ContentChannelTypeId !== undefined && channel.ContentChannelTypeId !== RUNSHEET_CONTENT_CHANNEL_TYPE_ID) {
    return null;
  }
  const campus = extractRunsheetCampus(channel.Name);
  if (!campus) return null;

  const rawType = readTemplateAttribute(channel, TEMPLATE_ATTRIBUTES.type.key);
  const type = isTemplateType(rawType) ? rawType : 'sunday';

  return {
    id: channel.Id,
    ...(channel.Guid ? { guid: channel.Guid } : {}),
    channelName: channel.Name,
    campus,
    name: readTemplateAttribute(channel, TEMPLATE_ATTRIBUTES.name.key) || displayNameFromChannelName(channel.Name, campus),
    type,
    isDefault: parseBoolean(readTemplateAttribute(channel, TEMPLATE_ATTRIBUTES.isDefault.key)),
    isLegacyMaster: isLegacyMasterChannelName(channel.Name, campus),
    migrated: isTemplateType(rawType),
    modifiedDateTime: channel.ModifiedDateTime ?? null,
  };
}

/**
 * The template new runsheets of this campus and type start from. Concurrent
 * set-default calls on two servers can briefly leave two defaults; the lowest
 * id wins so every reader agrees. Before migration, Sunday falls back to the
 * legacy master (the oldest one, matching `rockEnsureRunsheetTemplate`).
 */
export function resolveDefaultTemplate(
  templates: TemplateRecord[],
  campus: RunsheetCampusCode,
  type: TemplateType,
): TemplateRecord | null {
  const byId = [...templates].sort((a, b) => a.id - b.id);
  const flagged = byId.find((t) => t.campus === campus && t.type === type && t.isDefault);
  if (flagged) return flagged;
  if (type !== 'sunday') return null;
  return byId.find((t) => t.campus === campus && t.isLegacyMaster && !t.migrated) ?? null;
}

export interface AttributeWrite {
  channelId: number;
  key: string;
  value: string;
}

/**
 * Writes that make `targetId` the only default for its campus and type:
 * every other default of that campus and type is cleared first, then the
 * target is set. A failure part way leaves no default rather than two.
 */
export function planDefaultWrites(
  templates: TemplateRecord[],
  target: { id: number; campus: RunsheetCampusCode; type: TemplateType },
): AttributeWrite[] {
  const clears = templates
    .filter((t) => t.id !== target.id && t.campus === target.campus && t.type === target.type && t.isDefault)
    .map((t) => ({ channelId: t.id, key: TEMPLATE_ATTRIBUTES.isDefault.key, value: FALSE_VALUE }));
  return [...clears, { channelId: target.id, key: TEMPLATE_ATTRIBUTES.isDefault.key, value: TRUE_VALUE }];
}
