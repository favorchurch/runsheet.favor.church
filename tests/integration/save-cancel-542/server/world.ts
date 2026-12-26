/**
 * The fake Rock of the section tests with a fake version store beside it, and the two ways a request
 * loses its answer. All data is made up.
 */
import { jest, expect } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { durationToStored } from '@/lib/v3/plan/duration';
import { rock, editor } from '../../sections255/rock';

export { rock, editor };

/**
 * A request and an answer, loosely typed, and saveDraft loaded only when called: with the change's
 * source taken away, a test then fails as a test rather than as a file that cannot be loaded.
 */
export type Draft = Record<string, any>;
export type Answer = any;
export const saveDraft = (input: Draft): Promise<Answer> => jest.requireActual<any>('@/server-actions/v3/plan/saveDraft').saveDraft(input);

export const ada = editor();
export const ben = { ...editor(), personId: 707, personIds: [707], contact: { id: 707, fullName: 'Ben Other' } };
export const signIn = (who: unknown) => jest.mocked(getRockSession).mockResolvedValue(who as never);

/** Narrows an answer to one that looked at the draft. */
export function answered(result: Answer) {
  if (result.status === 'failed') throw new Error(`failed: ${result.error}`);
  return result;
}
export const save = async (input: Draft) => answered(await saveDraft(input));
export const states = (result: Answer) => answered(result).items.map((item: any) => item.state);
export const entries = () => versions.flatMap((version) => version.entries);
export const summaries = () => entries().map((entry) => entry.summary as string);

/** Another person saves one cell, through the app, so the change log names them. */
export async function benSaves(itemId: number, field: string, value: string) {
  signIn(ben);
  const { saveField } = jest.requireActual<any>('@/server-actions/v3/plan/saveField');
  const result = await saveField({ channelId: SERVICE, itemId, field, baseValue: fields(itemId)[field] ?? '', value });
  expect(result.status).toBe('saved');
  signIn(ada);
}

interface Version {
  revision: number;
  entries: any[];
  snapshot: Record<string, unknown> | null;
  actor: { id: number; name: string };
}

interface Fault {
  /** Writes (Rock and the store's append) seen since the fault was set. */
  seen: number;
  /** Write n is applied, then its answer is lost. */
  lose?: number;
  /** Write n is applied, then nothing answers at all, as when the function is killed. */
  dieAfter?: number;
  dead: boolean;
  /** Requests that are refused without being applied. */
  refuse?: (method: string, url: string, body?: any) => boolean;
  /** Runs after each applied write. */
  after?: (method: string, url: string, body?: any) => void;
}

export const versions: Version[] = [];
export let fault: Fault = { seen: 0, dead: false };

export function heal(next: Omit<Fault, 'seen' | 'dead'> = {}) {
  fault = { seen: 0, dead: false, ...next };
}

const lost = () => new Error('The answer was lost.');

/** Rock holds one value for each attribute of an item: a second one is refused, so a repeat cannot add it. */
function assertOneValue(method: string, url: string, body: any) {
  if (method !== 'POST' || url !== '/AttributeValues') return;
  if (rock.values.some((v) => v.EntityId === body.EntityId && v.AttributeId === body.AttributeId)) throw new Error('Rock API error: 400 Duplicate value');
}

async function through<T>(method: string, url: string, body: unknown, run: () => Promise<T>): Promise<T> {
  if (fault.dead) throw lost();
  if (fault.refuse?.(method, url, body)) throw new Error('Rock API error: 500 Refused');
  assertOneValue(method, url, body);
  const result = await run();
  if (method === 'GET') return result;
  fault.after?.(method, url, body);
  const n = ++fault.seen;
  if (n === fault.dieAfter) fault.dead = true;
  if (fault.dead || n === fault.lose) throw lost();
  return result;
}

export const rockFetchMock = {
  rockGet: (url: string, params?: Record<string, any>) => through('GET', url, undefined, () => rock.get(url, params)),
  rockGetPublic: (url: string, params?: Record<string, any>) => through('GET', url, undefined, () => rock.get(url, params)),
  rockPost: (url: string, body?: unknown, params?: Record<string, any>) => through('POST', url, body, () => rock.post(url, body, params)),
  rockPatch: (url: string, body?: unknown) => through('PATCH', url, body, () => rock.patch(url, body)),
  rockDelete: (url: string) => through('DELETE', url, undefined, () => rock.delete(url)),
};

const changedAt = (revision: number) => new Date(Date.UTC(2026, 7, 16, 1, 0, revision)).toISOString();

const rowsOf = (version: Version) =>
  version.entries.map((entry, index) => ({
    id: version.revision * 1000 + index,
    channel_id: entry.channel_id,
    revision: version.revision,
    entry_index: index,
    actor_person_id: version.actor.id,
    actor_display_name: version.actor.name,
    changed_at: changedAt(version.revision),
    ...entry,
  }));

async function storeFetch(rawUrl: unknown, init?: { method?: string; body?: unknown }) {
  const url = String(rawUrl);
  const respond = (payload: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(payload) }) as Response;
  if (url.includes('/rpc/')) {
    return through('POST', 'store', undefined, async () => {
      const body = JSON.parse(String(init?.body));
      const version: Version = {
        revision: versions.length + 1,
        entries: body.p_entries.map((entry: any) => ({ channel_id: body.p_channel_id, ...entry })),
        snapshot: body.p_snapshot,
        actor: { id: body.p_actor_person_id, name: body.p_actor_display_name },
      };
      versions.push(version);
      return respond(rowsOf(version));
    });
  }
  return through('GET', 'store', undefined, async () => {
    const query = new URL(url).searchParams;
    const channel = Number(query.get('channel_id')?.replace('eq.', ''));
    const newest = <T extends { channel_id: number }>(rows: T[]) =>
      rows.filter((row) => row.channel_id === channel).reverse().slice(0, Number(query.get('limit') ?? rows.length));
    if (url.includes('change_log')) return respond(newest(versions.flatMap(rowsOf)));
    if (url.includes('version_snapshots')) {
      return respond(
        newest(
          versions
            .filter((version) => version.snapshot)
            .map((version) => ({ id: version.revision, channel_id: version.entries[0].channel_id, revision: version.revision, snapshot: version.snapshot })),
        ),
      );
    }
    return respond([]);
  });
}

export const SERVICE = 20;
export const id = (position: number) => SERVICE * 100 + position;
export const COUNTDOWN = id(1);
export const FAST_SONGS = id(2);
export const MEDLEY = id(3);
export const JOY = id(4);
export const SLOW_SONGS = id(5);
export const SLOW_ONE = id(6);
export const EXTRAS = id(7);
export const MESSAGE = id(8);

/** A fresh runsheet and an empty store. */
export function seed() {
  rock.reset();
  rock.seed(SERVICE, 'MNL Sunday Service // August 16, 2026 // 11AM');
  versions.length = 0;
  heal();
  process.env.RUNSHEET_V3_STORE_URL = 'https://store.test.invalid';
  process.env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY = 'made-up';
  process.env.RUNSHEET_V3_STORE_TABLE_PREFIX = 'test_v3_';
  global.fetch = storeFetch as unknown as typeof fetch;
}

/** A row's fields as a loaded plan holds them. */
export function fields(itemId: number): Record<string, string> {
  const value = (key: string) => rock.value(itemId, key) ?? '';
  const section = value('SECTION');
  return {
    ACTIVITYTITLE: value('ACTIVITYTITLE') || rock.items.get(itemId)!.Title,
    DURATION: durationToStored(Number(value('DURATION'))),
    SONGITEMID: value('SONGITEMID'),
    PLATFORM: value('PLATFORM'),
    AUDIO: value('AUDIO'),
    SIBLINGKEY: value('SIBLINGKEY'),
    ...(section ? { SECTION: section } : {}),
  };
}

export const order = () => rock.rows(SERVICE).map((row) => row.Id);
export const titles = () => rock.rows(SERVICE).map((row) => row.Title);

/** Every row in order with what it holds, ids left out: two runs that stored the same have the same. */
export const snapshot = () =>
  rock.rows(SERVICE).map((row) => {
    const { SIBLINGKEY: _lineage, ...held } = fields(row.Id);
    // As stored, not as a plan shows it: two forms of one duration are not the same rows.
    return { title: row.Title, pending: Boolean(row.ForeignKey?.startsWith('v3pend:')), ...held, DURATION: rock.value(row.Id, 'DURATION') };
  });

export function draft(changes: Draft): Draft {
  return { channelId: SERVICE, saveKey: 'draft-1', baseOrder: order(), fields: [], newRows: [], groups: [], moves: [], deletes: [], ...changes };
}

export const edit = (itemId: number, field: string, value: string) => ({ itemId, field, baseValue: fields(itemId)[field] ?? '', value });
export const removal = (itemId: number) => ({ itemId, baseFields: fields(itemId) });
