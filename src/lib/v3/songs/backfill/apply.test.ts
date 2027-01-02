/* eslint-disable @typescript-eslint/no-var-requires -- modules load after the fake's environment is set */
/**
 * The song backfill's write run against a fake Rock and a fake version store: the app's own access
 * resolver, edit check and Save, from the dry run's list to the read back. No request leaves the process.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { execFile } from 'child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { runSongBackfillCli, type BackfillDeps } from './cli';
import { sealList } from './list';

const { createFakeRock, KEY } = require('../../../../../tests/song-key-backfill/fakeRock.cjs');

// Stands in for the Redis client, so that a test with a REDIS_URL reaches no Redis.
const mockRedis = { downUntil: 0 };
jest.mock('redis', () => {
  const held = new Map<string, string>();
  const refused = () => new Error('connect ECONNREFUSED redis.secret.example:6379');
  return {
    createClient: () => {
      let onError: (error: Error) => void = () => undefined;
      return {
        get isReady() {
          return Date.now() >= mockRedis.downUntil;
        },
        on: (_event: string, handler: (error: Error) => void) => void (onError = handler),
        connect: async () => {
          if (Date.now() >= mockRedis.downUntil) return;
          onError(refused());
          throw refused();
        },
        sendCommand: async ([command, key, value, ...rest]: string[]) => {
          if (command === 'GET') return held.get(key) ?? null;
          // The release script deletes the lock it is given.
          if (command === 'EVAL') {
            if (key.includes("'del'")) held.delete(rest[0]);
            return 1;
          }
          if (command !== 'SET') return 'OK';
          if (held.has(key)) return null;
          held.set(key, value);
          return 'OK';
        },
      };
    },
  };
});

const AUTHOR = 'Song key update';
const originalEnv = { ...process.env };
const originalFetch = global.fetch;
let logged: string[];

beforeEach(() => {
  mockRedis.downUntil = 0;
  logged = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    jest.spyOn(console, level).mockImplementation((...args: unknown[]) => void logged.push(args.map(String).join(' ')));
  }
});

afterEach(() => {
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

function harness(options?: { bne?: boolean; prod?: boolean; redis?: string }) {
  // The app's modules read the environment as they load, so each run loads them again.
  jest.resetModules();
  const rock = createFakeRock(options);
  // tests/setup.ts names its own Rock here, which the script would refuse.
  delete process.env.NEXT_PUBLIC_ROCK_API_URL;
  Object.assign(process.env, rock.env, { REDIS_URL: options?.redis ?? '' });
  if (options?.prod) Object.assign(process.env, { VERCEL_ENV: 'production', RUNSHEET_V3_STORE_TABLE_PREFIX: 'runsheet_v3_' });
  const env = options?.prod ? 'prod' : 'preview';
  global.fetch = rock.fetch;
  const files = new Map<string, string>();
  const output: string[] = [];
  let tick = 0;
  const deps: BackfillDeps = {
    env: process.env,
    fetch: (url, init) => rock.fetch(url, init),
    now: () => new Date(Date.UTC(2026, 11, 31, 8, 0, tick++)),
    log: (line) => output.push(line),
    writeFile: async (path, content) => {
      if (files.has(path)) throw new Error(`${path} exists`);
      files.set(path, content);
    },
    readFile: async (path) => {
      const content = files.get(path);
      if (content === undefined) throw new Error(`no file ${path}`);
      return content;
    },
    defaultBackupDir: '/out',
    // Loaded here, after the environment is set, as the script does.
    app: () => require('./app').createBackfillApp(),
  };
  const run = (...argv: string[]) => runSongBackfillCli(['--env', env, ...argv], deps);
  const latest = (pattern: RegExp) => Array.from(files.keys()).filter((path) => pattern.test(path)).pop()!;
  return {
    rock,
    files,
    output,
    deps,
    run,
    /** The dry run, and the list file it saved. */
    async dryRun(...argv: string[]) {
      expect(await run(...argv)).toBe(0);
      return latest(/song-key-backfill-(preview|prod)-.*\.json$/);
    },
    apply: (list: string, ...argv: string[]) => run('--apply', '--list', list, ...argv),
    report: () => JSON.parse(files.get(latest(/-apply-preview-.*\.json$/))!),
    states: () => Object.fromEntries(JSON.parse(files.get(latest(/-apply-preview-.*\.json$/))!).services.map((s: any) => [s.channelId, s.state])),
    /** Edits the list and seals it again, as no edit by hand would. */
    reseal(path: string, change: (list: any) => void) {
      const { seal: _seal, ...list } = JSON.parse(files.get(path)!);
      change(list);
      files.set(path, JSON.stringify(sealList(list)));
    },
    said: () => output.join('\n'),
  };
}

const versionChannels = (rock: any) => rock.state.versions.map((v: any) => v.p_channel_id);
const writtenRows = (rock: any) => rock.state.writes.map((w: any) => w.body?.EntityId ?? w.path);

describe('backfill preconditions', () => {
  it('refuses a missing field before backup or writes, including a song-only list', async () => {
    const t = harness();
    const path = await t.dryRun();
    const list = JSON.parse(t.files.get(path)!);
    list.runsheets = list.runsheets.filter((s: any) => s.fields.some((f: any) => f.field === 'SONGITEMID')).slice(0, 1);
    list.runsheets[0].fields = list.runsheets[0].fields.filter((f: any) => f.field === 'SONGITEMID');
    delete list.seal;
    t.files.set(path, JSON.stringify(sealList(list)));
    t.rock.state.intercept = (method: string, request: string) => method === 'GET' && request === '/Attributes' ? new Response('[]') : undefined;
    expect(await t.apply(path)).toBe(2);
    expect(Array.from(t.files.keys()).some((name) => name.includes('-backup-'))).toBe(false);
    expect(t.rock.state.writes).toHaveLength(0);
  });
  it('sends the intended song with every key, including linked songs', async () => {
    const t = harness();
    const path = await t.dryRun();
    const original = t.deps.app;
    const sent: Array<{ field: string; songItemId?: number | null }> = [];
    t.deps.app = () => {
      const app = original();
      return { ...app, signIn: async () => {
        const runner = await app.signIn();
        if (typeof runner === 'string') return runner;
        return { ...runner, save: async (input, isPast) => { sent.push(...input.fields); return runner.save(input, isPast); } };
      } };
    };
    expect(await t.apply(path)).toBe(0);
    expect(sent.filter((f) => f.field === 'SONGKEYS').map((f) => f.songItemId)).toEqual(expect.arrayContaining([901, 902]));
    expect(sent.filter((f) => f.field === 'SONGKEYS').every((f) => f.songItemId)).toBe(true);
  });
  it('checks the field even when the list has no changes', async () => {
    const t = harness();
    const path = await t.dryRun();
    const list = JSON.parse(t.files.get(path)!);
    delete list.seal;
    list.runsheets = [];
    t.files.set(path, JSON.stringify(sealList(list)));
    t.rock.state.intercept = (method: string, request: string) => method === 'GET' && request === '/Attributes' ? new Response('[]') : undefined;
    expect(await t.apply(path)).toBe(2);
    expect(t.rock.state.writes).toHaveLength(0);
  });
  it('leaves later services when the date passes during the run', async () => {
    const t = harness();
    const path = await t.dryRun();
    const original = t.deps.app;
    let saved = false;
    let saveCalls = 0;
    t.deps.now = () => new Date(saved ? '2027-01-04T01:00:00Z' : '2026-12-31T08:00:00Z');
    t.deps.app = () => {
      const app = original();
      return { ...app, signIn: async () => {
        const runner = await app.signIn();
        if (typeof runner === 'string') return runner;
        return { ...runner, save: async (input, isPast) => { saveCalls++; const result = await runner.save(input, isPast); saved = true; return result; } };
      } };
    };
    expect(await t.apply(path)).not.toBe(0);
    expect(t.report().services.filter((s: { state: string }) => s.state === 'left')).toHaveLength(2);
    expect(saveCalls).toBe(1);
    expect(t.rock.state.items.get(201).values.get('SONGKEYS')).toBeUndefined();
    expect(t.rock.state.items.get(301).values.get('SONGKEYS')).toBeUndefined();
  });
  it('leaves a service if its date passes while reading it before Save', async () => {
    const t = harness();
    const path = await t.dryRun();
    let reads = 0;
    let saveCalls = 0;
    const original = t.deps.app;
    t.deps.app = () => {
      const app = original();
      return { ...app, signIn: async () => {
        const runner = await app.signIn();
        if (typeof runner === 'string') return runner;
        return { ...runner, save: async (input, isPast) => { saveCalls++; return runner.save(input, isPast); } };
      } };
    };
    t.rock.state.intercept = (method: string, request: string) => {
      if (method === 'GET' && request === '/ContentChannelItems') reads++;
      return undefined;
    };
    t.deps.now = () => new Date(reads >= 5 ? '2027-01-04T01:00:00Z' : '2026-12-31T08:00:00Z');
    expect(await t.apply(path)).not.toBe(0);
    expect(t.rock.state.writes).toHaveLength(0);
    expect(saveCalls).toBe(0);
    expect(t.output.join('\n')).toContain('is in the past');
  });
  it('does not start Save if the day passes while resolving its access', async () => {
    const t = harness();
    const path = await t.dryRun();
    let delayed = false;
    t.deps.now = () => new Date(delayed ? '2027-01-04T01:00:00Z' : '2026-12-31T08:00:00Z');
    const original = t.deps.app;
    t.deps.app = () => {
      const app = original();
      return { ...app, signIn: async () => {
        const runner = await app.signIn();
        if (typeof runner === 'string') return runner;
        return { ...runner, save: async (input, isPast) => { delayed = true; return runner.save(input, isPast); } };
      } };
    };
    expect(await t.apply(path)).not.toBe(0);
    expect(t.rock.state.writes).toHaveLength(0);
    expect(t.output.join('\n')).toContain('in the past');
  });
  it('uses the current Rock date when a renamed service passes during the run', async () => {
    const t = harness();
    const path = await t.dryRun();
    t.rock.state.channels.get(2).Name = 'MNL Crowne // January 1, 2027 // 10AM';
    let reads = 0;
    t.rock.state.intercept = (method: string, request: string) => {
      if (method === 'GET' && request === '/ContentChannelItems') reads++;
      return undefined;
    };
    t.deps.now = () => new Date(reads >= 5 ? '2027-01-02T01:00:00Z' : '2026-12-31T08:00:00Z');
    expect(await t.apply(path)).not.toBe(0);
    expect(t.report().services.find((s: { channelId: number }) => s.channelId === 2).state).toBe('left');
    expect(t.rock.state.items.get(201).values.get('SONGKEYS')).toBeUndefined();
  });
  it('leaves a past service and saves the future services from the same list', async () => {
    const t = harness();
    const path = await t.dryRun();
    t.deps.now = () => new Date('2027-01-01T01:00:00Z');
    expect(await t.apply(path)).not.toBe(0);
    const services = t.report().services;
    expect(services.find((s: { channelId: number }) => s.channelId === 1).state).toBe('left');
    expect(services.find((s: { channelId: number }) => s.channelId === 2).state).toBe('saved');
    expect(services.find((s: { channelId: number }) => s.channelId === 3).state).toBe('saved');
    expect(t.rock.state.items.get(102).values.get('SONGKEYS')).toBeUndefined();
    expect(t.rock.state.items.get(201).values.get('SONGKEYS').Value).toBe('D');
  });
  it('leaves all services that passed since the list was made without a backup', async () => {
    const t = harness();
    const path = await t.dryRun();
    t.deps.now = () => new Date('2027-01-04T01:00:00Z');
    expect(await t.apply(path)).not.toBe(0);
    expect(t.output.join('\n')).toContain('is in the past');
    expect(t.rock.state.writes).toHaveLength(0);
    expect(Array.from(t.files.keys()).some((name) => name.includes('-backup-'))).toBe(false);
  });
});

describe('dry run, then --apply', () => {
  it('stores what the list names through the app\'s Save, one version per service, under the one name', async () => {
    const t = harness();
    const list = await t.dryRun('--first', '2027-01-03');
    expect(t.rock.state.writes).toEqual([]);
    expect(t.said()).toContain('Kai Operator (person 900), the person of the API key in use, may edit every listed service.');

    let saidBeforeFirstWrite = '';
    t.rock.state.intercept = (method: string, path: string) => {
      if (method !== 'GET' && path.startsWith('/AttributeValues')) saidBeforeFirstWrite ||= t.said();
    };
    expect(await t.apply(list)).toBe(0);

    expect(saidBeforeFirstWrite).toContain('Writing as Kai Operator (person 900)');
    const { value, state } = t.rock;
    // One activity with all three changes: linking the song does not clear the key sent with it.
    expect(JSON.parse(t.files.get(list)!).runsheets.flatMap((s: any) => s.fields).filter((f: any) => f.itemId === 102).map((f: any) => f.field))
      .toEqual(['SONGITEMID', 'SONGKEYS', 'ACTIVITYTITLE']);
    expect([value(102, 'SONGITEMID'), value(102, 'SONGKEYS'), value(102, 'ACTIVITYTITLE')]).toEqual(['901', 'E', '<p>River Song</p>']);
    expect(state.items.get(102).Title).toBe('River Song');
    expect(value(102, 'LIGHTING')).toBe('warm');
    expect([value(103, 'SONGKEYS'), value(103, 'ACTIVITYTITLE')]).toEqual(['Bb-B', 'Morning Mercies']);
    // A music row, stored as "0", gets its song.
    expect(value(104, 'SONGITEMID')).toBe('903');
    expect([value(201, 'SONGKEYS'), value(301, 'SONGKEYS')]).toEqual(['D', 'G']);
    expect(value(401, 'ACTIVITYTITLE')).toBe('River Song (E)');
    expect(value(901, 'SONGKEYS')).toBe('G');

    expect(versionChannels(t.rock)).toEqual([2, 3, 1]);
    for (const version of state.versions) {
      expect([version.p_actor_person_id, version.p_actor_display_name]).toEqual([900, AUTHOR]);
    }
    expect(t.report()).toMatchObject({ person: { id: 900, name: 'Kai Operator' }, author: AUTHOR, stopped: null, problems: [] });
    const backup = JSON.parse(t.files.get(t.report().backup)!);
    expect(backup.services.map((s: any) => [s.channelId, s.items.length])).toEqual([[2, 1], [3, 1], [1, 4]]);
    expect(backup.services[2].items[1].AttributeValues.ACTIVITYTITLE.Value).toBe('<p>River Song (E)</p>');
    expect(backup.songs).toHaveLength(3);
    expect([...t.files.values(), ...t.output, ...logged].join('\n')).not.toContain(KEY);
  });

  it('stores nothing twice when the same list is applied again', async () => {
    const t = harness();
    const list = await t.dryRun();
    expect(await t.apply(list)).toBe(0);
    const [writes, versions] = [t.rock.state.writes.length, t.rock.state.versions.length];
    expect(await t.apply(list)).toBe(0);
    expect([t.rock.state.writes.length, t.rock.state.versions.length]).toEqual([writes, versions]);
    expect(t.states()).toEqual({ 1: 'already-stored', 2: 'already-stored', 3: 'already-stored' });
  });

  it('writes the named day first also when only the write run names it', async () => {
    const t = harness();
    expect(await t.apply(await t.dryRun(), '--first', '2027-01-03')).toBe(0);
    expect(versionChannels(t.rock)).toEqual([2, 3, 1]);
  });

  it.each<[string, number, string, string]>([
    ['title', 201, 'ACTIVITYTITLE', 'River Song (C)'],
    ['key', 201, 'SONGKEYS', 'A'],
    ['song', 201, 'SONGITEMID', '902'],
  ])('leaves a service whose %s changed since the list, and writes the others', async (part, itemId, field, value) => {
    const t = harness();
    const list = await t.dryRun();
    t.rock.setValue(itemId, field, value);
    expect(await t.apply(list)).toBe(1);
    expect(t.states()).toEqual({ 1: 'saved', 2: 'left', 3: 'saved' });
    expect(writtenRows(t.rock)).not.toContain(201);
    expect(t.rock.value(201, field)).toBe(value);
    expect(versionChannels(t.rock)).toEqual([1, 3]);
    expect(t.said()).toContain(`Activity 201: its ${part} is no longer what the list was made from.`);
  });

  it('leaves a busy service and says so', async () => {
    const t = harness();
    const list = await t.dryRun();
    const release = await require('@/lib/v3/fieldLock').acquireFieldLock(2, 0, 'section-change');
    expect(await t.apply(list)).toBe(1);
    await release();
    expect(t.states()).toEqual({ 1: 'saved', 2: 'left', 3: 'saved' });
    expect(t.rock.value(201, 'ACTIVITYTITLE')).toBe('River Song (D)');
    expect(t.said()).toContain('This field is being saved.');
  });

  it('reports a service saved in part, and a second run finishes it', async () => {
    const t = harness();
    const list = await t.dryRun();
    t.rock.state.intercept = (method: string, path: string, body: any) =>
      method === 'POST' && path === '/AttributeValues' && body.EntityId === 102 && body.AttributeId === 7100
        ? new Response('{}', { status: 500 })
        : undefined;
    expect(await t.apply(list)).toBe(1);
    expect(t.states()).toEqual({ 1: 'left', 2: 'saved', 3: 'saved' });
    expect(t.said()).toContain('Saved only in part.');
    expect(t.said()).toContain('Activity 102: SONGKEYS is not stored (E).');
    expect(t.said()).toContain('Do not make a new one');
    expect(t.rock.value(102, 'SONGKEYS')).toBeUndefined();

    t.rock.state.intercept = null;
    expect(await t.apply(list)).toBe(0);
    expect([t.rock.value(102, 'SONGITEMID'), t.rock.value(102, 'SONGKEYS'), t.rock.value(102, 'ACTIVITYTITLE')]).toEqual(['901', 'E', '<p>River Song</p>']);
  });

  it('stops after a service whose version was not recorded', async () => {
    const t = harness();
    const list = await t.dryRun();
    t.rock.state.intercept = (method: string, path: string) =>
      method === 'POST' && path.endsWith('_append_changes') ? new Response('{}', { status: 500 }) : undefined;
    expect(await t.apply(list)).toBe(1);
    expect(t.states()).toEqual({ 1: 'left', 2: 'not-reached', 3: 'not-reached' });
    expect([t.rock.value(201, 'SONGKEYS'), t.rock.value(301, 'SONGKEYS')]).toEqual([undefined, undefined]);
    expect(t.said()).toContain('was not recorded');
  });

  it.each<[string, (rock: any) => void, string]>([
    ['a cell the list does not name', (rock) => rock.setValue(101, 'LIGHTING', 'changed'), 'row 101: LIGHTING changed, and the list does not name it.'],
    ['a listed cell of a saved service', (rock) => rock.setValue(102, 'SONGKEYS', 'A'), 'row 102: SONGKEYS does not hold the new value.'],
    ['a listed cell, emptied', (rock) => rock.setValue(102, 'SONGKEYS', ''), 'row 102: SONGKEYS does not hold the new value.'],
    ['Rock\'s own Title', (rock) => void (rock.state.items.get(101).Title = 'changed'), 'row 101: Title is not as expected.'],
    ['a library song', (rock) => rock.setValue(901, 'SONGKEYS', 'A'), 'Song library, row 901: SONGKEYS changed'],
    ['the order', (rock) => void (rock.state.items.get(101).Order = 9), 'row 101: Order changed.'],
    ['the number of rows', (rock) => void rock.state.items.delete(101), 'the rows are not the same (4 before, 3 after).'],
  ])('reads everything again and reports a change to %s', async (_what, meddle, problem) => {
    const t = harness();
    const list = await t.dryRun();
    // As the last service is written, after the first one was saved.
    t.rock.state.intercept = (method: string, _path: string, body: any) => {
      if (method === 'POST' && body.EntityId === 301) meddle(t.rock);
    };
    expect(await t.apply(list)).toBe(1);
    expect(t.report().problems.join('\n')).toContain(problem);
  });

  it('records the missed version when the same list is applied again, and nothing twice after that', async () => {
    const t = harness();
    const list = await t.dryRun();
    t.rock.state.intercept = (method: string, path: string) =>
      method === 'POST' && path.endsWith('_append_changes') ? new Response('{}', { status: 500 }) : undefined;
    expect(await t.apply(list)).toBe(1);
    expect(t.said()).toContain('Apply this same list again once the version store works.');
    expect(t.rock.value(102, 'SONGKEYS')).toBe('E');
    expect(t.rock.state.versions).toEqual([]);

    t.rock.state.intercept = null;
    expect(await t.apply(list)).toBe(0);
    expect(versionChannels(t.rock)).toEqual([1, 2, 3]);
    expect(t.said()).toContain('Its version, missed earlier, is recorded now.');
    expect(t.rock.state.versions[0].p_entries.map((e: any) => e.item_id)).toContain(102);
    expect(await t.apply(list)).toBe(0);
    expect(versionChannels(t.rock)).toEqual([1, 2, 3]);
  });

  it('writes a change again from a new list after it was put back', async () => {
    const t = harness();
    const list = await t.dryRun();
    expect(await t.apply(list)).toBe(0);
    t.rock.setValue(201, 'ACTIVITYTITLE', 'River Song (D)');
    t.rock.state.items.get(201).Title = 'River Song (D)';
    t.rock.setValue(201, 'SONGKEYS', '');
    t.rock.setValue(201, 'SONGITEMID', '');
    expect(await t.apply(list)).toBe(1);
    expect(t.said()).toContain('so the Save leaves it');
    expect(await t.apply(await t.dryRun())).toBe(0);
    expect(t.rock.value(201, 'SONGKEYS')).toBe('D');
  });

  it('stops when a save fails after it wrote', async () => {
    const t = harness();
    const list = await t.dryRun();
    let failures = 2; // the Save's own last read, then the script's
    t.rock.state.intercept = (method: string, path: string, _body: unknown, query: URLSearchParams) => {
      const wrote = t.rock.state.writes.some((w: any) => w.body?.EntityId === 201);
      if (method !== 'GET' || path !== '/ContentChannelItems' || query.get('$filter') !== 'ContentChannelId eq 2') return;
      return wrote && failures-- > 0 ? new Response('{}', { status: 500 }) : undefined;
    };
    expect(await t.apply(list)).toBe(1);
    expect(t.states()).toEqual({ 1: 'saved', 2: 'left', 3: 'not-reached' });
    expect(t.report().stopped).toContain('failed');
    expect(t.said()).toContain('Do not make a new one');
  });

  // Channel 2 is read for the backup, then again right before its write.
  it('leaves only the service it cannot read right before the write', async () => {
    const t = harness();
    const list = await t.dryRun();
    let reads = 0;
    t.rock.state.intercept = (method: string, path: string, _body: unknown, query: URLSearchParams) =>
      method === 'GET' && path === '/ContentChannelItems' && query.get('$filter') === 'ContentChannelId eq 2' && ++reads === 2
        ? new Response('{}', { status: 500 })
        : undefined;
    expect(await t.apply(list)).toBe(1);
    expect(t.states()).toEqual({ 1: 'saved', 2: 'left', 3: 'saved' });
    expect(t.said()).toContain('Could not read it, so nothing was written');
  });

  it('leaves a service that is changed between the check and the Save, and writes the others', async () => {
    const t = harness();
    const list = await t.dryRun();
    let reads = 0;
    let done = false;
    t.rock.state.intercept = (method: string, path: string, _body: unknown, query: URLSearchParams) => {
      if (method === 'GET' && path === '/ContentChannelItems' && query.get('$filter') === 'ContentChannelId eq 2') reads++;
      else if (reads === 2 && !done && path === '/ContentChannels/2') {
        done = true;
        t.rock.setValue(201, 'SONGKEYS', 'A');
      }
    };
    expect(await t.apply(list)).toBe(1);
    expect(t.states()).toEqual({ 1: 'saved', 2: 'left', 3: 'saved' });
    expect(t.said()).toContain('  Changed since the list was made. Nothing was written.\n  Activity 201: SONGKEYS');
    expect(writtenRows(t.rock)).not.toContain(201);
  });

  it('leaves a service one of whose listed activities is gone', async () => {
    const t = harness();
    const list = await t.dryRun();
    t.rock.state.items.delete(201);
    expect(await t.apply(list)).toBe(1);
    expect(t.states()).toEqual({ 1: 'saved', 2: 'left', 3: 'saved' });
    expect(t.said()).toContain('Activity 201 is no longer there.');
  });

  it('names the activity the Save refuses', async () => {
    const t = harness();
    t.rock.setValue(201, 'ACTIVITYTITLE', '<p>River Song (D)<o:p></o:p></p>');
    expect(await t.apply(await t.dryRun())).toBe(1);
    expect(t.states()).toEqual({ 1: 'saved', 2: 'left', 3: 'saved' });
    expect(t.said()).toContain('Activity 201: Rich text was not sanitised');
  });

  it('writes nothing when Rock answers with the rows of another runsheet', async () => {
    const t = harness();
    const list = await t.dryRun();
    t.rock.state.intercept = (method: string, path: string, _body: unknown, query: URLSearchParams) =>
      method === 'GET' && path === '/ContentChannelItems' && query.get('$filter') === 'ContentChannelId eq 2'
        ? new Response(JSON.stringify([{ Id: 301, ContentChannelId: 3, Title: 'Morning Mercies (G)', Order: 1 }]))
        : undefined;
    expect(await t.apply(list)).toBe(1);
    expect(t.said()).toContain('Rock answered with another runsheet than 2.');
    expect(t.rock.state.writes).toEqual([]);
  });

  it('writes nothing when the backup does not read back as written', async () => {
    const t = harness();
    const list = await t.dryRun();
    const read = t.deps.readFile;
    t.deps.readFile = async (path) => (path.includes('-backup-') ? (await read(path)).slice(0, -20) : read(path));
    expect(await t.apply(list)).toBe(1);
    expect(t.rock.state.writes).toEqual([]);
    expect(t.said()).toContain('does not read back');
  });
});

describe('the locks', () => {
  it('writes preview without Redis, and warns that the locks do not reach the live app', async () => {
    const t = harness();
    const list = await t.dryRun();
    expect(t.said()).not.toContain('Locks: --apply would be refused.');
    expect(await t.apply(list)).toBe(0);
    expect(t.said()).toContain('No REDIS_URL: the locks do not reach the live app.');
  });

  it.each([
    ['without Redis', ''],
    ['with Redis on localhost', 'redis://:s3cret@LocalHost:6379'],
    ['with Redis on 127.0.0.1', 'redis://:s3cret@127.0.0.1:6379'],
    ['with Redis on ::1', 'redis://:s3cret@[::1]:6379'],
    ['with a Redis URL that names no host', 's3cret'],
  ])('refuses production %s, and the dry run says so', async (_name, redis) => {
    const t = harness({ prod: true, redis });
    const list = await t.dryRun();
    const readable = t.files.get(list.replace(/json$/, 'md'))!;
    for (const said of [t.said(), readable]) expect(said).toContain('Locks: --apply would be refused.');
    t.rock.state.requests.length = 0;
    expect(await t.apply(list)).toBe(2);
    expect(t.said().split('APPLY against')[1]).toContain('Refused: The locks would not reach the live app');
    expect(t.rock.state.requests).toEqual([]);
    expect(t.rock.state.writes).toEqual([]);
    expect([...t.files.values(), ...t.output, ...logged].join('\n')).not.toContain('s3cret');
  });

  it('writes production with a Redis on another machine', async () => {
    const t = harness({ prod: true, redis: 'redis://:s3cret@redis.example.invalid:6379' });
    const list = await t.dryRun();
    expect(t.said()).not.toContain('would be refused');
    expect(t.said()).toContain('Locks: reached.');
    expect(await t.apply(list)).toBe(0);
    expect(t.rock.value(201, 'SONGKEYS')).toBe('D');
    expect([...t.files.values(), ...t.output].join('\n')).not.toContain('s3cret');
  });
});

describe('a Redis the run cannot reach', () => {
  const REDIS = 'redis://redis.secret.example:6379';

  it('refuses production before the backup, says so in the dry run, and shows no address', async () => {
    mockRedis.downUntil = Number.MAX_SAFE_INTEGER;
    const t = harness({ prod: true, redis: REDIS });
    const list = await t.dryRun();
    expect(t.said()).toContain("Locks: --apply would be refused. the live app's locks cannot be reached.");
    expect(await t.apply(list)).toBe(2);
    expect(t.said()).toContain("Refused: the live app's locks cannot be reached.");
    expect(Array.from(t.files.keys()).filter((path) => path.includes('-backup-'))).toEqual([]);
    expect(t.rock.state.writes).toEqual([]);
    expect(logged).toContain('[redis] a Redis connection or command failed.');
    expect([...t.files.values(), ...t.output, ...logged].join('\n')).not.toContain('secret.example');
  }, 60_000);

  it('tries again when the client is not ready at first', async () => {
    const t = harness({ prod: true, redis: REDIS });
    mockRedis.downUntil = Date.now() + 2_500;
    await t.dryRun();
    expect(t.said()).toContain('Locks: reached.');
  }, 60_000);
});

it('says before the first write what to do if the run stops, and keeps it in the backup', async () => {
  const t = harness();
  const list = await t.dryRun();
  let saidBefore = '';
  t.rock.state.intercept = (method: string) => {
    if (method !== 'GET') saidBefore ||= t.said();
  };
  expect(await t.apply(list)).toBe(0);
  const instruction =
    `If this run stops for any reason, wait a minute, then apply this same list again: ${list}. ` +
    'Do not make a new list, because a key that has left its title is not found again.';
  expect(saidBefore).toContain(instruction);
  expect(JSON.parse(t.files.get(t.report().backup)!).ifStopped).toBe(instruction);
});

describe('who it writes as', () => {
  it('refuses the whole run when the key\'s person may not edit one of four services', async () => {
    const t = harness({ bne: true });
    const list = await t.dryRun();
    expect(t.said()).toContain('--apply would be refused. Kai Operator (person 900), the person of the API key in use, may not edit:');
    expect(t.said()).toContain('BNE City // January 3, 2027 // 9AM (5)');
    expect(await t.apply(list)).toBe(2);
    expect(t.rock.state.writes).toEqual([]);
    expect(t.rock.state.versions).toEqual([]);
    expect(t.said().split('APPLY against')[1]).toContain('BNE City // January 3, 2027 // 9AM (5)');
  });

  it.each<[string, (rock: any) => void, string]>([
    ['names no person for it', (rock) => void (rock.state.keyPerson = null), 'Rock names no person'],
    ['does not accept it', (rock) => void (rock.state.intercept = (_m: string, path: string) =>
      path === '/People/GetCurrentPerson' ? new Response('{}', { status: 401 }) : undefined), 'Rock names no person'],
    ['names someone who is not an active person', (rock) => void (rock.state.keyPerson = 901), 'who is not an active person in Rock'],
  ])('refuses when Rock %s, and falls back to nobody', async (_name, arrange, why) => {
    const t = harness();
    arrange(t.rock);
    const list = await t.dryRun();
    expect(t.said()).toContain('Access: --apply would be refused.');
    expect(t.said()).toContain(why);
    expect(await t.apply(list)).toBe(2);
    expect(t.rock.state.writes).toEqual([]);
  });
});

describe('what --apply refuses', () => {
  it.each<[string, (t: ReturnType<typeof harness>, list: string) => void, string]>([
    ['a list that was edited', (t, list) => void t.files.set(list, t.files.get(list)!.replace('"value": "D"', '"value": "A"')), 'was changed since'],
    ['a file it cannot read', (t, list) => void t.files.set(list, '{'), 'cannot be read'],
    ['a missing file', (t, list) => void t.files.delete(list), 'cannot be read'],
    ['another environment', (t, list) => t.reseal(list, (l) => (l.env = 'prod')), 'was made for'],
    ['another Rock host', (t, list) => t.reseal(list, (l) => (l.rockHost = 'rock.favor.church')), 'was made for'],
    ['a field it does not write', (t, list) => t.reseal(list, (l) => (l.runsheets[0].fields[0].field = 'LIGHTING')), 'not in the form'],
    ['a runsheet listed twice', (t, list) => t.reseal(list, (l) => l.runsheets.push(l.runsheets[0])), 'not in the form'],
    ['a change without its activity', (t, list) => t.reseal(list, (l) => l.runsheets[0].changes.shift()), 'not in the form'],
  ])('%s, before any request', async (_name, spoil, why) => {
    const t = harness();
    const list = await t.dryRun();
    spoil(t, list);
    t.rock.state.requests.length = 0;
    expect(await t.apply(list)).toBe(2);
    expect(t.said()).toContain(why);
    expect(t.rock.state.requests).toEqual([]);
  });

  it.each<[string, (channel: any) => void, string]>([
    ['a template', (c) => (c.Name = 'MNL // Runsheet Master Template'), 'is a template'],
    ['a service before 31 December 2026', (c) => (c.Name = 'MNL Crowne // December 30, 2026 // 5PM'), 'is dated before 2026-12-31'],
    ['a name with no year', (c) => (c.Name = 'MNL Crowne // 1/3 // 4PM'), 'has no date with a year'],
    ['what is not a runsheet', (c) => (c.ContentChannelTypeId = 9), 'is not a runsheet'],
    ['a name with a year and no date', (c) => (c.Name = 'MNL Crowne // Retreat 2027'), 'has no date with a year'],
    ['a Global runsheet still being made', (c) => Object.assign(c, { Name: 'Global Prayer Night // January 8, 2027 // 7PM', ForeignId: 77 }), 'is still being made'],
  ])('%s on the list', async (_name, spoil, why) => {
    const t = harness();
    const list = await t.dryRun();
    spoil(t.rock.state.channels.get(2));
    expect(await t.apply(list)).toBe(2);
    expect(t.said()).toContain(why);
    expect(t.rock.state.writes).toEqual([]);
  });

  it.each<[string, () => void, string]>([
    ['no version store', () => delete process.env.RUNSHEET_V3_STORE_URL, 'not configured'],
    ['the production store for preview', () => {
      process.env.RUNSHEET_V3_STORE_TABLE_PREFIX = 'runsheet_v3_';
      process.env.VERCEL_ENV = 'production';
    }, 'is not the one of --env preview'],
  ])('to start with %s', async (_name, spoil, why) => {
    const t = harness();
    const list = await t.dryRun();
    spoil();
    expect(await t.apply(list)).toBe(2);
    expect(t.said()).toContain(why);
    expect(t.rock.state.writes).toEqual([]);
  });

  it('to start with a version store it cannot read', async () => {
    const t = harness();
    const list = await t.dryRun();
    t.rock.state.intercept = (_m: string, path: string) => (path.endsWith('_version_snapshots') ? new Response('{}', { status: 500 }) : undefined);
    expect(await t.apply(list)).toBe(2);
    expect(t.said()).toContain('The version store cannot be read');
    expect(t.rock.state.writes).toEqual([]);
  });

  it('--list without --apply', async () => {
    const t = harness();
    const list = await t.dryRun();
    t.rock.state.requests.length = 0;
    expect(await t.run('--list', list)).toBe(2);
    expect(t.rock.state.requests).toEqual([]);
    expect(t.rock.state.writes).toEqual([]);
  });

  it('an app that would use another Rock than --env names', async () => {
    const t = harness();
    process.env.NEXT_PUBLIC_ROCK_API_URL = 'https://rock.favor.church/api';
    expect(await t.run()).toBe(2);
    expect(t.rock.state.requests).toEqual([]);
  });
});

it('shows only "Song key update" in version history, recent changes and Home', async () => {
  const t = harness();
  expect(await t.apply(await t.dryRun())).toBe(0);
  const { getV3StoreConfig } = require('@/server-actions/v3/internal/postgrestClient');
  const { fetchChannelChangeLog } = require('@/server-actions/v3/internal/storeRepository');
  const { groupVersions } = require('@/v3/history/model');
  const { toWorkspaceChanges } = require('@/v3/awareness/model');
  const { changeSummary } = require('@/v3/home/loadHome');
  const entries = await fetchChannelChangeLog(getV3StoreConfig(), 1);
  const now = new Date('2026-12-31T09:00:00Z');

  expect(groupVersions(entries).map((v: any) => v.by)).toEqual([AUTHOR]);
  const recent = toWorkspaceChanges(entries, { columns: [], activities: [] }, now.getTime()).items;
  expect(recent.length).toBeGreaterThan(0);
  expect(new Set(recent.map((item: any) => item.by))).toEqual(new Set([AUTHOR]));
  expect(changeSummary(entries, now)).toContain(`${AUTHOR}, `);
  const shown = JSON.stringify([groupVersions(entries), recent, changeSummary(entries, now), t.rock.state.versions]);
  expect(shown).not.toMatch(/Kai|Operator/);
});

it('runs as written from a plain shell, outside Next', async () => {
  const root = join(__dirname, '../../../../..');
  const cwd = mkdtempSync(join(tmpdir(), 'song-backfill-'));
  const fake = createFakeRock();
  const log = join(cwd, 'fake-rock.json');
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    NODE_OPTIONS: `--require "${join(root, 'tests/song-key-backfill/preload.cjs')}"`,
    FAKE_ROCK_LOG: log,
    FAKE_CLOCK_SHIFT_MS: String(Date.UTC(2026, 11, 31, 8) - Date.now()),
    TS_NODE_ESM: 'false',
    ...fake.env,
  } as unknown as NodeJS.ProcessEnv;
  // The command in the script's header, run from an empty directory so that no .env file is read.
  const command = (...argv: string[]) =>
    new Promise<{ code: number; out: string }>((resolve) => {
      execFile(
        join(root, 'node_modules/.bin/ts-node'),
        ['--transpile-only', '--compiler-options', '{"module":"CommonJS","moduleResolution":"node"}', join(root, 'scripts/v3-song-key-backfill.ts'), '--env', 'preview', ...argv],
        { cwd, env, timeout: 120_000 },
        (error, stdout, stderr) => resolve({ code: error ? Number(error.code ?? -1) : 0, out: `${stdout}${stderr}` }),
      );
    });
  try {
    const dry = await command('--first', '2027-01-03');
    expect(dry).toMatchObject({ code: 0 });
    expect(JSON.parse(readFileSync(log, 'utf8')).writes).toEqual([]);
    const dir = join(cwd, '.scratch/v3-song-key-backfill');
    const list = readdirSync(dir).find((name) => /^song-key-backfill-preview-.*\.json$/.test(name))!;

    const applied = await command('--apply', '--list', join(dir, list));
    expect(applied).toMatchObject({ code: 0 });
    expect(applied.out).toContain('3 of 3 service(s) hold the listed values.');
    expect(applied.out).not.toContain(KEY);
    const { versions } = JSON.parse(readFileSync(log, 'utf8'));
    expect(versions.map((v: any) => v.p_actor_display_name)).toEqual([AUTHOR, AUTHOR, AUTHOR]);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}, 300_000);
