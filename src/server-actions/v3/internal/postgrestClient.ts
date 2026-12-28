import 'server-only';

import { assertCallerMayWrite } from '@/auth0-hooks/server/callerSession';
import { serverLog } from '@/lib/serverLog';
import { parseV3StoreConfig } from '@/lib/v3/store/config';
import type { V3StoreConfig } from '@/lib/v3/store/types';

const log = serverLog('v3Store');
const REQUEST_TIMEOUT_MS = 10_000;

export class V3StoreHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'V3StoreHttpError';
    this.status = status;
  }
}

export function getV3StoreConfig(): V3StoreConfig | null {
  try {
    return parseV3StoreConfig(process.env);
  } catch (error) {
    log.error(
      'Invalid V3 store configuration; treating store as unavailable:',
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

export function isV3StoreConfigured(): boolean {
  return getV3StoreConfig() !== null;
}

export interface PostgrestRequestOptions {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  /** Path under `/rest/v1/` (e.g. `runsheet_v3_change_log` or `rpc/runsheet_v3_append_changes`). */
  path: string;
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  prefer?: string;
}

/**
 * Issues an authenticated service-role request against the Supabase PostgREST API.
 * Never logs the service role key or request/response bodies that could carry sensitive data.
 */
export async function postgrestRequest<T>(
  config: V3StoreConfig,
  options: PostgrestRequestOptions,
): Promise<T> {
  if (options.method !== 'GET') assertCallerMayWrite({ method: options.method, path: options.path });
  const searchParams = new URLSearchParams();
  if (options.query) {
    for (const [key, value] of Object.entries(options.query)) {
      if (value !== undefined) {
        searchParams.append(key, String(value));
      }
    }
  }

  const queryString = searchParams.toString();
  const normalizedPath = options.path.replace(/^\/+/, '');
  const url = queryString
    ? `${config.url}/rest/v1/${normalizedPath}?${queryString}`
    : `${config.url}/rest/v1/${normalizedPath}`;

  const headers: Record<string, string> = {
    apikey: config.serviceRoleKey,
    Authorization: `Bearer ${config.serviceRoleKey}`,
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.prefer) {
    headers.Prefer = options.prefer;
  }

  const response = await fetch(url, {
    method: options.method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const text = await response.text();
  if (!response.ok) {
    log.error(`PostgREST ${options.method} /rest/v1/${normalizedPath} failed with ${response.status}`);
    throw new V3StoreHttpError(
      response.status,
      `V3 store request failed with status ${response.status}.`,
    );
  }

  if (!text || !text.trim()) {
    return null as T;
  }

  return JSON.parse(text) as T;
}
