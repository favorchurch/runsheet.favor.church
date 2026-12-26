import type { ApplyOfflineBatchResult, OfflineOp, ServicePlan } from '@/lib/v3/plan/types';
import { fixtureActions } from '@/v3/workspace/fixtures/data';
import type { OfflineServer } from '../OfflineWorkspace';

/** Fixture data for the offline renders (M24). All names are fictional. */

export const FIXTURE_IDENTITY = { personId: 4021, campus: 'MNL' };

const HISTORY = { recorded: false, reason: 'unconfigured' } as const;

export type FixtureServerMode = 'ok' | 'access' | 'offline';

/** In-memory server: every write succeeds, or the gate refuses them all, or the network is gone. */
export function fixtureServer(plan: ServicePlan, mode: FixtureServerMode = 'ok'): OfflineServer {
  const applyBatch = (ops: OfflineOp[]): Promise<ApplyOfflineBatchResult> => {
    if (mode === 'offline') return Promise.reject(new Error('Network unavailable'));
    if (mode === 'access') {
      const refused = {
        status: 'failed' as const,
        reason: 'unauthorized' as const,
        error: 'You do not have permission to edit this runsheet.',
      };
      return Promise.resolve({
        success: false,
        error: refused.error,
        results: ops.map((op) => ({ opId: op.opId, result: refused })),
      });
    }
    return Promise.resolve({
      success: true,
      results: ops.map((op) => ({
        opId: op.opId,
        result: { status: 'saved' as const, itemId: 1, history: HISTORY },
      })),
    });
  };
  return {
    saveField: (request) =>
      Promise.resolve({
        status: 'saved',
        itemId: request.itemId,
        field: request.field,
        value: request.value,
        history: HISTORY,
      }),
    actions: fixtureActions(plan),
    applyBatch,
    loadPlan: () => Promise.resolve(plan),
  };
}
