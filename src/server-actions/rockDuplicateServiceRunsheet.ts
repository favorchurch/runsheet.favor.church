'use server';

import { duplicateServiceRunsheetInternal } from '@/server-actions/internal/duplicateServiceRunsheet';
import type { DynamicAttributeColumn, RunsheetItemRow, RunsheetColumnMetadata } from '@/types/Runsheet';

export async function rockDuplicateServiceRunsheet(
  targetTitle: string,
  contentChannelTypeId: number = 13,
  categoryId?: number,
  itemsToDuplicate: RunsheetItemRow[] = [],
  columns?: DynamicAttributeColumn[],
  subtitle?: string,
  startTime?: string,
  columnMetadata?: RunsheetColumnMetadata,
) {
  return duplicateServiceRunsheetInternal(targetTitle, contentChannelTypeId, categoryId, itemsToDuplicate, columns, subtitle, startTime, columnMetadata);
}
