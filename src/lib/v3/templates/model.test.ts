import { describe, expect, it } from '@jest/globals';
import { MASTER_TEMPLATE_SUFFIX, isMasterTemplateName, masterTemplateName } from '@/lib/runsheetTemplate';
import { RUNSHEET_CAMPUS_CODES } from '@/lib/runsheetCampus';
import {
  FALSE_VALUE,
  TEMPLATE_ATTRIBUTES,
  TEMPLATE_NAME_SUFFIX,
  TRUE_VALUE,
  buildTemplateChannelName,
  legacyMasterChannelName,
  planDefaultWrites,
  resolveDefaultTemplate,
  toTemplateRecord,
  validateTemplateName,
  type TemplateChannel,
  type TemplateRecord,
} from './model';

function channel(Id: number, Name: string, values: Record<string, string> = {}): TemplateChannel {
  return {
    Id,
    Name,
    ContentChannelTypeId: 13,
    AttributeValues: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { Value: v }])),
  };
}

const TYPE = TEMPLATE_ATTRIBUTES.type.key;
const DEFAULT = TEMPLATE_ATTRIBUTES.isDefault.key;
const NAME = TEMPLATE_ATTRIBUTES.name.key;

function record(partial: Partial<TemplateRecord> & Pick<TemplateRecord, 'id'>): TemplateRecord {
  return {
    channelName: 'x',
    campus: 'MNL',
    name: 'x',
    type: 'sunday',
    isDefault: false,
    isLegacyMaster: false,
    migrated: true,
    modifiedDateTime: null,
    ...partial,
  };
}

describe('template naming', () => {
  it('mirrors the legacy master name exactly, so the legacy lookup and list filter keep working', () => {
    expect(TEMPLATE_NAME_SUFFIX).toBe(MASTER_TEMPLATE_SUFFIX);
    for (const campus of RUNSHEET_CAMPUS_CODES) {
      expect(legacyMasterChannelName(campus)).toBe(masterTemplateName(campus));
      // Named templates stay hidden from the legacy service lists.
      expect(isMasterTemplateName(buildTemplateChannelName(campus, 'Youth Night'))).toBe(true);
    }
  });

  it.each([
    ['  Youth   Night ', true, 'Youth Night'],
    ['MNL Youth', true, 'MNL Youth'],
    ['', false, 'Template name is required.'],
    ['a'.repeat(81), false, 'Template names can be at most 80 characters.'],
    ['Youth // Night', false, 'Template names cannot contain "//".'],
    ['Brisbane crossover', false, 'Template names cannot mention another campus.'],
    ['SEL night', false, 'Template names cannot mention another campus.'],
  ])('validates %j', (raw, ok, expected) => {
    const result = validateTemplateName(raw, 'MNL');
    expect(result.ok).toBe(ok);
    expect(result.ok ? result.name : result.error).toBe(expected);
  });

  it('rejects a non-string name', () => {
    expect(validateTemplateName(42, 'MNL').ok).toBe(false);
  });
});

describe('toTemplateRecord', () => {
  it('reads an unmigrated legacy master as a non-default Sunday template', () => {
    expect(toTemplateRecord(channel(10, 'MNL // Runsheet Master Template'))).toEqual(
      expect.objectContaining({
        id: 10,
        campus: 'MNL',
        name: 'Master template',
        type: 'sunday',
        isDefault: false,
        isLegacyMaster: true,
        migrated: false,
      }),
    );
  });

  it('reads type, default and display name from the attributes', () => {
    const result = toTemplateRecord(
      channel(11, 'BNE // Youth Night // Runsheet Master Template', { [TYPE]: 'youth', [DEFAULT]: 'True', [NAME]: 'Friday Youth' }),
    );
    expect(result).toEqual(
      expect.objectContaining({ campus: 'BNE', type: 'youth', isDefault: true, name: 'Friday Youth', isLegacyMaster: false, migrated: true }),
    );
  });

  it('falls back to the Name segment for the display name', () => {
    expect(toTemplateRecord(channel(12, 'SEL // Kids // Runsheet Master Template'))?.name).toBe('Kids');
  });

  it.each([
    ['a service', 'MNL Crowne // August 9, 2026 // 10AM'],
    ['a two-campus name', 'MNL // BNE // Runsheet Master Template'],
    ['an unmarked name', 'Runsheet Master Template'],
  ])('returns null for %s', (_label, name) => {
    expect(toTemplateRecord(channel(13, name))).toBeNull();
  });

  it('returns null for another channel type and for null', () => {
    expect(toTemplateRecord({ ...channel(14, 'MNL // Runsheet Master Template'), ContentChannelTypeId: 9 })).toBeNull();
    expect(toTemplateRecord(null)).toBeNull();
  });
});

describe('resolveDefaultTemplate', () => {
  it('returns the flagged default of the campus and type, lowest id on a tie', () => {
    const templates = [
      record({ id: 30, isDefault: true }),
      record({ id: 20, isDefault: true }),
      record({ id: 10, isDefault: true, campus: 'BNE' }),
      record({ id: 5, isDefault: true, type: 'youth' }),
    ];
    expect(resolveDefaultTemplate(templates, 'MNL', 'sunday')?.id).toBe(20);
    expect(resolveDefaultTemplate(templates, 'MNL', 'youth')?.id).toBe(5);
    expect(resolveDefaultTemplate(templates, 'SEL', 'sunday')).toBeNull();
  });

  it('falls back to the unmigrated legacy master for Sunday only', () => {
    const templates = [record({ id: 40, isLegacyMaster: true, migrated: false }), record({ id: 41, isLegacyMaster: true, migrated: false })];
    expect(resolveDefaultTemplate(templates, 'MNL', 'sunday')?.id).toBe(40);
    expect(resolveDefaultTemplate(templates, 'MNL', 'kids')).toBeNull();
  });

  it('does not fall back to a migrated master whose default was cleared', () => {
    expect(resolveDefaultTemplate([record({ id: 40, isLegacyMaster: true })], 'MNL', 'sunday')).toBeNull();
  });
});

describe('planDefaultWrites', () => {
  it('clears every other default of the same campus and type, then sets the target last', () => {
    const templates = [
      record({ id: 1, isDefault: true }),
      record({ id: 2, isDefault: true }),
      record({ id: 3, isDefault: true, type: 'youth' }),
      record({ id: 4, isDefault: true, campus: 'BNE' }),
      record({ id: 5 }),
    ];
    expect(planDefaultWrites(templates, { id: 5, campus: 'MNL', type: 'sunday' })).toEqual([
      { channelId: 1, key: DEFAULT, value: FALSE_VALUE },
      { channelId: 2, key: DEFAULT, value: FALSE_VALUE },
      { channelId: 5, key: DEFAULT, value: TRUE_VALUE },
    ]);
  });
});
