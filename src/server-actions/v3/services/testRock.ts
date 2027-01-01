/** Rock fixtures shared by the T6 server-action tests. */
import { REDIS_KEY_PREFIX } from '@/constants/server';

const nameOf = (key: string): string => {
  if (!key.startsWith(REDIS_KEY_PREFIX)) throw new Error(`fakeRedis: ${key} has no prefix`);
  return key.slice(REDIS_KEY_PREFIX.length);
};

/**
 * An in-memory Redis answering the commands the create lease sends (SET NX PX,
 * GET and the two compare-and-act EVAL scripts). `down` makes every
 * command fail as redisCommand reports it: null. `store` keeps names without this deployment's prefix.
 */
export function fakeRedis() {
  const store = new Map<string, string>();
  const state = { down: false, store };
  const command = async (cmd: Array<string | number>): Promise<unknown> => {
    if (state.down) return null;
    const [name, ...args] = cmd.map(String);
    if (name === 'SET') {
      const key = nameOf(args[0]);
      const value = args[1];
      if (args.includes('NX') && store.has(key)) return null;
      store.set(key, value);
      return 'OK';
    }
    if (name === 'GET') return store.get(nameOf(args[0])) ?? null;
    if (name === 'EVAL') {
      const [script, , fullKey, token] = args;
      const key = nameOf(fullKey);
      if (store.get(key) !== token) return 0;
      if (script.includes("'DEL'")) store.delete(key);
      return 1;
    }
    throw new Error(`fakeRedis: unexpected ${name}`);
  };
  return { state, command };
}
export const CATEGORY_TREE = [
  [50, null], [302, 50], [303, 50], [304, 50], [416, 302],
  [171, null], [305, 171], [306, 171], [307, 171], [483, 305], [481, 305],
  [475, null], [479, 475], [478, 475], [480, 475],
  [470, null], [472, 470], [471, 470], [473, 470],
].map(([Id, ParentCategoryId]) => ({ Id, ParentCategoryId }));

/** Weekly on Sundays from 6 Dec 2026, 9:00 to 10:30. */
export const SUNDAY_9AM = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261206T090000\r\nDTEND:20261206T103000\r\nRRULE:FREQ=WEEKLY;BYDAY=SU\r\nEND:VEVENT\r\nEND:VCALENDAR';
/** Weekly on Saturdays from 5 Dec 2026, 17:00. */
export const SATURDAY_5PM = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261205T170000\r\nDTEND:20261205T183000\r\nRRULE:FREQ=WEEKLY;BYDAY=SA\r\nEND:VEVENT\r\nEND:VCALENDAR';
