/** Redis at its worst: silent, slow to connect, gone. Against real sockets, and a real redis-server where one is needed. */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import net, { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { keepingClients, redisSuite } from '@/mcp/testRedis';

jest.mock('redis', () => keepingClients(jest.requireActual<typeof import('redis')>('redis')));

const LIMIT_MS = 300;
const open: Array<{ server: Server; sockets: Set<Socket> }> = [];

/** A server of the Redis protocol, as far as the client's handshake needs it. `answer` is undefined for silence. */
async function fakeServer(answer: (name: string) => string | undefined): Promise<string> {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
    socket.on('data', (chunk) => {
      for (const command of String(chunk).split(/(?=\*\d+\r\n)/)) {
        const reply = answer(command.split('\r\n')[2]?.toUpperCase() ?? '');
        if (reply !== undefined) socket.write(reply);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  open.push({ server, sockets });
  return `redis://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function closeAll(): Promise<void> {
  for (const { server, sockets } of open.splice(0)) {
    const closed = new Promise((resolve) => server.close(resolve));
    sockets.forEach((socket) => socket.destroy());
    await closed;
  }
}

async function load(url: string, limitMs = LIMIT_MS): Promise<typeof import('./redisClient')> {
  process.env.REDIS_URL = url;
  process.env.REDIS_TIMEOUT_MS = String(limitMs);
  jest.resetModules();
  return import('./redisClient');
}

/** The client, connected: a busy machine can need longer for that than one command may wait. */
async function connected(url: string): Promise<typeof import('./redisClient')> {
  const loaded = await load(url);
  while ((await loaded.redisCommand(['PING'])) === null) await new Promise((resolve) => setTimeout(resolve, 20));
  return loaded;
}

const timed = async <T>(work: Promise<T>): Promise<{ value: T | 'never'; ms: number }> => {
  const from = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const value = await Promise.race([work, new Promise<'never'>((resolve) => { timer = setTimeout(() => resolve('never'), 3000); })]);
  clearTimeout(timer);
  return { value, ms: Date.now() - from };
};

describe('redisCommand', () => {
  const before = { url: process.env.REDIS_URL, limit: process.env.REDIS_TIMEOUT_MS };
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    if (before.url === undefined) delete process.env.REDIS_URL; else process.env.REDIS_URL = before.url;
    if (before.limit === undefined) delete process.env.REDIS_TIMEOUT_MS; else process.env.REDIS_TIMEOUT_MS = before.limit;
    await closeAll();
  });

  it('gives up on a Redis that is connected and silent, and makes only the first command wait', async () => {
    const { redisCommand } = await connected(await fakeServer((name) => (name === 'GET' ? undefined : '+OK\r\n')));
    const first = await timed(redisCommand(['GET', 'a']));
    expect(first.value).toBeNull();
    expect(first.ms).toBeLessThan(LIMIT_MS * 4);
    const more = await timed(Promise.all(Array.from({ length: 50 }, (_, i) => redisCommand(['GET', String(i)]))));
    expect(more.value).not.toBe('never');
    expect(more.ms).toBeLessThan(LIMIT_MS);
  });

  it('gives up on a Redis that never finishes its handshake', async () => {
    const { redisCommand } = await load(await fakeServer(() => undefined));
    const first = await timed(redisCommand(['GET', 'a']));
    expect(first.value).toBeNull();
    expect(first.ms).toBeLessThan(LIMIT_MS * 4);
    expect((await timed(redisCommand(['GET', 'b']))).ms).toBeLessThan(LIMIT_MS);
  });

  it('does not take an answer of the next handshake for a claim given as the connection drops', async () => {
    const made: Socket[] = [];
    const create = net.createConnection;
    jest.spyOn(net, 'createConnection').mockImplementation(((...args: Parameters<typeof create>) => {
      const socket = create(...args);
      made.push(socket);
      return socket;
    }) as typeof create);
    const claims: string[] = [];
    const { redisCommand } = await connected(await fakeServer((name) => { if (name === 'SET') claims.push(name); return '+OK\r\n'; }));
    const claim = new Promise((resolve) => {
      made[0].prependOnceListener('close', () => resolve(redisCommand(['SET', 'a-lock', 'mine', 'NX'])));
    });
    open[0].sockets.forEach((socket) => socket.destroy());
    expect(await claim).toBeNull();
    expect(claims).toEqual([]);
  });

  it('never logs the address', async () => {
    const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const warnings = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { redisCommand } = await load('redis://someone:a-password@127.0.0.1:1');
    expect(await redisCommand(['GET', 'a'])).toBeNull();
    expect(errors).toHaveBeenCalled();
    expect(JSON.stringify([errors.mock.calls, warnings.mock.calls])).not.toMatch(/a-password|127\.0\.0\.1/);
  });
});

/** In front of the real Redis: its connections can be cut, and its answers held back. */
async function proxy(): Promise<{ url: string; cut(): void; hold(): void; pass(): void; release(): void; swallow(): void; down(yes: boolean): void; connections(): number }> {
  const target = new URL(process.env.TEST_REDIS_URL!);
  const sockets = new Set<Socket>();
  const answers = new Set<Socket>();
  let held = false;
  let refuse = false;
  const swallowed = new Set<Socket>();
  const server = createServer((near) => {
    if (refuse) { near.destroy(); return; }
    const far = connect(Number(target.port), target.hostname);
    sockets.add(near);
    answers.add(far);
    for (const socket of [near, far]) socket.on('error', () => undefined);
    near.on('data', (data) => { if (!swallowed.has(near)) far.write(data); });
    far.on('data', (data) => void near.write(data));
    if (held) far.pause();
    near.on('close', () => { far.destroy(); sockets.delete(near); });
    far.on('close', () => { near.destroy(); answers.delete(far); });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  open.push({ server, sockets });
  return {
    url: `redis://127.0.0.1:${(server.address() as AddressInfo).port}`,
    cut: () => sockets.forEach((socket) => socket.destroy()),
    hold: () => { held = true; answers.forEach((socket) => socket.pause()); },
    pass: () => { held = false; answers.forEach((socket) => socket.resume()); },
    /** What comes in on the connections there are never reaches Redis. */
    swallow: () => sockets.forEach((socket) => swallowed.add(socket)),
    /** Cuts every connection, and each new one until told otherwise. */
    down: (yes) => { refuse = yes; if (yes) sockets.forEach((socket) => socket.destroy()); },
    /** New connections pass, and the ones there stay held. */
    release: () => { held = false; },
    connections: () => sockets.size,
  };
}

const until = async (check: () => Promise<boolean> | boolean, ms = 8000): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 20))) if (await check()) return true;
  return false;
};

/** Asks Redis itself, past the client under test. */
async function kept(name: string): Promise<string | null> {
  const direct = jest.requireActual<typeof import('redis')>('redis').createClient({ url: process.env.TEST_REDIS_URL });
  await direct.connect();
  const value = await direct.get(name);
  direct.destroy();
  return value;
}

redisSuite('locks while Redis fails', () => {
  const RELEASE = "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end";
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await closeAll();
  });

  it('frees a cell whose release was given while the connection was gone', async () => {
    const way = await proxy();
    const { redisCommand } = await connected(way.url);
    const { acquireFieldLock } = await import('@/lib/v3/fieldLock');
    const { REDIS_KEY_PREFIX } = await import('@/constants/server');
    const key = `${REDIS_KEY_PREFIX}runsheet:v3:field:1:1:x`;
    const release = await acquireFieldLock(1, 1, 'x');
    expect(await kept(key)).not.toBeNull();
    way.down(true);
    expect(await until(async () => (await redisCommand(['PING'])) === null)).toBe(true);
    await release!();
    expect(await kept(key)).not.toBeNull();
    way.down(false);
    expect(await until(async () => (await kept(key)) === null)).toBe(true);
  });

  it('sends a release that a silent connection swallowed on the one that replaces it', async () => {
    const way = await proxy();
    const { redisCommand } = await connected(way.url);
    expect(await redisCommand(['SET', 'swallowed', 'mine'])).toBe('OK');
    expect(await redisCommand(['SET', 'swallowed-first', 'mine'])).toBe('OK');
    way.swallow();
    expect(await redisCommand(['EVAL', RELEASE, 1, 'swallowed-first', 'mine'], { mustArrive: true })).toBeNull();
    expect(await redisCommand(['EVAL', RELEASE, 1, 'swallowed', 'mine'], { mustArrive: true })).toBeNull();
    expect(await kept('swallowed')).toBe('mine');
    way.release();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 6000);
    await redisCommand(['GET', 'a']);
    clock.mockRestore();
    expect(await until(async () => (await kept('swallowed')) === null && (await kept('swallowed-first')) === null)).toBe(true);
  });

  it('gives back a claim whose answer was lost with the connection', async () => {
    const way = await proxy();
    const { redisCommand } = await connected(way.url);
    expect(await redisCommand(['PING'])).toBe('PONG');
    way.hold();
    const claim = redisCommand(['SET', 'cut-claim', 'mine', 'NX', 'EX', 60], { timeoutMs: 5000, undo: ['EVAL', RELEASE, 1, 'cut-claim', 'mine'] });
    expect(await until(async () => (await kept('cut-claim')) === 'mine')).toBe(true);
    way.cut();
    way.pass();
    expect(await claim).toBeNull();
    expect(await until(async () => (await kept('cut-claim')) === null)).toBe(true);
  });

  it('gives back a claim that got no answer in time, sends a release meanwhile, and works again after', async () => {
    const way = await proxy();
    const { redisCommand } = await connected(way.url);
    expect(await redisCommand(['SET', 'held', 'mine'])).toBe('OK');
    way.hold();
    expect(await redisCommand(['SET', 'late-claim', 'mine', 'NX', 'EX', 60], { undo: ['EVAL', RELEASE, 1, 'late-claim', 'mine'] })).toBeNull();
    expect(await redisCommand(['SET', 'skipped', '1'])).toBeNull();
    expect(await redisCommand(['EVAL', RELEASE, 1, 'held', 'mine'], { mustArrive: true })).toBeNull();
    expect(await until(async () => (await kept('late-claim')) === null && (await kept('held')) === null)).toBe(true);
    expect(await kept('skipped')).toBeNull();
    way.pass();
    expect(await until(async () => (await redisCommand(['PING'])) === 'PONG')).toBe(true);
  });

  it('replaces a connection that stays silent', async () => {
    const way = await proxy();
    const { redisCommand } = await connected(way.url);
    expect(await redisCommand(['PING'])).toBe('PONG');
    way.hold();
    expect(await redisCommand(['GET', 'a'])).toBeNull();
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now + 6000);
    // The old connection stays held: only a new one can answer.
    const old = way.connections();
    expect(old).toBe(1);
    way.release();
    expect(await redisCommand(['GET', 'a'])).toBeNull();
    clock.mockRestore();
    expect(await until(async () => (await redisCommand(['PING'])) === 'PONG')).toBe(true);
    expect(await until(() => way.connections() === 1)).toBe(true);
  });
});

redisSuite('locks with a Redis that answers', () => {
  it('holds a second claim off, and is free again after the release', async () => {
    const { redisCommand } = await load(process.env.TEST_REDIS_URL!, 10_000);
    const { claimLease } = await import('@/server-actions/v3/services/createLease');
    const first = await claimLease('a-lock');
    expect(first.status).toBe('held');
    expect((await claimLease('a-lock')).status).toBe('busy');
    if (first.status === 'held') await first.lease.release();
    const { REDIS_KEY_PREFIX } = await import('@/constants/server');
    expect(await redisCommand(['GET', `${REDIS_KEY_PREFIX}a-lock`])).toBeNull();
  });
});

redisSuite('redisCommand with a Redis that answers', () => {
  it('has its first command of a new process answered, not dropped while it connects', async () => {
    const { redisCommand } = await load(process.env.TEST_REDIS_URL!, 10_000);
    expect(await redisCommand(['SET', 'first', '1', 'NX', 'EX', 60])).toBe('OK');
    expect(await redisCommand(['GET', 'first'])).toBe('1');
  });
});
