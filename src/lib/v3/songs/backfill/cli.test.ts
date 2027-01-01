/** The backfill's dry run against a fake Rock. No request leaves the process. */
import { describe, expect, it } from '@jest/globals';
import { runSongBackfillCli, type BackfillDeps } from './cli';

const PROD = 'https://rock.favor.church/api';
const item = (Id: number, ContentChannelId: number, Title: string, values: Record<string, string> = {}) => ({
  Id, ContentChannelId, Title,
  AttributeValues: Object.fromEntries(Object.entries({ ACTIVITYTITLE: Title, ...values }).map(([key, Value]) => [key, { Value }])),
});

function fake(answer?: (path: string, filter: string) => unknown, now = new Date('2026-12-31T08:00:00Z')) {
  const channels = [
    { Id: 1, Name: 'MNL Crowne // December 27, 2026 // 10AM' },
    { Id: 2, Name: 'MNL Crowne // December 31, 2026 // 5PM' },
    { Id: 3, Name: 'MNL Crowne // January 3, 2027 // 10AM' },
    { Id: 4, Name: 'MNL // Runsheet Master Template' },
    { Id: 5, Name: 'MNL Crowne // 1/3 // 4PM' },
    { Id: 6, Name: 'Global Prayer Night // January 8, 2027 // 7PM', ForeignId: 77 },
  ];
  const items = [
    item(901, 18, 'River Song'),
    item(11, 1, 'River Song (E)'),
    item(21, 2, 'River Song (E)', { LIGHTING: 'private cue' }),
    item(31, 3, 'River Song (Bb-B)', { SONGITEMID: '901' }),
    item(32, 3, 'Unknown | Song (E)'),
    item(41, 4, 'River Song (E)'),
  ];
  const requests: string[] = [];
  const files = new Map<string, string>();
  const output: string[] = [];
  const deps: BackfillDeps = {
    // The access check has its own tests in apply.test.ts.
    app: () => ({
      author: 'Song key update',
      storeProblem: async () => null,
      locksAreShared: () => true,
      locksReached: async () => true,
      signIn: async () => 'Rock names no person for the API key in use.',
    }),
    env: { ROCK_API_URL: PROD, ROCK_API_KEY: 'test-key' },
    fetch: async (url, init) => {
      const { pathname, searchParams } = new URL(url);
      const path = pathname.replace(/^\/api/, '');
      const filter = searchParams.get('$filter') ?? '';
      requests.push(`${init?.method} ${path} ${filter}`);
      const other = answer?.(path, filter);
      if (other !== undefined) return new Response(JSON.stringify(other));
      const after = Number(/Id gt (\d+)/.exec(filter)?.[1] ?? 0);
      if (path === '/EntityTypes') return new Response(JSON.stringify([{ Id: 88 }]));
      if (path === '/Attributes') return new Response(JSON.stringify([{ Id: 7100, Key: 'SONGKEYS' }]));
      if (path === '/ContentChannels') return new Response(JSON.stringify(channels.filter((c) => c.Id > after)));
      const channel = Number(/ContentChannelId eq (\d+)/.exec(filter)?.[1]);
      return new Response(JSON.stringify(items.filter((i) => i.ContentChannelId === channel && i.Id > after)));
    },
    now: () => now,
    log: (line) => output.push(line),
    writeFile: async (path, content) => void files.set(path, content),
    readFile: async () => '',
    defaultBackupDir: '/out',
  };
  const saved = (ending: string) => Array.from(files).find(([path]) => path.endsWith(ending))![1];
  return { requests, files, output, saved, run: (...argv: string[]) => runSongBackfillCli(argv, deps) };
}

describe('the dry run', () => {
  it('reports that a missing SONGKEYS field refuses apply', async () => {
    const rock = fake((path) => path === '/Attributes' ? [] : undefined);
    expect(await rock.run('--env', 'prod')).toBe(0);
    expect(rock.output.join('\n')).toContain('SONGKEYS: --apply would be refused');
    expect(rock.saved('.md')).toContain('SONGKEYS: --apply would be refused');
  });

  it('never lists services before the fixed floor even when today is earlier', async () => {
    const rock = fake(undefined, new Date('2026-12-20T08:00:00Z'));
    expect(await rock.run('--env', 'prod')).toBe(0);
    const report = JSON.parse(rock.saved('.json'));
    expect(report.runsheets.map((s: { channelId: number }) => s.channelId)).not.toContain(1);
  });

  it('lists services from today on, the named day first, and no template', async () => {
    const rock = fake();
    expect(await rock.run('--env', 'prod', '--first', '2027-01-03')).toBe(0);
    const report = JSON.parse(rock.saved('.json'));
    expect(report.runsheets.map((s: { channelId: number }) => s.channelId)).toEqual([3, 2]);
    expect(report.runsheets[0].fields).toEqual([
      { itemId: 31, field: 'SONGKEYS', baseValue: null, value: 'Bb-B' },
      { itemId: 31, field: 'ACTIVITYTITLE', baseValue: 'River Song (Bb-B)', value: 'River Song' },
    ]);
    expect(report.counts).toMatchObject({
      'Services from today on': 2, 'Activities to change': 2, 'Keys moved out of the title': 2, 'Songs linked': 1,
      'Activities to decide': 1, 'Past services, not read or changed': 1, 'No date with a year, not read': 1,
      'Global services still being made, not read': 1, 'Templates, not read or changed': 1,
    });
    expect(rock.saved('.md')).toContain('| 32 | Unknown \\| Song (E) | no-library-song | has a key in the title |');
  });
  it('sends only reads, skips past services and templates, and lists no other cell', async () => {
    const rock = fake();
    await rock.run('--env', 'prod');
    expect(rock.requests.every((r) => r.startsWith('GET '))).toBe(true);
    expect(rock.requests.some((r) => /ContentChannelId eq [14]$/.test(r))).toBe(false);
    expect(Array.from(rock.files.values()).join()).not.toContain('private cue');
  });
  it.each<[string, (path: string, filter: string) => unknown]>([
    ['an answer that is not a list', () => ({ Message: 'no' })],
    ['an empty song library', (path) => (path === '/ContentChannelItems' ? [] : undefined)],
    ['a runsheet it cannot read whole', (path, filter) => (/ContentChannelId eq 3$/.test(filter) ? Array.from({ length: 5000 }, (_, i) => item(i + 1, 3, 'Welcome')) : undefined)],
  ])('fails on %s and saves no list', async (_name, answer) => {
    const rock = fake(answer);
    expect(await rock.run('--env', 'prod')).toBe(1);
    expect(rock.files.size).toBe(0);
  });
  it.each([[['--env', 'preview']], [['--env', 'prod', '--apply']], [[]], [['--env', 'prod', '--first', 'sunday']]])(
    'refuses %j before any request',
    async (argv: string[]) => {
      const rock = fake();
      expect(await rock.run(...argv)).toBe(2);
      expect(rock.requests).toEqual([]);
    },
  );
});
