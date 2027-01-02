import { REDIS_KEY_PREFIX } from '@/constants/server';

/**
 * A made-up Redis for lock tests: the SET NX, GET, renew and compare-and-delete commands the real lock code sends.
 * `log` takes `lock <key>` and `unlock <key>` as they happen, and tests add their Rock requests to it.
 * Names are kept without this deployment's prefix, and a command that leaves it out is an error.
 */
export const fakeRedis = {
  enabled: true,
  down: false,
  keys: new Map<string, string>(),
  log: [] as string[],
  reset() {
    this.enabled = true;
    this.down = false;
    this.keys.clear();
    this.log.length = 0;
  },
  /** Holds `key` as another request would, until the returned function is called. */
  hold(key: string): () => void {
    this.keys.set(key, 'another request');
    return () => void this.keys.delete(key);
  },
};

const nameOf = (key: string): string => {
  if (!key.startsWith(REDIS_KEY_PREFIX)) throw new Error(`fakeRedis: ${key} has no prefix`);
  return key.slice(REDIS_KEY_PREFIX.length);
};

/** Stands in for '@/server-actions/internal/redisClient'. */
export const fakeRedisClient = {
  isRedisEnabled: () => fakeRedis.enabled,
  redisCommand: async (command: Array<string | number>) => {
    if (fakeRedis.down) return null;
    const [name, first, ...rest] = command.map(String);
    if (name === 'SET') {
      const key = nameOf(first);
      if (fakeRedis.keys.has(key)) return null;
      fakeRedis.keys.set(key, rest[0]);
      fakeRedis.log.push(`lock ${key}`);
      return 'OK';
    }
    if (name === 'GET') return fakeRedis.keys.get(nameOf(first)) ?? null;
    // EVAL <script> 1 <key> <token>: renews or deletes the key only while the token is its own.
    const key = nameOf(rest[1]);
    const token = rest[2];
    if (fakeRedis.keys.get(key) !== token) return 0;
    if (/'del'/i.test(first)) {
      fakeRedis.keys.delete(key);
      fakeRedis.log.push(`unlock ${key}`);
    }
    return 1;
  },
  redisCommandWithAvailability: async (command: Array<string | number>): Promise<{ available: boolean; value: unknown }> => ({
    available: !fakeRedis.down,
    value: await fakeRedisClient.redisCommand(command),
  }),
};
