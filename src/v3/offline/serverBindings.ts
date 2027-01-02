'use client';

import { loadActions } from '@/v3/recovery/loadActions';
import { prepareSaveFieldInput } from '@/lib/v3/plan/clientSave';
import type { PlanColumn } from '@/lib/v3/plan/types';
import { addActivity, deleteActivity, duplicateActivity, moveActivity, restoreActivity } from '@/server-actions/v3/plan/activities';
import type { OfflineServer } from './OfflineWorkspace';

/**
 * The V3 plan server actions bound to one runsheet. Each action authorizes the caller on the server;
 * offline changes go through applyOfflineBatch, which checks edit access before it writes anything.
 * Rich text is sanitised in the browser before it leaves, as on the live save path.
 */
export function createServerBindings({
  channelId,
  columns,
  refresh,
}: {
  channelId: number;
  columns: readonly PlanColumn[];
  refresh: () => void;
}): OfflineServer {
  const prepare = (field: string, value: string) =>
    prepareSaveFieldInput({ columns: [...columns] }, { channelId, itemId: 1, field, baseValue: null, value }).value;
  return {
    saveField: async (request) => {
      const { saveField } = await loadActions(() => import('@/server-actions/v3/plan/saveField'));
      return saveField(prepareSaveFieldInput({ columns: [...columns] }, { channelId, ...request }));
    },
    actions: {
      addActivity: (input) => addActivity({ channelId, ...input }),
      moveActivity: (input) => moveActivity({ channelId, ...input }),
      duplicateActivity: (input) => duplicateActivity({ channelId, ...input }),
      deleteActivity: (input) => deleteActivity({ channelId, ...input }),
      restoreActivity: (input) => restoreActivity({ channelId, ...input }),
      applySectionChange: async (input) => {
        const { applySectionChange } = await loadActions(() => import('@/server-actions/v3/plan/applySectionChange'));
        return applySectionChange({ channelId, ...input });
      },
      refresh,
    },
    applyBatch: async (ops) => {
      const { applyOfflineBatch } = await loadActions(() => import('@/server-actions/v3/plan/applyOfflineBatch'));
      return applyOfflineBatch({ channelId, ops });
    },
    loadPlan: async () => {
      const { getServicePlan } = await loadActions(() => import('@/server-actions/v3/plan/getServicePlan'));
      const result = await getServicePlan(channelId);
      return result.success ? result.plan : null;
    },
    prepare,
  };
}
