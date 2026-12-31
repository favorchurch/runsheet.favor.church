'use client';

import { useEffect, useState } from 'react';
import type { CachedServicePlan, OfflineIdentity } from '@/v3/offline/types';
import { getDraftDevice, type DraftDevice } from './device/store';
import { offlineKey } from '@/v3/offline/store';
import { keptDraft, unkeep } from './kept';
import type { ReadLegacy } from './legacy';
import { readLostChanges, type LostChanges } from './lost';
import { getDraftTabs } from './tabs';

/**
 * The unsaved changes this person has here for a runsheet they may no longer edit, or null. With edit access the
 * draft itself offers them (useRunsheetDraft).
 */
export function useLostChanges(
  plan: CachedServicePlan & { canEdit: boolean },
  identity: OfflineIdentity | null,
  legacy?: ReadLegacy,
  device: () => Promise<DraftDevice> = getDraftDevice,
): { lost: LostChanges | null; remove: () => Promise<boolean> } {
  const [lost, setLost] = useState<LostChanges | null>(null);
  const { canEdit } = plan;
  useEffect(() => {
    let live = true;
    setLost(null);
    if (canEdit || !identity) return;
    // Not kept to go on with (issue 670): nothing asks about it, and it cannot come back. The device has it.
    const key = offlineKey(identity, plan.channelId);
    const kept = keptDraft(key);
    unkeep(key);
    void Promise.all([device(), kept?.written()])
      .then(([opened]) => readLostChanges(plan, identity, opened, legacy, getDraftTabs()))
      .then((found) => {
        if (live) setLost(found);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [plan, canEdit, identity, legacy, device]);
  const remove = async () => {
    const done = (await lost?.remove()) ?? true;
    if (done) setLost(null);
    return done;
  };
  return { lost: canEdit ? null : lost, remove };
}
