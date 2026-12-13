import { beforeEach, describe, expect, it } from '@jest/globals';
import type { CliDeps } from '@/lib/v3/templates/cli';
import { TEMPLATE_ATTRIBUTES } from '@/lib/v3/templates/model';
import { FakeRock } from '@/lib/v3/templates/testing/fakeRock';
import { runMigrateCli } from '../../../scripts/v3-migrate-templates';
import { runRestoreCli } from '../../../scripts/v3-restore-templates';

const PREVIEW_URL = 'https://rock-preview.favor.church/api';
const TYPE = TEMPLATE_ATTRIBUTES.type.key;
const DEFAULT = TEMPLATE_ATTRIBUTES.isDefault.key;
const NAME = TEMPLATE_ATTRIBUTES.name.key;

let fake: FakeRock;
let files: Map<string, string>;
let logs: string[];
let clock: number;

function deps(): CliDeps {
  return {
    env: { ROCK_API_URL: PREVIEW_URL, ROCK_API_KEY: 'test-key' },
    fetch: fake.fetchFor(PREVIEW_URL),
    now: () => new Date(Date.UTC(2026, 11, 13, 8, 0, clock++)),
    log: (line) => logs.push(line),
    writeFile: async (path, content) => {
      if (files.has(path)) throw new Error(`EEXIST ${path}`);
      files.set(path, content);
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

/** Pre-V3 Rock with one master for MNL and one for BNE. */
function seedLegacy() {
  fake.addChannel('MNL // Runsheet Master Template', 10);
  fake.addChannel('BNE // Runsheet Master Template', 20);
  fake.addChannel('BNE // Runsheet Master Template', 21);
}

async function migrate(): Promise<string> {
  expect(await runMigrateCli(['--env', 'preview', '--apply'], deps())).toBe(0);
  return [...files.keys()].find((p) => p.includes('/pre-migration-'))!;
}

function restoreArgs(backup: string): string[] {
  return ['--env', 'preview', '--backup', backup, '--apply'];
}

/** Non-GET requests issued from index `from` on. */
function writesFrom(from: number) {
  return fake.requests.slice(from).filter((r) => r.method !== 'GET');
}

beforeEach(() => {
  fake = new FakeRock();
  files = new Map();
  logs = [];
  clock = 0;
});

describe('restore clears values by deleting their AttributeValue rows', () => {
  it('migrate then restore deletes the four cleared rows and never posts an empty value', async () => {
    seedLegacy();
    const original = fake.state();
    const backup = await migrate();
    const from = fake.requests.length;

    expect(await runRestoreCli(restoreArgs(backup), deps())).toBe(0);

    const writes = writesFrom(from);
    expect(writes.filter((r) => r.method === 'POST' && r.path.startsWith('/ContentChannels/AttributeValue/'))).toEqual([]);
    expect(writes.filter((r) => r.method === 'DELETE' && r.path.startsWith('/AttributeValues/'))).toHaveLength(4);
    expect(fake.state()).toEqual(original);
    expect(lastReport().readBack).toEqual({ ok: true, diffs: [] });
  });

  it('a restore that stops part way resumes with only the writes still needed', async () => {
    seedLegacy();
    const original = fake.state();
    const backup = await migrate();
    expect(await runRestoreCli(['--env', 'preview', '--backup', backup], deps())).toBe(0);
    const fullPlan = lastReport().plan.writes.length;
    expect(fullPlan).toBe(4);

    let mutations = 0;
    fake.beforeRequest = (request) => {
      if (request.method !== 'GET' && ++mutations === 2) throw new Error('Rock API error: 500 boom');
    };
    expect(await runRestoreCli(restoreArgs(backup), deps())).toBe(1);
    expect(fake.valueOf(10, TYPE)).toBeNull();
    expect(fake.valueOf(10, DEFAULT)).toBe('True');

    fake.beforeRequest = null;
    expect(await runRestoreCli(restoreArgs(backup), deps())).toBe(0);
    const resumed = lastReport().plan.writes.map((w: any) => [w.channelId, w.key]);
    expect(resumed).toHaveLength(fullPlan - 1);
    expect(resumed).not.toContainEqual([10, TYPE]);
    expect(fake.state()).toEqual(original);
    expect(lastReport().readBack).toEqual({ ok: true, diffs: [] });
  });

  it('a value Rock loses out of band before the resume is not deleted again', async () => {
    seedLegacy();
    const original = fake.state();
    const backup = await migrate();
    expect(await runRestoreCli(['--env', 'preview', '--backup', backup], deps())).toBe(0);
    const fullPlan = lastReport().plan.writes.length;

    let mutations = 0;
    fake.beforeRequest = (request) => {
      if (request.method !== 'GET' && ++mutations === 2) throw new Error('Rock API error: 500 boom');
    };
    expect(await runRestoreCli(restoreArgs(backup), deps())).toBe(1);
    // 10 DEFAULT still holds True; its row disappears before the resume.
    fake.values.get(fake.attributes.find((a) => a.Key === DEFAULT)!.Id)!.delete(10);

    fake.beforeRequest = null;
    const from = fake.requests.length;
    expect(await runRestoreCli(restoreArgs(backup), deps())).toBe(0);

    expect(lastReport().plan.writes).toHaveLength(fullPlan - 2);
    expect(writesFrom(from).filter((r) => r.method === 'DELETE' && r.path.startsWith('/AttributeValues/'))).toHaveLength(2);
    expect(fake.state()).toEqual(original);
    expect(lastReport().readBack).toEqual({ ok: true, diffs: [] });
  });

  it('an empty stored value and a missing value row both count as no value', async () => {
    seedLegacy();
    const original = fake.state();
    const backup = await migrate();
    fake.setValue(10, TYPE, '');
    const from = fake.requests.length;

    expect(await runRestoreCli(restoreArgs(backup), deps())).toBe(0);

    expect(lastReport().plan.writes.map((w: any) => [w.channelId, w.key])).not.toContainEqual([10, TYPE]);
    expect(writesFrom(from).filter((r) => r.method === 'DELETE' && r.path.startsWith('/AttributeValues/'))).toHaveLength(3);
    expect(lastReport().readBack).toEqual({ ok: true, diffs: [] });
    expect(fake.state()).toEqual(original);
  });

  it('keeps the attribute a template created after the migration still uses', async () => {
    seedLegacy();
    const backup = await migrate();
    const later = fake.addChannel('MNL // Christmas // Runsheet Master Template', 40);
    fake.setValue(later, NAME, 'Christmas');

    expect(await runRestoreCli(restoreArgs(backup), deps())).toBe(0);

    expect(fake.valueOf(later, NAME)).toBe('Christmas');
    expect(fake.valueOf(10, DEFAULT)).toBeNull();
    expect(lastReport().keptAttributes).toEqual([NAME]);
    expect(lastReport().readBack).toEqual({ ok: true, diffs: [] });
  });
});
