import 'server-only';

import { callerWantsFreshReads } from '@/auth0-hooks/server/callerSession';

import type { LeaderRefusal, LookupNotice } from '@/lib/v3/roster/leader/leaderTypes';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { MAX_PAGES, PAGE_SIZE, RockPagingLimitError } from '@/server-actions/v3/roster/rockMyRoster';

/**
 * Rock refused the app's key (401 or 403) on a read. Carries the call, so a
 * refused read reaches the leader as a refusal naming it and never as an empty list.
 */
export class LeaderRockRefused extends Error {
  constructor(
    public readonly call: string,
    public readonly status: number,
  ) {
    super(`Rock refused ${call} (${status})`);
    this.name = 'LeaderRockRefused';
  }
}

const refusedMessage = (call: string) => `Rock refused ${call}. Message the app's admin.`;

/** The typed refusal a leader read returns when Rock refuses the app's key on `call`. */
export function refusedFailure(call: string, status: number): LeaderRefusal {
  return { ok: false, kind: 'refused', call, status, error: refusedMessage(call) };
}

/** 401 or 403 from Rock, whether it arrives as a RockHttpError or as the access resolver's plain message. */
export function refusalStatus(error: unknown): number | null {
  if (!(error instanceof Error)) return null;
  const status = (error as { status?: unknown }).status;
  if (status === 401 || status === 403) return status;
  const m = /^Rock API error:? (401|403)\b/.exec(error.message);
  return m ? Number(m[1]) : null;
}

type Params = Record<string, string | number | boolean>;

/** A Rock GET whose 401 or 403 is thrown as a LeaderRockRefused naming `GET <path>`. */
export async function rockRead(path: string, params: Params, noCache?: boolean, options?: { mustBeList: true }): Promise<any> {
  try {
    return await rockGet(path, params, noCache, options);
  } catch (error) {
    const status = refusalStatus(error);
    if (status !== null) throw new LeaderRockRefused(`GET ${path}`, status);
    throw error;
  }
}

/**
 * Every row of a list read. Rock sends no continuation link, so this pages by
 * key (`Id asc`, `$top`, `Id gt <last>`) and throws RockPagingLimitError past
 * MAX_PAGES instead of returning a silently partial list.
 */
export async function readAll(
  path: string,
  query: { filter: string; select: string },
  noCache?: boolean,
): Promise<any[]> {
  const select = /(^|,)Id(,|$)/.test(query.select) ? query.select : `Id,${query.select}`;
  const rows: any[] = [];
  let lastId: number | null = null;
  for (let page = 0; page <= MAX_PAGES; page++) {
    const filter: string = lastId === null ? query.filter : `(${query.filter}) and Id gt ${lastId}`;
    const batch = ((await rockRead(path, { $filter: filter, $select: select, $orderby: 'Id asc', $top: PAGE_SIZE }, noCache, { mustBeList: true })) ||
      []) as any[];
    if (batch.length === 0) return rows;
    if (page === MAX_PAGES) throw new RockPagingLimitError(path);
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return rows;
    const next = Number(batch[batch.length - 1]?.Id);
    if (!Number.isInteger(next) || (lastId !== null && next <= lastId)) throw new RockPagingLimitError(path);
    lastId = next;
  }
  throw new RockPagingLimitError(path);
}

/** Rock's OData rejects expression trees over 100 nodes, so id lists are read ten at a time. */
const OR_CHUNK_SIZE = 10;

export async function readByIds(
  path: string,
  ids: readonly number[],
  select: string,
  options: { property?: string; extraFilter?: string; noCache?: boolean } = {},
): Promise<any[]> {
  const unique = [...new Set(ids)].filter((id) => Number.isInteger(id) && id > 0);
  const property = options.property ?? 'Id';
  const batches: number[][] = [];
  for (let i = 0; i < unique.length; i += OR_CHUNK_SIZE) batches.push(unique.slice(i, i + OR_CHUNK_SIZE));
  const pages = await Promise.all(
    batches.map((batch) => {
      const ors = batch.map((id) => `${property} eq ${id}`).join(' or ');
      return readAll(
        path,
        { filter: options.extraFilter ? `(${ors}) and ${options.extraFilter}` : ors, select },
        options.noCache,
      );
    }),
  );
  return pages.flat();
}

/** Whether a group row is switched on. Only an active group gives access; a row that does not say is a failed read, never "on" or "off". */
export function groupIsActive(group: { IsActive?: unknown }): boolean {
  if (typeof group.IsActive !== 'boolean') throw new Error('Rock did not say whether a group is active');
  return group.IsActive;
}

/** How long a controller that refused the key is skipped. A new Rock grant shows up within this time. */
export const REFUSED_LOOKUP_TTL_MS = 10 * 60_000;
const refusedUntil = new Map<string, { until: number; status: number }>();

export function clearLeaderRefusedLookupsForTests(): void {
  refusedUntil.clear();
}

/**
 * A read that only decorates the answer (position names). It fails soft as the
 * personal roster's lookups do: the failure is logged, the fallback used, and a
 * notice recorded so the result says what was left out. A refusal is remembered
 * for a while so each load does not repeat a call Rock will refuse. It is
 * remembered under `memoryKey`, so a lookup whose refusal must not switch off
 * another read of the same controller passes its own.
 */
export async function readSoft<T>(
  path: string,
  notices: LookupNotice[],
  read: () => Promise<T>,
  fallback: T,
  memoryKey: string = path,
): Promise<T> {
  const call = `GET ${path}`;
  // Two lookups of one controller in a request are one notice.
  const note = (status: number | null) => {
    if (!notices.some((n) => n.call === call && n.status === status)) notices.push({ call, status });
  };
  const fresh = callerWantsFreshReads();
  const remembered = fresh ? undefined : refusedUntil.get(memoryKey);
  if (remembered && remembered.until > Date.now()) {
    note(remembered.status);
    return fallback;
  }
  try {
    return await read();
  } catch (error) {
    const status = refusalStatus(error);
    if (!fresh && status !== null) refusedUntil.set(memoryKey, { until: Date.now() + REFUSED_LOOKUP_TTL_MS, status });
    note(status);
    console.warn(`[v3-leader-roster] optional lookup unavailable: ${call}`, error instanceof Error ? error.message.slice(0, 80) : error);
    return fallback;
  }
}
