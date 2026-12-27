import { describe, expect, it, jest } from '@jest/globals';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { postRunsheetChannel, withEventFill } from './eventChannelCreate';
import { rockGet, rockPatch, rockPost } from './rockFetch';

jest.mock('./rockFetch', () => ({ rockGet: jest.fn(), rockPatch: jest.fn(), rockPost: jest.fn() }));

/**
 * Every request in src that writes, by file. A file is here because it calls `assertCallerMayWrite` before them, or
 * because it never runs inside a request. A new write needs the check first, then its count here.
 */
const CHECKED: Record<string, number> = {
  'server-actions/eventSuggestions.ts': 5,
  'server-actions/internal/rockContentUpload.ts': 1,
  'server-actions/internal/rockFetch.ts': 1,
  'server-actions/v3/internal/postgrestClient.ts': 1,
};
/** A command line tool with its own key. No request reaches it. */
const OUTSIDE_A_REQUEST: Record<string, number> = { 'lib/v3/templates/cli.ts': 1 };

const SRC = join(__dirname, '../..');
const TEST_ONLY = /(^|\/)(__tests__|__fixtures__|fixtures|testing)\/|\.(test|testkit)\.|(^|\/)testRock\.ts$/;

const sources = (): [string, string][] =>
  readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .map((path) => relative(SRC, join(SRC, path)))
    // A route folder can be named like a file, so only files are read.
    .filter((path) => /\.(ts|tsx|js)$/.test(path) && !TEST_ONLY.test(path) && statSync(join(SRC, path)).isFile())
    .map((path) => [path, readFileSync(join(SRC, path), 'utf8')]);

const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, '');

/** The text between a call's brackets. */
function argumentsFrom(code: string, open: number): string {
  let depth = 0;
  for (let at = open; at < code.length; at += 1) {
    if (code[at] === '(') depth += 1;
    if (code[at] === ')' && --depth === 0) return code.slice(open + 1, at);
  }
  return code.slice(open + 1);
}

/** A `fetch` that is not plainly a GET or a HEAD. One to this app's own `/api/` is a browser asking the server. */
function writingFetches(code: string): number {
  return [...code.matchAll(/(?<![\w$])fetch(?:Impl)?\(/g)].filter((found) => {
    const args = argumentsFrom(code, found.index + found[0].length - 1);
    if (/^\s*['"`]\/api\//.test(args)) return false;
    if (/\bmethod\b(?!\s*:\s*['"](GET|HEAD)['"])/.test(args)) return true;
    // Options held in a variable could say anything.
    return /,\s*[A-Za-z_$][\w$.]*\s*,?\s*$/.test(args);
  }).length;
}

/** Supabase writes, in the files that hold a Supabase client. */
const supabaseWrites = (code: string): number =>
  /getSupabaseServerClient\(|createClient\(.*serviceRole|from '@supabase\/supabase-js'/.test(code)
    ? (code.match(/\.(insert|update|upsert|delete)\(/g) ?? []).length
    : 0;

/** What is wrong with these sources: a write outside the lists, or a Rock write that is not rockFetch's. */
function unchecked(files: [string, string][]): string[] {
  const found: string[] = [];
  const expected = { ...CHECKED, ...OUTSIDE_A_REQUEST };
  for (const [path, source] of files) {
    const code = withoutComments(source);
    const writes = writingFetches(code) + supabaseWrites(code);
    if (writes !== (expected[path] ?? 0)) found.push(`${path}: ${writes} writing requests, ${expected[path] ?? 0} listed`);
    // rockPost and the rest are checked because they are rockFetch. Another of the same name would not be.
    const usesRockWrite = /(?<![\w$.])rock(Post|Patch|Put|Delete)\(/.test(code);
    if (usesRockWrite && path !== 'server-actions/internal/rockFetch.ts' && !/from '(@\/server-actions\/internal|\.)\/rockFetch'/.test(code)) {
      found.push(`${path}: a Rock write that does not come from rockFetch`);
    }
    if (/\bsendBeacon\b|\bXMLHttpRequest\b|from '(axios|node:https?)'/.test(code)) found.push(`${path}: another way to send a request`);
  }
  return found;
}

describe('every request that writes', () => {
  it('passes a checked place', () => {
    const files = sources();
    expect(unchecked(files)).toEqual([]);
    for (const path of Object.keys(CHECKED)) {
      expect([path, files.find(([file]) => file === path)?.[1].includes('assertCallerMayWrite()')]).toEqual([path, true]);
    }
  });

  it.each([
    ['a fetch with a writing method', "await fetch(url, { method: 'POST' });"],
    ['a fetch with a method in a variable', 'await fetch(url, { method, headers });'],
    ['a fetch with options in a variable', 'await fetch(url, options);'],
    ['a Supabase write', "import { getSupabaseServerClient } from 'x';\ngetSupabaseServerClient().from('t').upsert(row);"],
    ['a Rock write from somewhere else', "import { rockPost } from './mine';\nawait rockPost('/People', {});"],
    ['another client', "import axios from 'axios';"],
  ])('fails for %s in a new place', (_case, source) => {
    expect(unchecked([['server-actions/new.ts', source]])).not.toEqual([]);
  });

  it('fails for one more write in a listed file', () => {
    const two = "await fetch(a, { method: 'POST' });\nawait fetch(b, { method: 'DELETE' });";
    expect(unchecked([['server-actions/internal/rockContentUpload.ts', two]])).toHaveLength(1);
  });

  it.each(["await fetch(url);", "await fetch(url, { method: 'GET' });", "await fetch('/api/thing', { method: 'POST' });"])(
    'lets %s be',
    (source) => {
      expect(unchecked([['server-actions/new.ts', source]])).toEqual([]);
    },
  );
});

describe('making a runsheet channel for a caller in the read lane', () => {
  const caller = { personId: 1, personIds: [1] } as CallerSession;
  const identity = { guid: '00000000-0000-4000-8000-000000000001', eventId: '1', fillToken: 1 };

  it('is refused with no request, no look for a half-made channel and no retry', async () => {
    const fill = jest.fn(async () => ({ success: true }));

    await expect(runAsCaller(caller, () => postRunsheetChannel('A title', identity))).rejects.toThrow('Rock writes are not available');
    await expect(runAsCaller(caller, () => withEventFill(identity, 9, fill))).rejects.toThrow('Rock writes are not available');

    expect(fill).not.toHaveBeenCalled();
    for (const request of [rockGet, rockPost, rockPatch]) expect(request).not.toHaveBeenCalled();
  });
});
