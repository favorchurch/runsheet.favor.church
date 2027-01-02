import { readCampusClock } from '@/lib/runsheetLiveProgress';
import { prepWindow } from '@/lib/v3/prep/model';
import type {
  ApplyTarget,
  ApplyToTargetInput,
  ApplyToTargetResult,
  ListApplyTargetsResult,
  ReadApplyTargetInput,
  ReadApplyTargetResult,
} from '@/lib/v3/apply/types';
import { loadActions } from '@/v3/recovery/loadActions';
import { phaseWord, servicePhase, serviceSchedule, serviceWindow } from '@/v3/live-edit/lifecycle';

export type TargetPhase = 'Live' | 'Ended' | null;

/** What the line and the sheet ask the server. Fixtures give their own. */
export interface ApplyClient {
  list(sourceChannelId: number): Promise<ListApplyTargetsResult>;
  read(input: ReadApplyTargetInput): Promise<ReadApplyTargetResult>;
  apply(input: ApplyToTargetInput): Promise<ApplyToTargetResult>;
  /** Whether a service is running or over by its campus clock. */
  phase(target: ApplyTarget): Promise<TargetPhase>;
}

/** The real actions, each loaded on first use so a visit that saves nothing never loads them. */
export const serverApplyClient: ApplyClient = {
  list: async (sourceChannelId) => (await loadActions(() => import('@/server-actions/v3/apply/listApplyTargets'))).listApplyTargets(sourceChannelId),
  read: async (input) => (await loadActions(() => import('@/server-actions/v3/apply/readApplyTarget'))).readApplyTarget(input),
  apply: async (input) => (await loadActions(() => import('@/server-actions/v3/apply/applyToTarget'))).applyToTarget(input),
  phase: async (target) => {
    const { getServicePlan } = await loadActions(() => import('@/server-actions/v3/plan/getServicePlan'));
    const result = await getServicePlan(target.channelId);
    if (!result.success) return null;
    const schedule = serviceSchedule(target.name);
    const span = prepWindow(serviceWindow(result.plan.activities, result.plan.serviceStartMinutes), schedule.eventMinutes);
    return phaseWord(servicePhase(schedule.dateKey, span, readCampusClock(new Date(), schedule.timeZone)));
  },
};
