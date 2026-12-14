'use server';

import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { canUserEditRunsheet } from '@/lib/permissions';
import { isServiceType } from '@/lib/v3/schedule/scheduleCategory';
import { isIsoDate } from '@/lib/v3/schedule/scheduleRule';
import { isCampusCode, CREATE_SERVICE_ERRORS } from '@/lib/v3/services/createServiceInput';
import { creatableServiceTypes } from '@/lib/v3/services/servicePermissions';
import type { BatchOptions } from '@/lib/v3/batch/batchPlan';
import { BATCH_ERRORS } from '@/lib/v3/batch/batchInput';
import { loadBatchOptions } from './batchSource';

export type GetBatchOptionsResult = { ok: true; options: BatchOptions } | { ok: false; error: string };

/**
 * The New service sheet's "Create for" options for a chosen Rock schedule
 * and date. Only an existing schedule has options; a new schedule and
 * Duplicate never call this.
 */
export async function getBatchOptions(input: {
  campus: string;
  type: string;
  date: string;
  scheduleId: number;
}): Promise<GetBatchOptionsResult> {
  const { campus, type, date, scheduleId } = input ?? ({} as typeof input);
  if (!isCampusCode(campus) || !isServiceType(type) || !isIsoDate(date) || !Number.isSafeInteger(scheduleId) || scheduleId <= 0) {
    return { ok: false, error: BATCH_ERRORS.choose };
  }
  try {
    const session = await getRockSession();
    if (!canUserEditRunsheet(session) || !creatableServiceTypes(session, campus).includes(type)) {
      return { ok: false, error: CREATE_SERVICE_ERRORS.type };
    }
    return { ok: true, options: await loadBatchOptions(campus, type, date, scheduleId) };
  } catch (error) {
    console.error('[v3/batch] batch options failed', error instanceof Error ? error.message : error);
    return { ok: false, error: BATCH_ERRORS.rockUnavailable };
  }
}
