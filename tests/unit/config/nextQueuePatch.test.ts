/**
 * @jest-environment jsdom
 *
 * Issue 604: Next 15.5.14 drops a server action that is added to its queue while a page change or a history step has
 * taken the place of a running one. patches/next@15.5.14.patch adds the correction Next 16 has. These tests fail
 * when the patch is not applied.
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

jest.mock('react-server-dom-webpack/client', () => ({}), { virtual: true });

const ROOT = path.resolve(__dirname, '../../..');
/* eslint-disable @typescript-eslint/no-var-requires */
const { createMutableActionQueue } = require('next/dist/client/components/app-router-instance');
const { ACTION_NAVIGATE, ACTION_RESTORE, ACTION_SERVER_ACTION } = require('next/dist/client/components/router-reducer/router-reducer-types');
/* eslint-enable @typescript-eslint/no-var-requires */

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('a server action added while the page changes', () => {
  const sent: string[] = [];
  let loaded: () => void = () => undefined;
  let answered: () => void = () => undefined;
  // One queue for the file: Next allows one per page.
  const queue = createMutableActionQueue({}, null);
  queue.action = async (state: unknown, action: { type: string; name?: string }) => {
    if (action.type === ACTION_SERVER_ACTION) {
      sent.push(action.name!);
      if (action.name === 'poll') await new Promise<void>((resolve) => (answered = resolve));
    }
    if (action.type === ACTION_NAVIGATE) await new Promise<void>((resolve) => (loaded = resolve));
    return state;
  };
  const add = (type: string, name?: string) => queue.dispatch({ type, name }, () => undefined);
  beforeEach(() => {
    sent.length = 0;
  });

  it('is sent once when a sheet writes its history step in the same moment', async () => {
    add(ACTION_SERVER_ACTION, 'poll');
    add(ACTION_RESTORE);
    add(ACTION_SERVER_ACTION, 'list');
    await wait(20);
    expect(sent).toEqual(['poll', 'list']);
    answered();
    await wait(20);
    expect(sent).toEqual(['poll', 'list']);
  });

  it('is sent once, in order, after another page has loaded', async () => {
    add(ACTION_SERVER_ACTION, 'poll');
    add(ACTION_NAVIGATE);
    add(ACTION_SERVER_ACTION, 'save');
    add(ACTION_SERVER_ACTION, 'delete');
    await wait(20);
    expect(sent).toEqual(['poll']);
    loaded();
    await wait(20);
    expect(sent).toEqual(['poll', 'save', 'delete']);
    answered();
    await wait(20);
    expect(sent).toEqual(['poll', 'save', 'delete']);
  });

  it('keeps an action that was waiting before the page change, and one added after it', async () => {
    add(ACTION_SERVER_ACTION, 'poll');
    add(ACTION_SERVER_ACTION, 'before');
    add(ACTION_NAVIGATE);
    add(ACTION_SERVER_ACTION, 'after');
    loaded();
    await wait(20);
    answered();
    await wait(20);
    expect(sent).toEqual(['poll', 'before', 'after']);
  });
});

describe('the patch', () => {
  it('belongs to exactly the Next version the app uses', () => {
    const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules/next/package.json'), 'utf8'));
    const { dependencies, scripts } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(dependencies.next).toBe('15.5.14');
    expect(version).toBe('15.5.14');
    expect(fs.readFileSync(path.join(ROOT, 'pnpm-workspace.yaml'), 'utf8')).toContain('next@15.5.14: patches/next@15.5.14.patch');
    expect(scripts.build).toMatch(/next build && node scripts\/check-next-patch\.mjs$/);
  });

  it.each(['dist/client', 'dist/esm/client'])('is in Next\'s %s files', (folder) => {
    const text = fs.readFileSync(path.join(ROOT, 'node_modules/next', folder, 'components/app-router-instance.js'), 'utf8');
    expect(text).toMatch(/newAction\.next = actionQueue\.pending\.next;[^;]*if \(actionQueue\.last === actionQueue\.pending\) \{\s*actionQueue\.last = newAction;/);
  });
});

describe('the check after the build', () => {
  const WITHOUT = '"navigate"===t.type?(e.pending.discarded=!0,o.next=e.pending.next,"server-action"===e.pending.payload.type&&(e.needsRefresh=!0),s({}))';
  const WITH = WITHOUT.replace('o.next=e.pending.next,', 'o.next=e.pending.next,e.last===e.pending&&(e.last=o),');
  const run = (files: string[], root = ROOT) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'next-patch-'));
    try {
      files.forEach((text, index) => fs.writeFileSync(path.join(folder, index + '.js'), text));
      return execFileSync(process.execPath, [path.join(root, 'scripts/check-next-patch.mjs'), folder], { encoding: 'utf8', stdio: 'pipe' });
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  };

  it('passes a build with the patch', () => {
    expect(run(['other()', WITH])).toContain('has the patch');
  });

  it.each([
    ['without the patch', [WITHOUT], /1 of 1 copies/],
    ['with the patch in only one of two files', [WITH, WITHOUT], /1 of 2 copies/],
    ['where the place cannot be found', ['other()'], /was not found in 1 built files/],
  ])('stops a build %s', (_name, files, words) => {
    expect(() => run(files)).toThrow(words);
  });

  it('also runs when the app is built through a linked folder', () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'next-patch-link-'));
    try {
      const linked = path.join(folder, 'app');
      fs.symlinkSync(ROOT, linked, 'dir');
      expect(() => run([WITHOUT], linked)).toThrow(/1 of 1 copies/);
      expect(run([WITH], linked)).toContain('has the patch');
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });
});
