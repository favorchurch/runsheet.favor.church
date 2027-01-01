/**
 * What the Songs list costs (issue 669): Rock reads, bytes and seconds for a cold open, a warm open and an open
 * after an unrelated Runsheet save, and the bytes the browser gets for a page, its numbers and a search.
 *
 * It only reads: any request but a GET is refused before it is sent, and the session it makes may not write.
 * It prints counts, never a song, a name or a key. The unrelated save is not made: only the cache purge it
 * causes, here, in memory. Redis is left out, so nothing of the live app's is read or changed.
 *
 * Run from the repo root (ROCK_API_URL and ROCK_API_KEY from .env.local or the environment):
 *   TS_NODE_ESM=false pnpm exec ts-node --transpile-only --compiler-options '{"module":"CommonJS","moduleResolution":"node"}' \
 *     scripts/songs-669/measure.ts [--runs 3] [--find TEXT]
 *
 * The actions are the app's own, run as an editor of every campus, with Next's data cache in memory
 * (nextRequest.ts). The seconds are this machine's to Rock, not a signed-in person's on the live app.
 */
/* eslint-disable @typescript-eslint/no-var-requires -- the app's modules load after the loader and the environment are set */
import { dataCache, inRequest, type DataCache } from './nextRequest';
import { loadEnvConfig } from '@next/env';
import Module from 'module';
import { join } from 'path';
import { gzipSync } from 'zlib';

interface RockRead {
  path: string;
  bytes: number;
}

/** Lets the app's server code load in plain Node: its `@/` paths and `server-only`. */
function loadOutsideNext(): void {
  const src = join(__dirname, '..', '..', 'src');
  const empty = require.resolve('next/dist/compiled/server-only/empty');
  const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
  const resolve = loader._resolveFilename;
  loader._resolveFilename = function (this: unknown, request: string, ...rest: unknown[]) {
    if (request === 'server-only') return empty;
    return resolve.call(this, request.startsWith('@/') ? join(src, request.slice(2)) : request, ...rest);
  };
}

/** Counts every answer of Rock, and refuses anything but a read. */
function countReads(reads: RockRead[]): void {
  const send = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    if (method !== 'GET') throw new Error(`This measurement only reads: ${method} was not sent.`);
    const response = await send(input, init);
    const body = await response.arrayBuffer();
    reads.push({ path: new URL(String(input)).pathname.replace(/^.*\/api/, ''), bytes: body.byteLength });
    return new Response(body.byteLength ? body : null, { status: response.status });
  };
}

const flag = (name: string, otherwise: string) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? (process.argv[at + 1] ?? otherwise) : otherwise;
};

const count = (value: number) => value.toLocaleString('en-US');
const size = (answer: unknown) => {
  const json = Buffer.from(JSON.stringify(answer));
  return `${count(json.byteLength)} bytes (${count(gzipSync(json).byteLength)} gzip)`;
};

async function main(): Promise<void> {
  loadEnvConfig(process.cwd());
  process.env.REDIS_URL = '';
  process.env.ROCK_DEBUG = '';
  loadOutsideNext();
  const reads: RockRead[] = [];
  countReads(reads);

  const { ROCK_API_URL, ROCK_API_KEY } = require('@/constants/server') as typeof import('../../src/constants/server');
  if (!ROCK_API_URL || !ROCK_API_KEY) throw new Error('ROCK_API_URL and ROCK_API_KEY are needed.');
  const { revalidatePath, revalidateTag } = require('next/cache') as typeof import('next/cache');
  const { runAsCaller } = require('@/auth0-hooks/server/callerSession') as typeof import('../../src/auth0-hooks/server/callerSession');
  const { readSongsPage } = require('@/server-actions/v3/songs/readSongsPage') as typeof import('../../src/server-actions/v3/songs/readSongsPage');
  const { readPageUsage } = require('@/server-actions/v3/songs/readSongUsage') as typeof import('../../src/server-actions/v3/songs/readSongUsage');

  const editor = {
    personId: 0,
    personIds: [],
    rolesMap: { editor: ['1'] },
    access: { campusIds: [], runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'], teamRunsheetCampuses: ['ALL'] },
  } as never;

  const act = async <T extends { ok: boolean }>(cache: DataCache, work: () => Promise<T>) => {
    const answer = await inRequest(cache, () => runAsCaller(editor, work));
    if (!answer.ok) throw new Error(`An action did not answer: ${JSON.stringify(answer)}`);
    return answer as Extract<T, { ok: true }>;
  };

  /** What the screen asks when it opens: the first page, then the numbers of its songs. */
  const open = async (cache: DataCache, name: string) => {
    reads.length = 0;
    const started = performance.now();
    const page = await act(cache, () => readSongsPage());
    const listed = performance.now();
    const usage = await act(cache, () => readPageUsage(page.songs.map((song) => song.id)));
    const ended = performance.now();
    const bytes = reads.reduce((sum, read) => sum + read.bytes, 0);
    const seconds = (from: number, to: number) => ((to - from) / 1000).toFixed(2);
    console.log(
      `| ${name} | ${reads.length} | ${count(bytes)} | ${seconds(started, listed)} | ${seconds(started, ended)} |`,
    );
    return { page, usage, each: reads.map((read) => `${read.path} ${count(read.bytes)}`) };
  };

  console.log(`Reading ${new URL(ROCK_API_URL).host}.`);
  const runs = Number(flag('runs', '3')) || 3;
  for (let run = 1; run <= runs; run += 1) {
    const cache = dataCache();
    console.log(`\nRun ${run}\n\n| Open | Rock reads | Bytes from Rock | Seconds to the list | Seconds with its numbers |\n|---|---|---|---|---|`);
    const cold = await open(cache, 'cold');
    await open(cache, 'warm');
    await inRequest(
      cache,
      async () => {
        for (const tag of ['rock:attributevalues', 'rock:all']) revalidateTag(tag);
        revalidatePath('/', 'layout');
      },
      '/services/1',
    );
    await open(cache, 'after an unrelated save');

    reads.length = 0;
    const search = await act(cache, () => readSongsPage({ find: flag('find', 'the') }));
    console.log(`\nCold reads: ${cold.each.join(', ')}`);
    console.log(`To the browser, a page of ${cold.page.songs.length} of ${cold.page.total} songs: ${size(cold.page)}, its numbers ${size(cold.usage)}`);
    console.log(`To the browser, a search with ${search.total} results: ${size(search)}, ${reads.length} Rock reads`);
    console.log(`Cache entries, JSON characters: ${cache.sizes().map(count).join(', ')}`);
  }
}

main().catch((error) => {
  // The message alone: an error of Rock's can carry its answer.
  console.error(error instanceof Error ? error.message.slice(0, 200) : 'The measurement failed.');
  process.exitCode = 1;
});
