import 'server-only';

import type { LookupNotice } from '@/lib/v3/roster/leader/leaderTypes';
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
export async function rockRead(path: string, params: Params, noCache?: boolean): Promise<any> {
  try {
    return await rockGet(path, params, noCache);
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
    const batch = ((await rockRead(path, { $filter: filter, $select: select, $orderby: 'Id asc', $top: PAGE_SIZE }, noCache)) ||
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
 * for a while so each load does not repeat a call Rock will refuse.
 */
export async function readSoft<T>(
  path: string,
  notices: LookupNotice[],
  read: () => Promise<T>,
  fallback: T,
): Promise<T> {
  const call = `GET ${path}`;
  const remembered = refusedUntil.get(path);
  if (remembered && remembered.until > Date.now()) {
    notices.push({ call, status: remembered.status });
    return fallback;
  }
  try {
    return await read();
  } catch (error) {
    const status = refusalStatus(error);
    if (status !== null) refusedUntil.set(path, { until: Date.now() + REFUSED_LOOKUP_TTL_MS, status });
    notices.push({ call, status });
    console.warn(`[v3-leader-roster] optional lookup unavailable: ${call}`, error instanceof Error ? error.message.slice(0, 80) : error);
    return fallback;
  }
}
