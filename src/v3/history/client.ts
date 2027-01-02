import { loadActions } from '@/v3/recovery/loadActions';
import { readAllChanges } from '@/v3/awareness/changeLogPages';
import type { HistoryClient } from './types';

// Loaded on first use (when history opens), so the workspace import stays free of server modules.
const changeLog = () => loadActions(() => import('@/server-actions/v3/store/changeLog'));
const plan = () => loadActions(() => import('@/server-actions/v3/plan/saveField'));
const appliedDeletes = () => loadActions(() => import('@/server-actions/v3/store/restoreAppliedDeletes'));

/** The server actions behind version history on the real route. Each checks access on the server. */
export const historyClient: HistoryClient = {
  // Every saved change, page by page, so older versions stay listed and restorable.
  listChanges: async (channelId) => {
    const { v3GetChangeLog } = await changeLog();
    return readAllChanges((query) => v3GetChangeLog(channelId, query));
  },
  saveField: async (input) => (await plan()).saveField(input),
  previewAppliedDeletes: async (channelId, revision) => (await appliedDeletes()).previewAppliedDeletes({ channelId, revision }),
  restoreAppliedDeletes: async (channelId, revision) => (await appliedDeletes()).restoreAppliedDeletes({ channelId, revision }),
};
