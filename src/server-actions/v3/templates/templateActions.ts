'use server';

/**
 * Named runsheet templates (V3, F6): list, create, settings, duplicate,
 * delete and set-default. Every mutating action runs the shared runsheet edit
 * gate (`assertRunsheetEditAccess`) for the template's campus before any Rock
 * write; Grow templates also need the Grow editor role. Storage is described
 * in src/lib/v3/templates/model.ts.
 */
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { GROW_EDITOR_ROLE, hasGrowRole } from '@/lib/permissions';
import { RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { canEditRunsheetChannel, canViewRunsheetChannel } from '@/lib/runsheetChannelAccess';
import { buildTemplateCopyRows, type TemplateCopySource } from '@/lib/v3/templates/copy';
import {
  MAX_TEMPLATE_NAME_LENGTH,
  TEMPLATE_ATTRIBUTES,
  TEMPLATE_TYPES,
  FALSE_VALUE,
  buildTemplateChannelName,
  isTemplateChannelName,
  resolveDefaultTemplate,
  toTemplateRecord,
  validateTemplateName,
  type AttributeWrite,
  type TemplateRecord,
  type TemplateType,
} from '@/lib/v3/templates/model';
import { DefaultConflictError, StaleTemplateError, clearDefault, readTemplateRecords, setSoleDefault } from '@/lib/v3/templates/defaults';
import {
  applyAttributeWrites,
  createRunsheetChannel,
  ensureTemplateAttributes,
  getTemplateChannel,
} from '@/lib/v3/templates/rock';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { rockDeleteServiceRunsheet } from '@/server-actions/rockDeleteServiceRunsheet';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { assertRunsheetEditAccess, assertRunsheetViewAccess } from '@/server-actions/runsheetAuthorization';
import { rockTemplateClient as rock } from '@/server-actions/v3/templates/rockTemplateClient';
import type { RunsheetItemRow, RunsheetDetails } from '@/types/Runsheet';

export type TemplateFailure = { success: false; error: string; denied?: true };
export type TemplateResult<T> = ({ success: true } & T) | TemplateFailure;

type Session = Awaited<ReturnType<typeof getRockSession>>;

const GROW_DENIAL = 'Only Grow editors can manage Grow templates.';
const NOT_A_TEMPLATE = 'This runsheet is not a template.';
const CAMPUS_LOCKED = 'Campus cannot be changed after creation.';
const FAILED = 'Something went wrong saving the template in Rock. Please try again.';

const campusSchema = z.enum(RUNSHEET_CAMPUS_CODES as [RunsheetCampusCode, ...RunsheetCampusCode[]]);
const typeSchema = z.enum(TEMPLATE_TYPES);
const idSchema = z.number().int().positive().safe();

const createSchema = z.object({
  name: z.string(),
  campus: campusSchema,
  type: typeSchema,
  startFrom: z
    .discriminatedUnion('kind', [
      z.object({ kind: z.literal('empty') }),
      z.object({ kind: z.literal('template'), templateId: idSchema }),
      z.object({ kind: z.literal('service'), channelId: idSchema }),
    ])
    .default({ kind: 'empty' }),
  isDefault: z.boolean().default(false),
});

const settingsSchema = z.object({
  name: z.string().optional(),
  type: typeSchema.optional(),
  isDefault: z.boolean().optional(),
  /** Accepted only to reject a change: campus is fixed at creation. */
  campus: z.string().optional(),
});

const duplicateSchema = z.object({ name: z.string().optional() }).default({});

export type CreateTemplateInput = z.input<typeof createSchema>;
export type TemplateSettingsInput = z.input<typeof settingsSchema>;

function deny(error: string | undefined): TemplateFailure {
  return { success: false, error: error || 'You are not authorized for this template.', denied: true };
}

function isGrowEditor(session: Session): boolean {
  return Boolean(session?.rolesMap?.[GROW_EDITOR_ROLE]?.length);
}

function invalid(error: z.ZodError | string): TemplateFailure {
  return { success: false, error: typeof error === 'string' ? error : error.issues[0]?.message || 'Invalid input.' };
}

/** Edit gate for an existing template: campus edit access, template check, Grow editor for Grow. */
async function gateTemplate(
  session: Session,
  templateId: unknown,
): Promise<{ ok: true; record: TemplateRecord } | { ok: false; failure: TemplateFailure }> {
  const id = idSchema.safeParse(templateId);
  if (!id.success) return { ok: false, failure: invalid('Invalid template.') };
  const access = await assertRunsheetEditAccess(session, id.data);
  if (!access.allowed) return { ok: false, failure: deny(access.error) };
  const record = toTemplateRecord(await getTemplateChannel(rock, id.data));
  if (!record) return { ok: false, failure: invalid(NOT_A_TEMPLATE) };
  if (record.type === 'grow' && !isGrowEditor(session)) return { ok: false, failure: deny(GROW_DENIAL) };
  return { ok: true, record };
}

/** Edit gate for a template that does not exist yet, by the channel Name it will get. */
async function gateNewTemplate(
  session: Session,
  channelName: string,
  type: TemplateType,
): Promise<TemplateFailure | null> {
  const access = await assertRunsheetEditAccess(session, channelName);
  if (!access.allowed) return deny(access.error);
  if (type === 'grow' && !isGrowEditor(session)) return deny(GROW_DENIAL);
  return null;
}

async function loadRows(sourceId: number, source: TemplateCopySource): Promise<{ rows: RunsheetItemRow[]; details: RunsheetDetails } | null> {
  const details = await rockGetRunsheetDetails(sourceId);
  if (!details.success || !details.data) return null;
  return { rows: buildTemplateCopyRows(details.data.items, details.data.columns, source), details: details.data };
}

async function readRecord(id: number): Promise<TemplateRecord | null> {
  const channel = await getTemplateChannel(rock, id);
  return channel ? toTemplateRecord(channel) : null;
}

async function createWithRows(input: {
  channelName: string;
  name: string;
  type: TemplateType;
  campus: RunsheetCampusCode;
  isDefault: boolean;
  copy: { rows: RunsheetItemRow[]; details: RunsheetDetails } | null;
}): Promise<TemplateResult<{ template: TemplateRecord; copyFailed?: true; defaultFailed?: true }>> {
  await ensureTemplateAttributes(rock);
  const id = await createRunsheetChannel(rock, input.channelName);
  // The channel exists in Rock from here on, so cached tabs refresh even when a later step throws.
  revalidatePath('/', 'layout');
  await applyAttributeWrites(rock, [
    { channelId: id, key: TEMPLATE_ATTRIBUTES.type.key, value: input.type },
    { channelId: id, key: TEMPLATE_ATTRIBUTES.name.key, value: input.name },
    { channelId: id, key: TEMPLATE_ATTRIBUTES.isDefault.key, value: FALSE_VALUE },
  ]);

  let copyFailed = false;
  if (input.copy && input.copy.rows.length > 0) {
    const saved = await rockBulkSaveRunsheetItems(
      id,
      input.copy.rows,
      [],
      input.copy.details.columns,
      undefined,
      undefined,
      input.copy.details.columnMetadata,
    );
    copyFailed = !saved.success;
  }
  // A template whose rows failed to copy is never made the default.
  let defaultFailed = false;
  if (input.isDefault && !copyFailed) {
    try {
      await setSoleDefault(rock, { id, campus: input.campus, type: input.type });
    } catch (error) {
      if (!(error instanceof DefaultConflictError)) throw error;
      // The template exists; report the default separately so a retry does not create it twice.
      defaultFailed = true;
    }
  }

  const template = await readRecord(id);
  if (!template) return invalid(FAILED);
  return { success: true, template, ...(copyFailed ? { copyFailed: true as const } : {}), ...(defaultFailed ? { defaultFailed: true as const } : {}) };
}

export async function listTemplates(campus?: RunsheetCampusCode): Promise<
  TemplateResult<{
    templates: Array<TemplateRecord & { canEdit: boolean }>;
    defaults: Array<{ campus: RunsheetCampusCode; type: TemplateType; templateId: number }>;
  }>
> {
  try {
    if (campus !== undefined && !campusSchema.safeParse(campus).success) return invalid('Unknown campus.');
    const session = await getRockSession();
    const view = assertRunsheetViewAccess(session);
    if (!view.allowed) return deny(view.error);

    const [records, growSchedules] = await Promise.all([readTemplateRecords(rock), hasGrowRole(session) ? fetchGrowSchedules() : []]);
    const visible = records.filter(
      (t) => (campus === undefined || t.campus === campus) && canViewRunsheetChannel(session, t.channelName, growSchedules),
    );
    const templates = visible.map((t) => ({
      ...t,
      canEdit: canEditRunsheetChannel(session, t.channelName, growSchedules) && (t.type !== 'grow' || isGrowEditor(session)),
    }));
    const campuses = [...new Set(visible.map((t) => t.campus))];
    const defaults = campuses.flatMap((c) =>
      TEMPLATE_TYPES.flatMap((type) => {
        const found = resolveDefaultTemplate(visible, c, type);
        return found ? [{ campus: c, type, templateId: found.id }] : [];
      }),
    );
    return { success: true, templates, defaults };
  } catch (error) {
    console.error('[v3-templates] list failed', error instanceof Error ? error.message : error);
    return invalid('Could not load templates from Rock. Please try again.');
  }
}

export async function createTemplate(raw: CreateTemplateInput): Promise<TemplateResult<{ template: TemplateRecord; copyFailed?: true; defaultFailed?: true }>> {
  try {
    const parsed = createSchema.safeParse(raw);
    if (!parsed.success) return invalid(parsed.error);
    const input = parsed.data;
    const name = validateTemplateName(input.name, input.campus);
    if (!name.ok) return invalid(name.error);
    const channelName = buildTemplateChannelName(input.campus, name.name);

    const session = await getRockSession();
    const denied = await gateNewTemplate(session, channelName, input.type);
    if (denied) return denied;

    let copy: { rows: RunsheetItemRow[]; details: RunsheetDetails } | null = null;
    if (input.startFrom.kind !== 'empty') {
      let sourceId: number;
      if (input.startFrom.kind === 'template') {
        const source = await gateTemplate(session, input.startFrom.templateId);
        if (!source.ok) return source.failure;
        sourceId = source.record.id;
      } else {
        sourceId = input.startFrom.channelId;
        const sourceAccess = await assertRunsheetEditAccess(session, sourceId);
        if (!sourceAccess.allowed) return deny(sourceAccess.error);
        if (isTemplateChannelName(sourceAccess.channelName || '')) return invalid('The source is not a service.');
      }
      copy = await loadRows(sourceId, input.startFrom.kind);
      if (!copy) return invalid('Could not read the source runsheet from Rock.');
    }

    return await createWithRows({
      channelName,
      name: name.name,
      type: input.type,
      campus: input.campus,
      isDefault: input.isDefault,
      copy,
    });
  } catch (error) {
    if (error instanceof DefaultConflictError) return invalid(`${error.message} Reload and try again.`);
    if (error instanceof StaleTemplateError) return invalid(error.message);
    console.error('[v3-templates] create failed', error instanceof Error ? error.message : error);
    return invalid(FAILED);
  }
}

export async function updateTemplateSettings(
  templateId: number,
  raw: TemplateSettingsInput,
): Promise<TemplateResult<{ template: TemplateRecord }>> {
  try {
    const parsed = settingsSchema.safeParse(raw);
    if (!parsed.success) return invalid(parsed.error);
    const input = parsed.data;

    const session = await getRockSession();
    const gate = await gateTemplate(session, templateId);
    if (!gate.ok) return gate.failure;
    const { record } = gate;

    if (input.campus !== undefined && input.campus !== record.campus) return invalid(CAMPUS_LOCKED);
    const type = input.type ?? record.type;
    if (type === 'grow' && !isGrowEditor(session)) return deny(GROW_DENIAL);

    let renamedTo: string | null = null;
    if (input.name !== undefined) {
      const name = validateTemplateName(input.name, record.campus);
      if (!name.ok) return invalid(name.error);
      if (name.name !== record.name) renamedTo = name.name;
    }

    await ensureTemplateAttributes(rock);
    try {
      const writes: AttributeWrite[] = [];
      if (renamedTo !== null) {
        // The legacy master keeps its exact Name so masterTemplateName lookups still find it.
        if (!record.isLegacyMaster) {
          await rock.patch(`/ContentChannels/${record.id}`, { Name: buildTemplateChannelName(record.campus, renamedTo) });
        }
        writes.push({ channelId: record.id, key: TEMPLATE_ATTRIBUTES.name.key, value: renamedTo });
      }
      const typeChanged = type !== record.type;
      if (typeChanged || !record.migrated) {
        writes.push({ channelId: record.id, key: TEMPLATE_ATTRIBUTES.type.key, value: type });
      }
      // Leave the old type's default first, so the new type never briefly has two.
      if (record.isDefault && (typeChanged || input.isDefault === false)) await clearDefault(rock, record.id, record);
      await applyAttributeWrites(rock, writes);

      // A default template keeps being the default of its (new) type unless told otherwise.
      if (input.isDefault ?? record.isDefault) await setSoleDefault(rock, { id: record.id, campus: record.campus, type });
    } finally {
      // Rock keeps the writes that landed before a later one failed, so cached tabs refresh either way.
      revalidatePath('/', 'layout');
    }

    const template = await readRecord(record.id);
    return template ? { success: true, template } : invalid(FAILED);
  } catch (error) {
    if (error instanceof DefaultConflictError) return invalid(`${error.message} Reload and try again.`);
    if (error instanceof StaleTemplateError) return invalid(error.message);
    console.error('[v3-templates] settings failed', error instanceof Error ? error.message : error);
    return invalid(FAILED);
  }
}

export async function duplicateTemplate(
  templateId: number,
  raw?: { name?: string },
): Promise<TemplateResult<{ template: TemplateRecord; copyFailed?: true; defaultFailed?: true }>> {
  try {
    const parsed = duplicateSchema.safeParse(raw);
    if (!parsed.success) return invalid(parsed.error);

    const session = await getRockSession();
    const gate = await gateTemplate(session, templateId);
    if (!gate.ok) return gate.failure;
    const { record } = gate;

    const name = validateTemplateName(
      parsed.data.name ?? `${record.name} copy`.slice(0, MAX_TEMPLATE_NAME_LENGTH),
      record.campus,
    );
    if (!name.ok) return invalid(name.error);
    const channelName = buildTemplateChannelName(record.campus, name.name);
    const denied = await gateNewTemplate(session, channelName, record.type);
    if (denied) return denied;

    const copy = await loadRows(record.id, 'template');
    if (!copy) return invalid('Could not read the template from Rock.');

    return await createWithRows({ channelName, name: name.name, type: record.type, campus: record.campus, isDefault: false, copy });
  } catch (error) {
    console.error('[v3-templates] duplicate failed', error instanceof Error ? error.message : error);
    return invalid(FAILED);
  }
}

export async function deleteTemplate(
  templateId: number,
): Promise<TemplateResult<{ wasDefault: boolean; campus: RunsheetCampusCode; type: TemplateType }>> {
  try {
    const session = await getRockSession();
    const gate = await gateTemplate(session, templateId);
    if (!gate.ok) return gate.failure;
    const { record } = gate;

    const deleted = await rockDeleteServiceRunsheet(record.id);
    if (!deleted.success) return invalid(deleted.error || FAILED);
    revalidatePath('/', 'layout');
    return { success: true, wasDefault: record.isDefault, campus: record.campus, type: record.type };
  } catch (error) {
    console.error('[v3-templates] delete failed', error instanceof Error ? error.message : error);
    return invalid(FAILED);
  }
}

export async function setDefaultTemplate(templateId: number): Promise<TemplateResult<{ template: TemplateRecord }>> {
  try {
    const session = await getRockSession();
    const gate = await gateTemplate(session, templateId);
    if (!gate.ok) return gate.failure;
    const { record } = gate;

    await ensureTemplateAttributes(rock);
    try {
      if (!record.migrated) {
        await applyAttributeWrites(rock, [{ channelId: record.id, key: TEMPLATE_ATTRIBUTES.type.key, value: record.type }]);
      }
      await setSoleDefault(rock, record);
    } finally {
      // Rock keeps the type write when setSoleDefault then fails, so cached tabs refresh either way.
      revalidatePath('/', 'layout');
    }

    const template = await readRecord(record.id);
    return template ? { success: true, template } : invalid(FAILED);
  } catch (error) {
    if (error instanceof DefaultConflictError) return invalid(`${error.message} Reload and try again.`);
    if (error instanceof StaleTemplateError) return invalid(error.message);
    console.error('[v3-templates] set default failed', error instanceof Error ? error.message : error);
    return invalid(FAILED);
  }
}
