import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockDelete, rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { rockEnsureRunsheetTemplate } from '@/server-actions/rockEnsureRunsheetTemplate';
import { masterTemplateName } from '@/lib/runsheetTemplate';
import type { CliDeps } from '@/lib/v3/templates/cli';
import { TEMPLATE_ATTRIBUTES, resolveDefaultTemplate, toTemplateRecord } from '@/lib/v3/templates/model';
import { listTemplateChannels } from '@/lib/v3/templates/rock';
import { FakeRock } from '@/lib/v3/templates/testing/fakeRock';
import { runMigrateCli } from '../../../scripts/v3-migrate-templates';
import { runRestoreCli } from '../../../scripts/v3-restore-templates';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
  rockPost: jest.fn(),
  rockPatch: jest.fn(),
  rockDelete: jest.fn(),
}));

const PREVIEW_URL = 'https://rock-preview.favor.church/api';
const PROD_URL = 'https://rock.favor.church/api';
const TYPE = TEMPLATE_ATTRIBUTES.type.key;
const DEFAULT = TEMPLATE_ATTRIBUTES.isDefault.key;
const NAME = TEMPLATE_ATTRIBUTES.name.key;

let fake: FakeRock;
let files: Map<string, string>;
let logs: string[];
/** Ordered record of backup writes and Rock writes, to prove backup-before-write. */
let events: string[];

function deps(url = PREVIEW_URL): CliDeps {
  return {
    env: { ROCK_API_URL: url, ROCK_API_KEY: 'test-key' },
    fetch: fake.fetchFor(url),
    now: () => new Date(`2026-12-13T08:00:0${files.size}.000Z`),
    log: (line) => logs.push(line),
    writeFile: async (path, content) => {
      if (files.has(path)) throw new Error(`EEXIST ${path}`);
      files.set(path, content);
      events.push(`backup ${path}`);
    },
    readFile: async (path) => {
      const content = files.get(path);
      if (content === undefined) throw new Error(`ENOENT ${path}`);
      return content;
    },
    defaultBackupDir: '/backups',
  };
}

function lastReport(): any {
  for (let i = logs.length - 1; i >= 0; i--) {
    if (logs[i].startsWith('{')) return JSON.parse(logs[i]);
  }
  throw new Error('no report logged');
}

function backupPaths(prefix: string): string[] {
  return [...files.keys()].filter((p) => p.startsWith(`/backups/${prefix}`));
}

/** Pre-V3 Rock: no template attributes, one master for MNL, two for BNE (oldest wins), none for SEL. */
function seedLegacy() {
  fake.addChannel('MNL // Runsheet Master Template', 10);
  fake.addChannel('BNE // Runsheet Master Template', 20);
  fake.addChannel('BNE // Runsheet Master Template', 21);
  fake.addChannel('MNL Crowne // December 13, 2026 // 10AM', 30);
}

beforeEach(() => {
  jest.clearAllMocks();
  fake = new FakeRock();
  files = new Map();
  logs = [];
  events = [];
  fake.beforeRequest = (request) => {
    if (request.method !== 'GET') events.push(`write ${request.method} ${request.path}`);
  };
});

describe('v3-migrate-templates', () => {
  it('is a dry run by default: plans, writes a backup, and makes no Rock write', async () => {
    seedLegacy();
    const before = fake.state();

    const code = await runMigrateCli(['--env', 'preview'], deps());

    expect(code).toBe(0);
    expect(fake.writes()).toEqual([]);
    expect(fake.state()).toEqual(before);
    expect(logs[0]).toMatch(/^DRY RUN against rock-preview\.favor\.church/);
    const report = lastReport();
    expect(report.mode).toBe('dry-run');
    expect(report.rockWrites).toBe(0);
    expect(report.plan.campuses).toEqual([
      { campus: 'MNL', masterId: 10, status: 'migrate' },
      { campus: 'BNE', masterId: 20, status: 'migrate' },
      { campus: 'SEL', masterId: null, status: 'no-master' },
    ]);
    expect(report.plan.createAttributes).toEqual([TYPE, DEFAULT, NAME]);
    const [backupPath] = backupPaths('pre-migration-preview-');
    const backup = JSON.parse(files.get(backupPath)!);
    expect(backup).toEqual(expect.objectContaining({ kind: 'runsheet-v3-template-backup', env: 'preview', rockHost: 'rock-preview.favor.church' }));
    expect(backup.channels.map((c: any) => [c.campus, c.channelId])).toEqual([['MNL', 10], ['BNE', 20], ['BNE', 21]]);
  });

  it.each([
    ['no --env', [], PREVIEW_URL],
    ['a production URL with --env preview', ['--env', 'preview', '--apply'], PROD_URL],
    ['a preview URL with --env prod', ['--env', 'prod', '--apply'], PREVIEW_URL],
    ['an unknown flag', ['--env', 'preview', '--yes'], PREVIEW_URL],
    ['an unknown env', ['--env', 'staging'], PREVIEW_URL],
  ])('refuses %s without touching Rock', async (_label, argv, url) => {
    seedLegacy();
    expect(await runMigrateCli(argv, deps(url))).toBe(2);
    expect(fake.requests).toEqual([]);
    expect(files.size).toBe(0);
  });

  it('refuses production writes without --apply: --env prod alone is a read-only dry run', async () => {
    seedLegacy();
    expect(await runMigrateCli(['--env', 'prod'], deps(PROD_URL))).toBe(0);
    expect(fake.writes()).toEqual([]);
    expect(lastReport().mode).toBe('dry-run');
  });

  it('applies against production only with both --env prod and --apply', async () => {
    seedLegacy();
    expect(await runMigrateCli(['--env', 'prod', '--apply'], deps(PROD_URL))).toBe(0);
    expect(fake.valueOf(10, DEFAULT)).toBe('True');
  });

  it('applies: backup first, each campus master becomes the default Sunday template, read-back is clean', async () => {
    seedLegacy();

    const code = await runMigrateCli(['--env', 'preview', '--apply'], deps());

    expect(code).toBe(0);
    expect(events[0]).toMatch(/^backup \/backups\/pre-migration-preview-/);
    expect(events.slice(1).every((e) => e.startsWith('write '))).toBe(true);
    expect(fake.attributes.map((a) => [a.Key, a.Guid])).toEqual(
      Object.values(TEMPLATE_ATTRIBUTES).map((a) => [a.key, a.guid]),
    );
    for (const id of [10, 20]) {
      expect(fake.valueOf(id, TYPE)).toBe('sunday');
      expect(fake.valueOf(id, DEFAULT)).toBe('True');
    }
    // The newer duplicate master and the service are untouched.
    expect(fake.valueOf(21, DEFAULT)).toBeNull();
    expect(fake.valueOf(30, TYPE)).toBeNull();
    const report = lastReport();
    expect(report.readBack).toEqual({ ok: true, diffs: [] });
  });

  it('clears a competing Sunday default of the same campus', async () => {
    seedLegacy();
    for (const a of Object.values(TEMPLATE_ATTRIBUTES)) fake.addAttribute(a.key, a.guid);
    const other = fake.addChannel('MNL // Christmas // Runsheet Master Template', 11);
    fake.setValue(other, TYPE, 'sunday');
    fake.setValue(other, DEFAULT, 'True');
    const youth = fake.addChannel('MNL // Youth // Runsheet Master Template', 12);
    fake.setValue(youth, TYPE, 'youth');
    fake.setValue(youth, DEFAULT, 'True');

    expect(await runMigrateCli(['--env', 'preview', '--apply'], deps())).toBe(0);

    expect(fake.valueOf(other, DEFAULT)).toBe('False');
    expect(fake.valueOf(youth, DEFAULT)).toBe('True');
    expect(fake.valueOf(10, DEFAULT)).toBe('True');
  });

  it('is idempotent: a second apply plans and writes nothing', async () => {
    seedLegacy();
    await runMigrateCli(['--env', 'preview', '--apply'], deps());
    const state = fake.state();
    const writesBefore = fake.writes().length;

    expect(await runMigrateCli(['--env', 'preview', '--apply'], deps())).toBe(0);

    expect(fake.writes()).toHaveLength(writesBefore);
    expect(fake.state()).toEqual(state);
    const report = lastReport();
    expect(report.plan.writes).toEqual([]);
    expect(report.plan.campuses.map((c: any) => c.status)).toEqual(['already-migrated', 'already-migrated', 'no-master']);
  });

  it('does not undo a default chosen in the app when run again', async () => {
    seedLegacy();
    await runMigrateCli(['--env', 'preview', '--apply'], deps());
    // In the app: a new MNL Sunday template becomes the default, and the BNE master becomes a youth template.
    const chosen = fake.addChannel('MNL // Christmas // Runsheet Master Template', 40);
    fake.setValue(chosen, TYPE, 'sunday');
    fake.setValue(10, DEFAULT, 'False');
    fake.setValue(chosen, DEFAULT, 'True');
    fake.setValue(20, TYPE, 'youth');
    const writesBefore = fake.writes().length;

    expect(await runMigrateCli(['--env', 'preview', '--apply'], deps())).toBe(0);

    expect(fake.writes()).toHaveLength(writesBefore);
    expect(fake.valueOf(chosen, DEFAULT)).toBe('True');
    expect(fake.valueOf(10, DEFAULT)).toBe('False');
    expect(fake.valueOf(20, TYPE)).toBe('youth');
    expect(lastReport().readBack).toEqual({ ok: true, diffs: [] });
  });

  it('after a failure part way, names the backup to restore, finishes on re-run, and that backup restores the original', async () => {
    seedLegacy();
    const original = fake.state();
    fake.beforeRequest = (request) => {
      if (request.path === '/ContentChannels/AttributeValue/20' && request.params?.attributeKey === DEFAULT) {
        throw new Error('Rock API error: 500 boom');
      }
    };

    expect(await runMigrateCli(['--env', 'preview', '--apply'], deps())).toBe(1);
    const [firstBackup] = backupPaths('pre-migration-');
    expect(logs).toContain(`Backup (pre-migration) written to ${firstBackup}`);
    expect(logs.some((line) => line.startsWith(`Rollback: restore from ${firstBackup}.`))).toBe(true);
    expect(fake.valueOf(10, TYPE)).toBe('sunday');
    expect(fake.valueOf(20, TYPE)).toBeNull();

    fake.beforeRequest = null;
    expect(await runMigrateCli(['--env', 'preview', '--apply'], deps())).toBe(0);
    expect(fake.valueOf(20, TYPE)).toBe('sunday');
    expect(fake.valueOf(20, DEFAULT)).toBe('True');

    expect(await runRestoreCli(['--env', 'preview', '--backup', firstBackup, '--apply'], deps())).toBe(0);
    expect(fake.state()).toEqual(original);
  });

  it('exits 1 when the read-back does not match', async () => {
    seedLegacy();
    fake.dropValueWritesFor.add(20);

    expect(await runMigrateCli(['--env', 'preview', '--apply'], deps())).toBe(1);

    expect(lastReport().readBack.diffs).toEqual([
      { channelId: 20, key: TYPE, expected: 'sunday', actual: null },
      { channelId: 20, key: DEFAULT, expected: 'True', actual: null },
    ]);
  });

  it('keeps the legacy master lookup working on migrated data', async () => {
    seedLegacy();
    await runMigrateCli(['--env', 'preview', '--apply'], deps());

    const mocks = fake.rockFetchMocks();
    jest.mocked(rockGet).mockImplementation(mocks.rockGet as any);
    jest.mocked(rockPost).mockImplementation(mocks.rockPost as any);
    jest.mocked(rockPatch).mockImplementation(mocks.rockPatch as any);
    jest.mocked(rockDelete).mockImplementation(mocks.rockDelete as any);
    jest.mocked(getRockSession).mockResolvedValue({
      rolesMap: { editor: ['7001'], viewer: ['7001'] },
      access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['MNL', 'BNE'] },
    } as any);
    const writesBefore = fake.writes().length;

    expect(await rockEnsureRunsheetTemplate('MNL')).toEqual({ success: true, id: 10 });
    expect(await rockEnsureRunsheetTemplate('BNE')).toEqual({ success: true, id: 20 });
    expect(fake.writes()).toHaveLength(writesBefore);
    expect(fake.channels.get(10)?.Name).toBe(masterTemplateName('MNL'));

    // The V3 store agrees: the master is the default Sunday template.
    const records = (await listTemplateChannels(fake.client())).flatMap((c) => toTemplateRecord(c) ?? []);
    expect(resolveDefaultTemplate(records, 'MNL', 'sunday')?.id).toBe(10);
    expect(resolveDefaultTemplate(records, 'BNE', 'sunday')?.id).toBe(20);
  });
});

describe('v3-restore-templates', () => {
  async function migrate(): Promise<string> {
    expect(await runMigrateCli(['--env', 'preview', '--apply'], deps())).toBe(0);
    return backupPaths('pre-migration-')[0];
  }

  it('migrate then restore reproduces the original Rock state', async () => {
    seedLegacy();
    const original = fake.state();
    const backup = await migrate();
    expect(fake.state()).not.toEqual(original);

    const code = await runRestoreCli(['--env', 'preview', '--backup', backup, '--apply'], deps());

    expect(code).toBe(0);
    expect(fake.state()).toEqual(original);
    expect(lastReport().readBack).toEqual({ ok: true, diffs: [] });
  });

  it('restores pre-existing values and keeps attributes that existed before', async () => {
    seedLegacy();
    for (const a of Object.values(TEMPLATE_ATTRIBUTES)) fake.addAttribute(a.key, a.guid);
    const other = fake.addChannel('MNL // Christmas // Runsheet Master Template', 11);
    fake.setValue(other, TYPE, 'sunday');
    fake.setValue(other, DEFAULT, 'True');
    fake.setValue(10, NAME, 'Sunday');
    const original = fake.state();
    const backup = await migrate();

    expect(await runRestoreCli(['--env', 'preview', '--backup', backup, '--apply'], deps())).toBe(0);
    expect(fake.state()).toEqual(original);
  });

  it('writes a pre-restore backup before its first write', async () => {
    seedLegacy();
    const backup = await migrate();
    events = [];

    await runRestoreCli(['--env', 'preview', '--backup', backup, '--apply'], deps());

    expect(events[0]).toMatch(/^backup \/backups\/pre-restore-preview-/);
    expect(events.slice(1).length).toBeGreaterThan(0);
    const preRestore = JSON.parse(files.get(backupPaths('pre-restore-')[0])!);
    expect(preRestore.channels.find((c: any) => c.channelId === 10).values[DEFAULT]).toBe('True');
  });

  it('refuses to write without --apply', async () => {
    seedLegacy();
    const backup = await migrate();
    const state = fake.state();
    const writes = fake.writes().length;

    expect(await runRestoreCli(['--env', 'preview', '--backup', backup], deps())).toBe(0);

    expect(fake.writes()).toHaveLength(writes);
    expect(fake.state()).toEqual(state);
    expect(lastReport().mode).toBe('dry-run');
    expect(lastReport().plan.writes.length).toBeGreaterThan(0);
  });

  it('is idempotent', async () => {
    seedLegacy();
    const backup = await migrate();
    await runRestoreCli(['--env', 'preview', '--backup', backup, '--apply'], deps());
    const writes = fake.writes().length;

    expect(await runRestoreCli(['--env', 'preview', '--backup', backup, '--apply'], deps())).toBe(0);

    expect(fake.writes()).toHaveLength(writes);
    expect(lastReport().rockWrites).toBe(0);
  });

  it('keeps an attribute a template created after the migration still uses', async () => {
    seedLegacy();
    const backup = await migrate();
    const later = fake.addChannel('MNL // Youth // Runsheet Master Template', 40);
    fake.setValue(later, TYPE, 'youth');

    expect(await runRestoreCli(['--env', 'preview', '--backup', backup, '--apply'], deps())).toBe(0);

    expect(fake.valueOf(later, TYPE)).toBe('youth');
    expect(fake.valueOf(10, DEFAULT)).toBeNull();
    expect(lastReport().keptAttributes).toEqual([TYPE]);
    expect(fake.attributes.map((a) => a.Key)).toEqual([TYPE]);
  });

  it('recreates only what the backup had and drops attributes it did not have', async () => {
    fake.addAttribute(TYPE, TEMPLATE_ATTRIBUTES.type.guid);
    seedLegacy();
    const original = fake.state();
    const backup = await migrate();
    // All three attributes were deleted in Rock since.
    fake.attributes = [];
    fake.values.clear();

    expect(await runRestoreCli(['--env', 'preview', '--backup', backup, '--apply'], deps())).toBe(0);

    expect(fake.state()).toEqual(original);
    expect(lastReport().readBack).toEqual({ ok: true, diffs: [] });
  });

  it('requires --backup', async () => {
    expect(await runRestoreCli(['--env', 'preview', '--apply'], deps())).toBe(2);
    expect(fake.requests).toEqual([]);
  });

  type Mutation = [string, (backup: any) => void];
  const malformed: Mutation[] = [
    ['a wrong attribute GUID', (b) => (b.attributes[0].guid = '00000000-0000-0000-0000-000000000000')],
    ['a missing attribute', (b) => b.attributes.pop()],
    ['an unknown campus', (b) => (b.channels[0].campus = 'XYZ')],
    ['a campus that does not match the name', (b) => (b.channels[0].campus = 'BNE')],
    ['a non-numeric channel id', (b) => (b.channels[0].channelId = '10')],
    ['a duplicate channel id', (b) => b.channels.push({ ...b.channels[0] })],
    ['a channel id that is not a template in Rock', (b) => (b.channels[0].channelId = 30)],
    ['a foreign attribute value', (b) => (b.channels[0].values.Other = 'x')],
    ['a missing attribute value key', (b) => delete b.channels[0].values[TYPE]],
    ['empty values', (b) => (b.channels[0].values = {})],
    ['a non-string attribute value', (b) => (b.channels[0].values[TYPE] = 5)],
    ['a blank attribute value', (b) => (b.channels[0].values[TYPE] = '  ')],
    ['an empty attribute value', (b) => (b.channels[0].values[TYPE] = '')],
    ['a non-boolean existed', (b) => (b.attributes[0].existed = 'yes')],
    ['no channels array', (b) => delete b.channels],
    ['another environment', (b) => (b.env = 'prod')],
    ['another host', (b) => (b.rockHost = 'rock.favor.church')],
    ['another kind', (b) => (b.kind = 'something-else')],
  ];

  it.each(malformed)('refuses a backup with %s before any write', async (_label, mutate) => {
    seedLegacy();
    const path = await migrate();
    const backup = JSON.parse(files.get(path)!);
    mutate(backup);
    files.set('/backups/bad.json', JSON.stringify(backup));
    const writes = fake.writes().length;
    const state = fake.state();

    expect(await runRestoreCli(['--env', 'preview', '--backup', '/backups/bad.json', '--apply'], deps())).toBe(2);

    expect(fake.writes()).toHaveLength(writes);
    expect(fake.state()).toEqual(state);
    expect(backupPaths('pre-restore-')).toEqual([]);
  });

  it('refuses a backup file that is not JSON', async () => {
    files.set('/backups/bad.json', '{not json');
    expect(await runRestoreCli(['--env', 'preview', '--backup', '/backups/bad.json', '--apply'], deps())).toBe(2);
    expect(fake.writes()).toEqual([]);
  });
});
