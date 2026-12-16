import type { V3ChangeLogEntry, V3PresenceEntry } from '@/lib/v3/store/types';
import { ACT } from '@/v3/workspace/fixtures/data';
import type { AwarenessClient } from '../types';

/** Fictional people for the change awareness renders. */
export const PEOPLE = {
  mara: { personId: 101, displayName: 'Mara Santos' },
  paolo: { personId: 102, displayName: 'Paolo Reyes' },
  hannah: { personId: 103, displayName: 'Hannah Lim' },
} as const;

const CHANNEL = 2291;

function entry(
  revision: number,
  who: (typeof PEOPLE)[keyof typeof PEOPLE],
  minutesAgo: number,
  itemId: number | null,
  fieldKey: string,
  summary: string,
  nowMs: number,
): V3ChangeLogEntry {
  return {
    id: revision * 10,
    channelId: CHANNEL,
    revision,
    entryIndex: 0,
    actorPersonId: who.personId,
    actorDisplayName: who.displayName,
    changedAt: new Date(nowMs - minutesAgo * 60_000).toISOString(),
    itemId,
    fieldKey,
    beforeValue: null,
    afterValue: null,
    summary,
  };
}

function presence(who: (typeof PEOPLE)[keyof typeof PEOPLE], editingItemId: number | null, nowMs: number): V3PresenceEntry {
  return {
    channelId: CHANNEL,
    ...who,
    mode: editingItemId === null ? 'viewing' : 'editing',
    editingItemId,
    lastHeartbeatAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + 45_000).toISOString(),
  };
}

/**
 * D14 "Remote change arrives": Mara has the service open with three unseen changes; on the first
 * poll Paolo's MC2 change lands. Paolo is viewing and Hannah is editing Slow Songs. In memory only.
 */
export function d14Client(nowMs: number, landingEntry?: V3ChangeLogEntry): AwarenessClient {
  const earlier = [
    entry(10, PEOPLE.paolo, 12, ACT.ministry, 'DESCRIPTION', 'Prayer team to the front', nowMs),
    entry(9, PEOPLE.paolo, 12, ACT.sermon, 'DURATION', 'Duration 42 min to 45 min', nowMs),
    entry(8, PEOPLE.hannah, 41, ACT.slowSongs, 'MAININSTRUMENT', 'Replaced "Still Waters" with "Even Here", key C', nowMs),
  ];
  const landing = landingEntry ?? entry(11, PEOPLE.paolo, 0, ACT.mc2, 'DESCRIPTION', 'Detail updated', nowMs);
  const active = [presence(PEOPLE.mara, null, nowMs), presence(PEOPLE.paolo, null, nowMs), presence(PEOPLE.hannah, ACT.slowSongs, nowMs)];
  const ok = { success: true, available: true } as const;
  let reads = 0;
  return {
    heartbeat: async () => ({ ...ok, entry: active[0], activeUsers: active }),
    getAwareness: async () => ({
      ...ok,
      awareness: {
        channelId: CHANNEL,
        currentRevision: 10,
        activeUsers: active,
        seenMarker: { channelId: CHANNEL, ...PEOPLE.mara, lastSeenRevision: 7, seenAt: new Date(nowMs - 3_600_000).toISOString() },
        seenMarkers: [],
        hasUnseenChanges: true,
      },
    }),
    // The first read (opening the service) predates Paolo's save; every later poll sees it.
    getChanges: async (_channelId, since) => {
      reads += 1;
      const log = reads === 1 ? earlier : [landing, ...earlier];
      return { ...ok, currentRevision: reads === 1 ? 10 : 11, entries: log.filter((e) => e.revision > since) };
    },
    markSeen: async ({ revision }) => ({
      ...ok,
      seenMarker: { channelId: CHANNEL, ...PEOPLE.mara, lastSeenRevision: revision, seenAt: new Date().toISOString() },
    }),
    leave: async () => ({ ...ok, entry: null }),
  };
}

/** MG-15 and MG-16: the change that lands is Hannah moving Just A Minute before MC2. */
export function remoteMoveClient(nowMs: number): AwarenessClient {
  return d14Client(nowMs, entry(11, PEOPLE.hannah, 0, ACT.justAMinute, 'ORDER', 'Moved before MC2', nowMs));
}
