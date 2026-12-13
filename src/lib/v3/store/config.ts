import { serverLog } from '@/lib/serverLog';
import type { V3StoreConfig, V3StoreTableNames } from './types';

/** Production table prefix. Only accepted at runtime when VERCEL_ENV is 'production'. */
export const PRODUCTION_V3_STORE_TABLE_PREFIX = 'runsheet_v3_';

const log = serverLog('v3Store');
const warnedReasons = new Set<string>();

/** Logs each distinct config warning once per process so per-request lookups do not spam logs. */
function warnOnce(reason: string): void {
  if (warnedReasons.has(reason)) return;
  warnedReasons.add(reason);
  log.warn(reason);
}

/** Test-only: forget which config warnings were already logged. */
export function resetV3StoreConfigWarningsForTests(): void {
  warnedReasons.clear();
}

const MAX_PREFIX_LENGTH = 29;
const PREFIX_PATTERN = /^[a-z][a-z0-9_]*$/;

/**
 * Validates and normalizes a SQL identifier prefix for V3 store objects.
 * There is no default: an empty prefix throws.
 * Always guarantees a lowercase snake_case prefix ending with `_`.
 */
export function normalizeTablePrefix(rawPrefix?: string | null): string {
  const trimmed = (rawPrefix ?? '').trim();
  if (!trimmed) {
    throw new Error('V3 store table prefix is required.');
  }

  const normalized = trimmed.endsWith('_') ? trimmed : `${trimmed}_`;
  if (normalized.length > MAX_PREFIX_LENGTH || !PREFIX_PATTERN.test(normalized)) {
    throw new Error(
      `Invalid V3 store table prefix "${rawPrefix}". Expected lowercase letters, digits, and underscores starting with a letter (max ${MAX_PREFIX_LENGTH} chars).`,
    );
  }

  return normalized;
}

/**
 * Builds every table and RPC name from the configured prefix so no unprefixed
 * identifier is ever referenced.
 */
export function buildV3StoreNames(rawPrefix?: string | null): V3StoreTableNames {
  const prefix = normalizeTablePrefix(rawPrefix);
  return {
    channelRevisions: `${prefix}channel_revisions`,
    changeLog: `${prefix}change_log`,
    versionSnapshots: `${prefix}version_snapshots`,
    seenMarkers: `${prefix}seen_markers`,
    presence: `${prefix}presence`,
    appendChangesRpc: `${prefix}append_changes`,
  };
}

function normalizeStoreUrl(rawUrl: string | undefined): string | null {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (parsed.search || parsed.hash) {
      return null;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/**
 * Parses V3 store configuration from environment variables.
 * Returns `null` when the store is not configured: missing URL or service role key,
 * missing or empty `RUNSHEET_V3_STORE_TABLE_PREFIX` (never falls back to the production
 * prefix), or the production prefix outside `VERCEL_ENV=production`.
 * Throws on a malformed prefix.
 */
export function parseV3StoreConfig(
  env: Record<string, string | undefined> = process.env,
): V3StoreConfig | null {
  const rawUrl = env.RUNSHEET_V3_STORE_URL?.trim() || env.SUPABASE_URL?.trim();
  const serviceRoleKey =
    env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY?.trim() ||
    env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    '';

  const url = normalizeStoreUrl(rawUrl);
  if (!url || !serviceRoleKey) {
    return null;
  }

  if (!env.RUNSHEET_V3_STORE_TABLE_PREFIX?.trim()) {
    warnOnce('RUNSHEET_V3_STORE_TABLE_PREFIX is unset or empty; V3 store is unavailable.');
    return null;
  }

  const tablePrefix = normalizeTablePrefix(env.RUNSHEET_V3_STORE_TABLE_PREFIX);
  if (tablePrefix === PRODUCTION_V3_STORE_TABLE_PREFIX && env.VERCEL_ENV !== 'production') {
    warnOnce(
      `Production V3 store prefix ${PRODUCTION_V3_STORE_TABLE_PREFIX} refused outside VERCEL_ENV=production; V3 store is unavailable.`,
    );
    return null;
  }

  return {
    url,
    serviceRoleKey,
    tablePrefix,
  };
}
