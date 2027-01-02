/** Made-up tools of steps 2, 3 and 4 that ask for a yes, the records they change, and an app around them. */
import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { ROCK_PERSON_FOUND_CLAIM, ROCK_PERSON_ID_CLAIM, ROCK_PERSON_IDS_CLAIM } from '@/auth0-hooks/server/claims';
import * as confirmRoute from '@/app/connect-ai/confirm/[id]/route';
import { appMcp } from './appMcp';
import { assertCallerMayWrite, createAppMcp, type AppMcp, type AppPorts, type GuideSource, type McpTool } from './kernel/app-mcp';
import { runsheetPorts } from './ports';
import { emailOf, PEOPLE, type MadeUpPerson, type Role } from './testPeople';

export const ORIGIN = 'https://runsheet.example.test';
export const [FIRST, SECOND] = [11, 12];
const NEW_TITLE = 'Made-up new title';

/** The sign-in of a made-up person, as Auth0 gives it. */
export function userOf(role: string | null | undefined): Record<string, unknown> | null {
  if (!role) return null;
  const person: MadeUpPerson = PEOPLE[role as Role];
  return {
    sub: `auth0|made-up-${role}`,
    email: emailOf(role as Role),
    email_verified: true,
    [ROCK_PERSON_ID_CLAIM]: person.id,
    [ROCK_PERSON_FOUND_CLAIM]: true,
    [ROCK_PERSON_IDS_CLAIM]: [person.id, ...(person.secondId ? [person.secondId] : [])],
  };
}

const recordOf = (id: number) => `ContentChannelItems/${id}`;
const named = (name: string) => ({ name, title: 'Made up', description: 'A tool of these tests only.', visibleTo: () => true, parse: (raw: unknown) => raw });
const inputSchema = { type: 'object' as const, properties: { id: { type: 'integer', description: 'An activity.' } }, required: ['id'] };

/** The made-up records, with every write that landed on them, and the tools that write. */
export function madeUpChanges() {
  const titles = new Map([FIRST, SECOND].map((id) => [id, `Made-up title ${id}`]));
  const writes: string[] = [];
  const write = async (method: 'PATCH' | 'DELETE', id: number) => {
    const landed = await assertCallerMayWrite({ method, record: recordOf(id) });
    writes.push(`${method} ${recordOf(id)}`);
    if (method === 'DELETE') titles.delete(id);
    else titles.set(id, NEW_TITLE);
    landed();
  };
  const asks = (name: string, step: number, kind: 'setting' | 'delete' | 'email'): McpTool<CallerSession> => {
    const method = kind === 'delete' ? 'DELETE' : 'PATCH';
    return {
      ...named(name),
      step,
      class: kind,
      inputSchema,
      preview: async ({ id }: { id: number }) => ({
        summary: `Change activity ${id}`,
        lines: [`${titles.get(id)} changes`],
        recipients: [],
        count: 1,
        seen: [{ record: recordOf(id), title: `Activity ${id}`, fields: { Title: titles.get(id) ?? null } }],
        creates: [],
      }),
      locks: ({ id }: { id: number }) => [recordOf(id)],
      apply: ({ id }: { id: number }) => write(method, id),
      readBack: async ({ id }: { id: number }) => (titles.get(id) === (method === 'DELETE' ? undefined : NEW_TITLE) ? 'as asked' : 'different'),
    };
  };
  const tools: McpTool<CallerSession>[] = [
    {
      ...named('runsheet_test_edit'),
      step: 2,
      class: 'edit',
      inputSchema,
      run: async ({ id }: { id: number }) => {
        await write('PATCH', id);
        return { text: 'edited', data: {}, screen: {} };
      },
    },
    asks('runsheet_test_ask', 2, 'setting'),
    asks('runsheet_test_setting', 3, 'setting'),
    asks('runsheet_test_delete', 4, 'delete'),
    asks('runsheet_test_email', 4, 'email'),
  ];

  const held = new Set<string>();
  /** The app's own ports, with these records behind the write, the lock and the re-read. */
  const ports = (): AppPorts<CallerSession> => ({
    ...runsheetPorts(),
    redisPrefix: `made-up-${randomUUID()}:mcp:`,
    run: (session, work, opts) => runAsCaller(session, work, { fresh: opts?.fresh }),
    lock: async (keys, work) => {
      if (keys.some((key) => held.has(key))) return { held: false };
      keys.forEach((key) => held.add(key));
      try {
        return { held: true, value: await work() };
      } finally {
        keys.forEach((key) => held.delete(key));
      }
    },
    reread: async (record) => {
      const title = titles.get(Number(record.split('/')[1]));
      return title === undefined ? null : { Title: title };
    },
  });
  return { titles, writes, tools, ports, held };
}

type Signed = {
  signedIn<T>(person: string | null, work: () => Promise<T>): Promise<T>;
  takeRoleAway(person: string): void;
};

/** An app with these tools. Its confirm page is the one behind the real address: each request goes through the route. */
export function askingApp(
  signed: Signed,
  options: { ports: AppPorts<CallerSession>; tools: McpTool<CallerSession>[]; guides?: GuideSource[]; now?: () => number },
) {
  const made = createAppMcp({ instructions: 'Made up for this test.', version: '0.0.0', log: () => undefined, waitMs: 50, ...options });
  const confirm: AppMcp['confirm'] = (request, id) => {
    jest.spyOn(appMcp(), 'confirm').mockImplementation(made.confirm);
    return confirmRoute[request.method as 'GET' | 'POST'](request, { params: Promise.resolve({ id }) });
  };
  return { origin: ORIGIN, mcp: made.mcp, signIn: made.signIn, confirm, ...signed };
}
