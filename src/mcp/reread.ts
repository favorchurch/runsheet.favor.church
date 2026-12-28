import 'server-only';

import { rockGet } from '@/server-actions/internal/rockFetch';

export type RereadPath =
  | '/ContentChannels'
  | '/ContentChannelItems'
  | '/Attendances'
  | '/AttendanceOccurrences'
  | '/People';

export interface RereadOptions {
  select?: string;
  loadAttributes?: 'simple';
}

function assertPositiveWholeId(id: number): void {
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
    throw new RangeError('Record id must be a positive whole number.');
  }
}

function normalizeSelect(select?: string): string | undefined {
  const fields = (select ?? '')
    .split(',')
    .map((field) => field.trim())
    .filter(Boolean);
  if (fields.length === 0) return undefined;
  if (!fields.some((field) => field.toLowerCase() === 'id')) fields.unshift('Id');
  return fields.join(',');
}

/**
 * Reads one Rock record fresh through its list endpoint with `$filter=Id eq <id>`, never a single-item path such as
 * `/ContentChannelItems/{id}`. Returns `null` when the record does not exist; throws when the id is invalid or the read fails.
 */
export async function rereadRecord<T extends { Id?: number } = Record<string, unknown>>(
  path: RereadPath,
  id: number,
  options: RereadOptions = {},
): Promise<T | null> {
  assertPositiveWholeId(id);
  const select = normalizeSelect(options.select);
  const rows = await rockGet(
    path,
    {
      $filter: `Id eq ${id}`,
      $top: 1,
      ...(select ? { $select: select } : {}),
      ...(options.loadAttributes ? { loadAttributes: options.loadAttributes } : {}),
    },
    true,
  );
  if (rows === null || rows === undefined) return null;
  if (!Array.isArray(rows)) {
    throw new Error(`Unexpected Rock response for ${path}.`);
  }
  const match = rows[0] as T | undefined;
  return match && Number(match.Id) === id ? match : null;
}

export const rereadContentChannel = <T extends { Id?: number } = Record<string, unknown>>(
  channelId: number,
  options?: Pick<RereadOptions, 'select'>,
): Promise<T | null> => rereadRecord<T>('/ContentChannels', channelId, options);

export const rereadContentChannelItem = <T extends { Id?: number } = Record<string, unknown>>(
  itemId: number,
  options?: RereadOptions,
): Promise<T | null> => rereadRecord<T>('/ContentChannelItems', itemId, options);

export const rereadAttendance = <T extends { Id?: number } = Record<string, unknown>>(
  attendanceId: number,
  options?: Pick<RereadOptions, 'select'>,
): Promise<T | null> => rereadRecord<T>('/Attendances', attendanceId, options);

export const rereadAttendanceOccurrence = <T extends { Id?: number } = Record<string, unknown>>(
  occurrenceId: number,
  options?: Pick<RereadOptions, 'select'>,
): Promise<T | null> => rereadRecord<T>('/AttendanceOccurrences', occurrenceId, options);

export const rereadPerson = <T extends { Id?: number } = Record<string, unknown>>(
  personId: number,
  options?: Pick<RereadOptions, 'select'>,
): Promise<T | null> => rereadRecord<T>('/People', personId, options);
