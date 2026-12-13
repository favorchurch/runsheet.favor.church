import type { AwarenessClient } from './types';

/** Newest changes one poll reads; older ones beyond this are summarised by the newest. */
const POLL_LIMIT = 200;

// Loaded on first use, so importing the workspace does not pull the server modules into a
// bundle or test that never polls. Each action checks access on the server.
const awareness = () => import('@/server-actions/v3/store/awareness');
const changeLog = () => import('@/server-actions/v3/store/changeLog');

/** The V3 store server actions, bound for the real routes. */
export const awarenessClient: AwarenessClient = {
  getAwareness: async (channelId) => (await awareness()).v3GetChannelAwareness(channelId),
  getChanges: async (channelId, sinceRevision) =>
    (await changeLog()).v3GetChangeLog(channelId, { sinceRevision, limit: POLL_LIMIT }),
  heartbeat: async (input) => (await awareness()).v3HeartbeatPresence(input),
  markSeen: async (input) => (await awareness()).v3MarkChannelSeen(input),
  leave: async (channelId) => (await awareness()).v3LeavePresence(channelId),
};
