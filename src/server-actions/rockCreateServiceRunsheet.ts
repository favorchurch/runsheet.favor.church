'use server';

import { createServiceRunsheetInternal, type RockCreateServiceRunsheetOptions } from '@/server-actions/internal/createServiceRunsheet';

export type { RockCreateServiceRunsheetOptions } from '@/server-actions/internal/createServiceRunsheet';

export async function rockCreateServiceRunsheet(
  title: string,
  contentChannelTypeId: number,
  categoryId?: number,
  options?: RockCreateServiceRunsheetOptions,
) {
  return createServiceRunsheetInternal(title, contentChannelTypeId, categoryId, options);
}
