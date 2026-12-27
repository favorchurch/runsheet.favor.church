import { describe, expect, it, jest } from '@jest/globals';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as ts from 'typescript';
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

/** Every node of a file, read by the compiler, so that nothing in a string or a comment is taken for code. */
function nodesOf(path: string, source: string): ts.Node[] {
  const nodes: ts.Node[] = [];
  const visit = (node: ts.Node) => {
    nodes.push(node);
    node.forEachChild(visit);
  };
  visit(ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true));
  return nodes;
}

const FETCH = /^fetch(Impl)?$/;

const calledName = ({ expression }: ts.CallExpression): string => {
  if (ts.isIdentifier(expression)) return expression.text;
  return ts.isPropertyAccessExpression(expression) ? expression.name.text : '';
};

/** Options written out, spreads and all, that name no other method than GET or HEAD. */
function namesOnlyReads(options: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(options)) return namesOnlyReads(options.expression);
  if (ts.isConditionalExpression(options)) return namesOnlyReads(options.whenTrue) && namesOnlyReads(options.whenFalse);
  return (
    ts.isObjectLiteralExpression(options) &&
    options.properties.every((property) => {
      if (ts.isSpreadAssignment(property)) return namesOnlyReads(property.expression);
      if (property.name?.getText().replace(/['"]/g, '') !== 'method') return true;
      return ts.isPropertyAssignment(property) && /^['"](GET|HEAD)['"]$/.test(property.initializer.getText());
    })
  );
}

/** Only an address written out, or options written out with no other method than GET or HEAD, is plainly a read. */
function plainlyReads([url, options]: readonly ts.Expression[]): boolean {
  const written = url && (ts.isStringLiteralLike(url) || ts.isTemplateExpression(url));
  // One to this app's own `/api/` is a browser asking the server.
  if (written && /^.\/api\//.test(url.getText())) return true;
  // A lone variable could be a Request that carries its own method.
  return options ? namesOnlyReads(options) : Boolean(written);
}

function writingRequests(nodes: ts.Node[]): number {
  const holdsSupabase = nodes.some(
    (node) =>
      (ts.isImportDeclaration(node) && /@supabase\/supabase-js/.test(node.moduleSpecifier.getText()) && !node.importClause?.isTypeOnly) ||
      (ts.isCallExpression(node) && calledName(node) === 'getSupabaseServerClient'),
  );
  return nodes.filter((node) => {
    // `fetch` handed on under another name is a request this cannot follow.
    if (ts.isVariableDeclaration(node)) return Boolean(node.initializer && /^((window|globalThis|self)\.)?fetch$/.test(node.initializer.getText()));
    if (!ts.isCallExpression(node)) return false;
    if (FETCH.test(calledName(node))) return !plainlyReads(node.arguments);
    return holdsSupabase && ts.isPropertyAccessExpression(node.expression) && /^(insert|update|upsert|delete)$/.test(calledName(node));
  }).length;
}

/** rockPost and the rest are checked because they are rockFetch. Another of the same name would not be. */
function foreignRockWrite(path: string, nodes: ts.Node[]): boolean {
  if (path === 'server-actions/internal/rockFetch.ts') return false;
  const fromRockFetch = nodes
    .filter(ts.isImportDeclaration)
    .filter((node) => /^'(@\/server-actions\/internal|\.)\/rockFetch'$/.test(node.moduleSpecifier.getText()))
    .map((node) => node.importClause?.getText() ?? '')
    .join(' ');
  return nodes.some((node) => {
    if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return false;
    const name = node.expression.text;
    return /^rock(Post|Patch|Put|Delete)$/.test(name) && !new RegExp(`\\b${name}\\b`).test(fromRockFetch);
  });
}

const otherSender = (node: ts.Node) =>
  (ts.isIdentifier(node) && /^(sendBeacon|XMLHttpRequest)$/.test(node.text)) ||
  (ts.isImportDeclaration(node) && /^'(axios|(node:)?https?)'$/.test(node.moduleSpecifier.getText()));

/** What is wrong with these sources: a write outside the lists, or a Rock write that is not rockFetch's. */
function unchecked(files: [string, string][]): string[] {
  const found: string[] = [];
  const expected = { ...CHECKED, ...OUTSIDE_A_REQUEST };
  for (const [path, source] of files) {
    const nodes = nodesOf(path, source);
    const writes = writingRequests(nodes);
    if (writes !== (expected[path] ?? 0)) found.push(`${path}: ${writes} writing requests, ${expected[path] ?? 0} listed`);
    if (foreignRockWrite(path, nodes)) found.push(`${path}: a Rock write that does not come from rockFetch`);
    if (nodes.some(otherSender)) found.push(`${path}: another way to send a request`);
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
    ['a fetch with spread options', 'await fetch(url, { ...options, body });'],
    ['a fetch with options from a call', "await fetch(url, buildInit('POST'));"],
    ['a fetch of a request', "const made = new Request(url, { method: 'POST' });\nawait fetch(made);"],
    ['a fetch under another name', "const send = fetch;\nawait send(url, { method: 'POST' });"],
    ['a write after a string that looks like a comment', "const any = '*/*';\nawait fetch(url, { method: 'POST' });\n/** doc */"],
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

  it.each([
    "await fetch('https://example.test/thing');",
    "await fetch(url, { method: 'GET' });",
    "await fetch(url, { ...(fresh ? { cache: 'no-store' } : {}) });",
    "await fetch('/api/thing', { method: 'POST' });",
  ])(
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
