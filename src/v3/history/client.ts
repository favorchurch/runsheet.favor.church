import type { HistoryClient } from './types';

/** The most changes the store returns in one read. */
const HISTORY_LIMIT = 500;

// Loaded on first use (when history opens), so the workspace import stays free of server modules.
const changeLog = () => import('@/server-actions/v3/store/changeLog');
const plan = () => import('@/server-actions/v3/plan/saveField');

/** The server actions behind version history on the real route. Each checks access on the server. */
export const historyClient: HistoryClient = {
  listChanges: async (channelId) => (await changeLog()).v3GetChangeLog(channelId, { limit: HISTORY_LIMIT }),
  saveField: async (input) => (await plan()).saveField(input),
};
