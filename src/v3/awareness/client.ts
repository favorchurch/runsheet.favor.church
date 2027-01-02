import { loadActions } from '@/v3/recovery/loadActions';
import { readAllChanges } from './changeLogPages';
import type { AwarenessClient } from './types';

// Loaded on first use, so importing the workspace does not pull the server modules into a
// bundle or test that never polls. Each action checks access on the server.
const awareness = () => loadActions(() => import('@/server-actions/v3/store/awareness'));
const changeLog = () => loadActions(() => import('@/server-actions/v3/store/changeLog'));

/** The V3 store server actions, bound for the real routes. */
export const awarenessClient: AwarenessClient = {
  getAwareness: async (channelId) => (await awareness()).v3GetChannelAwareness(channelId),
  // Every change since the revision, page by page, so no unseen change is skipped.
  getChanges: async (channelId, sinceRevision, wanted) => {
    const { v3GetChangeLog } = await changeLog();
    return readAllChanges((query) => v3GetChangeLog(channelId, query), { sinceRevision, wanted });
  },
  heartbeat: async (input) => (await awareness()).v3HeartbeatPresence(input),
  poll: async (input) => (await awareness()).v3PollChannel(input),
  markSeen: async (input) => (await awareness()).v3MarkChannelSeen(input),
  leave: async (channelId) => (await awareness()).v3LeavePresence(channelId),
};
