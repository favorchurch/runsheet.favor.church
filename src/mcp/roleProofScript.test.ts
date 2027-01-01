import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

/**
 * `scripts/mcp-role-proof.mjs`, run as it is run, against a made-up server on this machine. A module loaded before it
 * sends what it addresses to the preview host here instead, and says on stderr where each request was going.
 */
const PREVIEW = 'https://preview.runsheet.favor.church';
const SECRET = 'made-up-server-secret';
const BYPASS = 'made-up-bypass-secret';
const SCRIPT = path.join(process.cwd(), 'scripts/mcp-role-proof.mjs');
const NOT_FOUND = 'That service was not found, or you cannot see it.';
const NO_TEMPLATES = 'Only people who may start new services can see the templates.';

/** The tools of the made-up server, and the list each answers with. */
const LISTS: Record<string, string> = {
  runsheet_me: 'tools',
  runsheet_services: 'services',
  runsheet_order: 'segments',
  runsheet_service_details: 'activities',
  runsheet_changes: 'changes',
  runsheet_compare: 'services',
  runsheet_songs: 'songs',
  runsheet_planning_options: 'templates',
  runsheet_my_roster: 'assignments',
  runsheet_team_roster: 'teams',
};
const OF_A_SERVICE = ['runsheet_order', 'runsheet_service_details', 'runsheet_changes', 'runsheet_compare'];

type Seen = { url: string; authorization?: string; bypass?: string; body: string };
const seen: Seen[] = [];
let server: Server;
let local = '';

const passOf = (personId: number) => `made-up-pass-${personId}`;

const bodyOf = async (request: IncomingMessage) => {
  let text = '';
  for await (const chunk of request) text += chunk;
  return text;
};

/** Another server, which nothing may reach: where the made-up one tries to send the script on. */
let elsewhere: Server;
const reachedElsewhere: string[] = [];
let other = '';

/**
 * Person 1 has the tools and no service, 2 has no access, 3 is no test person, 4 breaks `/mcp`, 5 gets an answer that is not JSON, 6 has the
 * connection to `/mcp` cut, and at `/mcp` 7 is sent on to another server. 8 and 9 have services and
 * no planning, for 9 the songs fail, and 10 is not offered the songs. 11 has
 * no service, and is given an order all the same. 12 has no service, and the order fails for another reason. 13 may not
 * see the templates, for 14 they fail for another reason, and for 15 the songs are refused in the words about templates.
 */
beforeAll(async () => {
  elsewhere = createServer((request, response) => {
    reachedElsewhere.push(request.url!);
    response.end('{}');
  });
  await new Promise<void>((resolve) => elsewhere.listen(0, '127.0.0.1', resolve));
  other = `http://127.0.0.1:${(elsewhere.address() as AddressInfo).port}`;
  server = createServer(async (request, response) => {
    const body = await bodyOf(request);
    const bearer = request.headers.authorization;
    seen.push({ url: request.url!, authorization: bearer, bypass: request.headers['x-vercel-protection-bypass'] as string, body });
    const answer = (status: number, json: unknown) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json));
    if (request.url === '/api/mcp-auth/test-pass') {
      const { personId } = JSON.parse(body) as { personId: number };
      if (personId === 5) return response.writeHead(200).end(passOf(5));
      return personId === 3 || bearer !== `Bearer ${SECRET}` ? answer(404, {}) : answer(200, { access_token: passOf(personId) });
    }
    if (request.url === '/mcp') {
      if (bearer === `Bearer ${passOf(2)}`) return answer(403, { error: 'access_ended' });
      if (bearer === `Bearer ${passOf(4)}`) return answer(500, { error: passOf(4) });
      if (bearer === `Bearer ${passOf(6)}`) return request.socket.destroy();
      if (bearer === `Bearer ${passOf(7)}`) return response.writeHead(307, { location: `${other}/mcp` }).end();
      const { method, params } = JSON.parse(body) as { method: string; params?: { name: string; arguments: { serviceId?: number } } };
      const result = (json: object) => answer(200, { jsonrpc: '2.0', id: 1, result: json });
      const is = (...ids: number[]) => ids.some((id) => bearer === `Bearer ${passOf(id)}`);
      if (method === 'tools/list') {
        const offered = Object.keys(LISTS).filter((name) => !(is(8, 9) && name === 'runsheet_planning_options') && !(is(10) && name === 'runsheet_songs'));
        return result({ tools: offered.map((name) => ({ name })) });
      }
      const name = params?.name ?? '';
      if (name === 'runsheet_services') return result({ structuredContent: { services: is(1, 11, 12) ? [] : [{ serviceId: 5, name: 'Made-up name' }, { serviceId: 6 }] } });
      if ((is(13) && name === 'runsheet_planning_options') || (is(15) && name === 'runsheet_songs')) return result({ isError: true, content: [{ type: 'text', text: NO_TEMPLATES }] });
      const rightService = !OF_A_SERVICE.includes(name) || params?.arguments.serviceId === 5 || (is(11) && name === 'runsheet_order');
      if (LISTS[name] && rightService && !(is(9) && name === 'runsheet_songs') && !(is(14) && name === 'runsheet_planning_options')) return result({ structuredContent: { [LISTS[name]]: [1, 2, 3] } });
      const notThere = !rightService && !(is(12) && name === 'runsheet_order');
      return result({ isError: true, content: [{ type: 'text', text: notThere ? NOT_FOUND : 'Made-up reason' }] });
    }
    return answer(200, {});
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  local = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  for (const one of [server, elsewhere]) await new Promise<void>((resolve) => void one.close(() => resolve()));
});
beforeEach(() => {
  seen.splice(0);
  reachedElsewhere.splice(0);
});

function run(args: string[], env: Record<string, string> = { CRON_SECRET: SECRET }) {
  const toLocal = `
    const real = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const url = new URL(input);
      process.stderr.write('REQUEST ' + url.origin + '\\n');
      if (url.origin !== '${PREVIEW}') throw new Error('not the preview host');
      return real('${local}' + url.pathname, init);
    };`;
  const child = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(toLocal)}`, SCRIPT, ...args], {
    env: { PATH: process.env.PATH ?? '', ...env } as unknown as NodeJS.ProcessEnv,
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  child.stderr.on('data', (chunk) => (err += chunk));
  return new Promise<{ code: number | null; out: string; err: string }>((resolve) => child.on('close', (code) => resolve({ code, out, err })));
}

describe('mcp-role-proof', () => {
  it('prints each role and the counts, never a pass or a secret, and ends the passes it took', async () => {
    const { code, out, err } = await run([PREVIEW, 'campus-editor=1', 'no-role=2'], {
      CRON_SECRET: SECRET,
      VERCEL_AUTOMATION_BYPASS_SECRET: BYPASS,
    });
    // Without a service four of the tools are asked about one that is not there.
    const refused = ['order', 'service_details', 'changes', 'compare'].map((tool) => `${tool} refused`).join(', ');
    expect(out).toBe(
      `campus-editor: pass, 10 tools, me 3, services 0, ${refused}, songs 3, planning_options 3, my_roster 3, team_roster 3\n` +
        'no-role: pass, no access\n2 roles: 1 answered, 1 without access, 0 failed\n',
    );
    expect(code).toBe(0);
    for (const hidden of [SECRET, BYPASS, passOf(1), passOf(2)]) expect(out + err).not.toContain(hidden);
    // One list and ten questions for the first, the refused list for the second.
    expect(seen.map(({ url }) => url)).toEqual(
      [11, 1].flatMap((asked) => ['/api/mcp-auth/test-pass', ...Array(asked).fill('/mcp'), '/api/mcp-auth/revoke']),
    );
    expect(seen.every((request) => request.bypass === BYPASS)).toBe(true);
    expect(seen.filter(({ url }) => url === '/api/mcp-auth/revoke').map(({ body }) => body)).toEqual([
      `token=${passOf(1)}`,
      `token=${passOf(2)}`,
    ]);
    // The server secret goes to the test-pass address only.
    expect(seen.filter(({ authorization }) => authorization === `Bearer ${SECRET}`).map(({ url }) => url)).toEqual(
      Array(2).fill('/api/mcp-auth/test-pass'),
    );
  });

  it('counts what each reading tool gives, and fails when one does not answer or is missing, without printing what it said', async () => {
    const { code, out, err } = await run([PREVIEW, 'rostered=8', 'campus-viewer=9', 'campus-editor=10']);
    const line = (tools: number, songs: string, planning: string) =>
      `pass, ${tools} tools, me 3, services 2, order 3, service_details 3, changes 3, compare 3, songs ${songs}, planning_options ${planning}, my_roster 3, team_roster 3\n`;
    expect(out).toBe(
      `rostered: ${line(9, '3', 'not offered')}campus-viewer: ${line(9, 'FAILED', 'not offered')}campus-editor: ${line(9, 'MISSING', '3')}` +
        '3 roles: 1 answered, 0 without access, 2 failed\n',
    );
    expect(code).toBe(1);
    expect(out + err).not.toMatch(/Made-up (?:name|reason)/);
  });

  it('fails when a tool gives something for a service that is not there', async () => {
    const { code, out } = await run([PREVIEW, 'rostered=11']);
    expect(out).toContain('services 0, order FAILED, service_details refused');
    expect(code).toBe(1);
  });

  it('fails when a tool ends in another error than the refusal of a service that is not there', async () => {
    const { code, out, err } = await run([PREVIEW, 'rostered=12']);
    expect(out).toContain('services 0, order FAILED, service_details refused');
    expect(code).toBe(1);
    expect(out + err).not.toContain('Made-up reason');
  });

  it('counts the templates as refused for who may not start new services, and any other error of theirs as a failure', async () => {
    const { code, out } = await run([PREVIEW, 'campus-viewer=13']);
    expect(out).toContain('songs 3, planning_options refused, my_roster 3');
    expect(out).toContain('1 roles: 1 answered, 0 without access, 0 failed');
    expect(code).toBe(0);
    const other = await run([PREVIEW, 'campus-viewer=14', 'team-member=15']);
    expect(other.out).toContain('songs 3, planning_options FAILED, my_roster 3');
    expect(other.out).toContain('songs FAILED, planning_options 3, my_roster 3');
    expect(other.out).toContain('2 roles: 0 answered, 0 without access, 2 failed');
    expect(other.code).toBe(1);
    expect(out + other.out + other.err).not.toMatch(/Made-up reason|Only people who may/);
  });

  it('knows each refusal by the words the app gives it', () => {
    expect(readFileSync(path.join(process.cwd(), 'src/mcp/tools/step1/planningOptions.ts'), 'utf8')).toContain(`'${NO_TEMPLATES}'`);
    expect(readFileSync(SCRIPT, 'utf8')).toContain(`NO_TEMPLATES = '${NO_TEMPLATES}'`);
    expect(readFileSync(path.join(process.cwd(), 'src/mcp/appMcp.ts'), 'utf8')).toContain(`notFound: '${NOT_FOUND}'`);
    expect(readFileSync(SCRIPT, 'utf8')).toContain(`NOT_FOUND = '${NOT_FOUND}'`);
  });

  it('fails, without repeating what the server said, when a role gets no pass or no answer', async () => {
    const { code, out, err } = await run([PREVIEW, 'not-a-test-person=3', 'broken=4']);
    expect(out).toBe('not-a-test-person: no pass (404)\nbroken: pass, /mcp answered 500\n2 roles: 0 answered, 0 without access, 2 failed\n');
    expect(code).toBe(1);
    expect(out + err).not.toContain(passOf(4));
  });

  it.each([
    ['the answer is not JSON', 5, 'SyntaxError', false],
    ['the connection is cut', 6, 'TypeError', true],
    ['it is sent on to another server', 7, 'TypeError', true],
  ])('says only the kind of the error when %s', async (_what, personId, kind, tookPass) => {
    const { code, out, err } = await run([PREVIEW, `editor=${personId}`], { CRON_SECRET: SECRET, VERCEL_AUTOMATION_BYPASS_SECRET: BYPASS });
    expect(out).toBe(`editor: no answer (${kind})\n1 roles: 0 answered, 0 without access, 1 failed\n`);
    expect(code).toBe(1);
    for (const hidden of [SECRET, BYPASS, passOf(personId)]) expect(out + err).not.toContain(hidden);
    expect(reachedElsewhere).toEqual([]);
    // A pass that was taken is ended, whatever came after.
    expect(seen.filter(({ url }) => url === '/api/mcp-auth/revoke').map(({ body }) => body)).toEqual(
      tookPass ? [`token=${passOf(personId)}`] : [],
    );
  });

  it('does not print a secret that cannot be sent', async () => {
    const { code, out, err } = await run([PREVIEW, 'editor=1'], { CRON_SECRET: 'made-up\nsecret' });
    expect(out).toContain('editor: no answer (TypeError)');
    expect(code).toBe(1);
    expect(out + err).not.toContain('made-up');
    expect(seen).toEqual([]);
  });

  it.each([
    'https://runsheet.favor.church',
    'http://preview.runsheet.favor.church',
    'https://preview.runsheet.favor.church.example.test',
    'https://preview.runsheet.favor.church:8443',
    'https://user@preview.runsheet.favor.church',
    'https://preview.runsheet.favor.church@example.test',
    'preview.runsheet.favor.church',
  ])('sends nothing to %s', async (address) => {
    const { code, out, err } = await run([address, 'campus-editor=1']);
    expect(code).toBe(2);
    expect(out).toBe('');
    expect(err).not.toContain('REQUEST ');
    expect(seen).toEqual([]);
  });

  it.each([
    ['no roles', [PREVIEW]],
    ['a role with no id', [PREVIEW, 'campus-editor']],
    ['an id that is no number', [PREVIEW, `campus-editor=${SECRET}`]],
    ['a secret in place of a role', [PREVIEW, `CRON_SECRET=${SECRET}`]],
  ])('sends nothing for %s, and does not repeat it', async (_what, args) => {
    const { code, out, err } = await run(args);
    expect(code).toBe(2);
    expect(out + err).not.toContain(SECRET);
    expect(err).toContain('Usage:');
    expect(seen).toEqual([]);
  });

  it('sends nothing without the secret', async () => {
    const { code, err } = await run([PREVIEW, 'campus-editor=1'], {});
    expect(code).toBe(2);
    expect(err).toContain('CRON_SECRET');
    expect(seen).toEqual([]);
  });
});
