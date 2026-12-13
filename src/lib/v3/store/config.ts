import type { V3StoreConfig, V3StoreTableNames } from './types';

export const DEFAULT_V3_STORE_TABLE_PREFIX = 'runsheet_v3_';

const MAX_PREFIX_LENGTH = 29;
const PREFIX_PATTERN = /^[a-z][a-z0-9_]*$/;

/**
 * Validates and normalizes a SQL identifier prefix for V3 store objects.
 * Always guarantees a lowercase snake_case prefix ending with `_`.
 */
export function normalizeTablePrefix(rawPrefix?: string | null): string {
  const trimmed = (rawPrefix ?? '').trim();
  if (!trimmed) {
    return DEFAULT_V3_STORE_TABLE_PREFIX;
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
 * Returns `null` when the store is not configured (missing URL or service role key).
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

  const tablePrefix = normalizeTablePrefix(env.RUNSHEET_V3_STORE_TABLE_PREFIX);
  return {
    url,
    serviceRoleKey,
    tablePrefix,
  };
}
