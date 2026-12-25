/**
 * Rows for a new template copied from a service or another template.
 *
 * A service copy keeps activities, durations and team notes, and leaves out
 * people (Person columns and the anchor/preacher fields), songs (the linked
 * song and its title; the row stays a music slot) and the roster rows that
 * Rock regenerates per service. Preacher notes live on the source channel,
 * not on rows, and a new channel never inherits them.
 */
import { SECTION_ATTRIBUTE_KEY, SIBLINGKEY_ATTRIBUTE_KEY, LEGACY_FIELD_BY_ATTRIBUTE_KEY, isPersonColumn } from '@/constants/runsheetColumns';
import type { DynamicAttributeColumn, RunsheetItemRow } from '@/types/Runsheet';

export type TemplateCopySource = 'service' | 'template';

const ROSTER_PREFIX = 'Roster:';

function isSongKey(key: string): boolean {
  return key.toUpperCase().includes('SONG');
}

export function buildTemplateCopyRows(
  items: RunsheetItemRow[],
  columns: DynamicAttributeColumn[],
  source: TemplateCopySource,
  stamp: number = Date.now(),
): RunsheetItemRow[] {
  const fieldTypeByKey = new Map(columns.map((column) => [column.key, column.fieldTypeId]));

  return items
    .filter((row) => !row.isDeleted && !(row.title && row.title.startsWith(ROSTER_PREFIX)))
    .map((row, index) => {
      const attributeValues: Record<string, string> = { ...row.attributeValues, [SIBLINGKEY_ATTRIBUTE_KEY]: '' };
      const copy: RunsheetItemRow = {
        ...row,
        id: `tpl_${index}_${stamp}`,
        isNew: true,
        isDirty: undefined,
        changedKeys: undefined,
        order: index + 1,
        attributeValues,
      };
      if (source === 'template') return copy;

      for (const key of Object.keys(attributeValues)) {
        if (isPersonColumn({ key, fieldTypeId: fieldTypeByKey.get(key) }) || isSongKey(key)) {
          attributeValues[key] = '';
          const legacyField = LEGACY_FIELD_BY_ATTRIBUTE_KEY[key];
          if (legacyField) copy[legacyField] = '';
        }
      }
      copy.anchorPreacher = '';

      const isMusic = row.songItemId !== null && row.songItemId !== undefined;
      if (isMusic) {
        copy.songItemId = 0;
        // A heading's title names its section, not a song.
        if (!attributeValues[SECTION_ATTRIBUTE_KEY]) {
          copy.title = '';
          attributeValues.ACTIVITYTITLE = '';
        }
      }
      return copy;
    });
}
