/** A real redis-server for the tests, started on a free loopback port and stopped afterwards. */
import { afterAll, beforeAll, describe, it, jest } from '@jest/globals';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

const installed = (): boolean => spawnSync('redis-server', ['--version']).status === 0;

/** A port nothing is listening on. */
export const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

export async function startRedis(): Promise<{ url: string; stop(): Promise<void> }> {
  const port = await freePort();
  const dir = mkdtempSync(path.join(tmpdir(), 'runsheet-redis-'));
  const server = spawn('redis-server', ['--bind', '127.0.0.1', '--port', String(port), '--save', '', '--appendonly', 'no', '--dir', dir], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const exited = new Promise<void>((resolve) => server.once('exit', () => resolve()));
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.once('exit', (code) => reject(new Error(`redis-server ended with ${code}`)));
    server.stdout.on('data', (chunk: Buffer) => {
      if (String(chunk).includes('Ready to accept connections')) resolve();
    });
  });
  return {
    url: `redis://127.0.0.1:${port}`,
    async stop() {
      server.kill('SIGKILL');
      await exited;
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Empties the Redis of a running suite, so that a test does not start with the message counts of the ones before it. */
export async function emptyRedis(): Promise<void> {
  // The real module: a client made through the kept one would be closed a second time at the end.
  const client = jest.requireActual<typeof import('redis')>('redis').createClient({ url: process.env.TEST_REDIS_URL });
  await client.connect();
  await client.flushDb();
  client.destroy();
}

type Client = { isOpen: boolean; destroy(): void };
const clients: Client[] = [];

/** The `redis` module with every client it makes kept, so that the test can close them and Jest can end. */
export function keepingClients<M extends { createClient: (...args: never[]) => unknown }>(redis: M) {
  return {
    ...redis,
    createClient: (...args: never[]) => {
      const client = redis.createClient(...args) as Client;
      clients.push(client);
      return client;
    },
  };
}

/**
 * A suite that needs Redis. Its URL is in `TEST_REDIS_URL` while it runs. Without the program the suite is skipped,
 * and with `APP_MCP_REQUIRE_REDIS=1` it fails instead.
 */
export function redisSuite(title: string, body: (stop: () => Promise<void>) => void): void {
  if (!installed()) {
    if (process.env.APP_MCP_REQUIRE_REDIS === '1') {
      describe(title, () => {
        it('needs redis-server', () => {
          throw new Error('redis-server is not installed');
        });
      });
      return;
    }
    process.stdout.write(`SKIPPED ${title}: redis-server is not installed\n`);
    describe.skip(title, () => body(async () => undefined));
    return;
  }
  describe(title, () => {
    let server: Awaited<ReturnType<typeof startRedis>> | undefined;
    const stop = async () => {
      await server?.stop();
      server = undefined;
    };
    beforeAll(async () => {
      server = await startRedis();
      process.env.TEST_REDIS_URL = server.url;
    });
    afterAll(async () => {
      for (const client of clients.splice(0)) if (client.isOpen) client.destroy();
      delete process.env.TEST_REDIS_URL;
      await stop();
    });
    body(stop);
  });
}
