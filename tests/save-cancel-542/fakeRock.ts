/**
 * Rock and the version store over HTTP, for the real screens: the in-memory Rock of the section tests, the few
 * reads that decide who the signed-in person is, and a version store that keeps what is appended. All data is made up.
 * It runs in the test's own process, so a test reads what was written straight from it.
 */
import http from 'http';
import { rock } from '../integration/sections255/rock';

export { rock };

/** A made-up Rock administrator: may edit every campus. */
export const PERSON = { id: 505, firstName: 'Ada', lastName: 'Editor', email: 'ada@example.test', campusId: 1 };
const ADMIN_GROUP = 2;

/** One entry per version appended to the store. */
export const versions: Array<{ channelId: number; entries: unknown[]; snapshot?: unknown }> = [];

/** Every write that reached Rock or the version store. */
export const writes = () => [...rock.writes().map((request) => `${request.method} ${request.url}`), ...versions.map((version) => `version ${version.channelId}`)];

async function access(path: string, filter: string): Promise<unknown[] | null> {
  if (path === '/People') {
    return filter.includes(`Id eq ${PERSON.id} `)
      ? [{ Id: PERSON.id, FirstName: PERSON.firstName, LastName: PERSON.lastName, Email: PERSON.email, PrimaryCampusId: PERSON.campusId, PrimaryAliasId: 9505 }]
      : [];
  }
  if (path === '/GroupMembers') {
    return filter.startsWith(`PersonId eq ${PERSON.id} `) ? [{ Id: 1, GroupId: ADMIN_GROUP, GroupRoleId: 1, GroupTypeId: 1, GroupMemberStatus: 1 }] : [];
  }
  if (path === '/Groups') {
    if (/GroupTypeId eq 1$/.test(filter)) return [{ Id: ADMIN_GROUP, GroupTypeId: 1, Name: 'Rock Administrators', ParentGroupId: null }];
    return [...filter.matchAll(/\bId eq (\d+)/g)].map(([, id]) => ({ Id: Number(id), CampusId: PERSON.campusId, IsActive: true }));
  }
  if (path === '/GroupTypeRoles') return [{ Id: 1, Name: 'Leader', IsLeader: true }];
  if (path === '/PersonAlias') return [];
  return null;
}

async function answerRock(method: string, path: string, params: Record<string, string>, body: unknown): Promise<unknown> {
  if (method === 'GET') return (await access(path, params.$filter ?? '')) ?? (await rock.get(path, params));
  if (method === 'POST') return rock.post(path, body, params);
  if (method === 'PATCH') return rock.patch(path, body);
  if (method === 'DELETE') return rock.delete(path);
  return null;
}

/** Appends are versions, and a service's versions can be read back; every other read or write finds nothing. */
function answerStore(path: string, params: URLSearchParams, body: any): unknown {
  if (path.endsWith('version_snapshots')) {
    const channelId = Number(params.get('channel_id')?.replace('eq.', ''));
    return versions
      .map((version, index) => ({ id: index + 1, channel_id: version.channelId, revision: index + 1, actor_person_id: PERSON.id, actor_display_name: PERSON.firstName, created_at: new Date().toISOString(), summary: '', snapshot: version.snapshot }))
      .filter((version) => version.channel_id === channelId)
      .reverse();
  }
  if (!path.includes('/rpc/') || !Array.isArray(body?.p_entries)) return [];
  versions.push({ channelId: body.p_channel_id, entries: body.p_entries, snapshot: body.p_snapshot });
  const revision = versions.length;
  return body.p_entries.map((entry: object, index: number) => ({
    id: revision * 1000 + index,
    channel_id: body.p_channel_id,
    revision,
    entry_index: index,
    actor_person_id: body.p_actor_person_id,
    actor_display_name: body.p_actor_display_name,
    changed_at: new Date().toISOString(),
    ...entry,
  }));
}

export function startFake(port: number): Promise<() => Promise<void>> {
  const server = http.createServer((request, response) => {
    let text = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => (text += chunk));
    request.on('end', () => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const body = text ? JSON.parse(text) : undefined;
      const respond = (status: number, value: unknown) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(value ?? null));
      };
      if (url.pathname.startsWith('/store/')) return respond(200, answerStore(url.pathname, url.searchParams, body));
      const path = url.pathname.replace(/^\/api/, '');
      answerRock(request.method ?? 'GET', path, Object.fromEntries(url.searchParams), body).then(
        (value) => respond(200, value),
        (error: Error) => respond(/404/.test(error.message) ? 404 : 500, { Message: error.message }),
      );
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () =>
      resolve(
        () =>
          new Promise<void>((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      ),
    );
  });
}
