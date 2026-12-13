import { describe, expect, it } from '@jest/globals';
import {
  buildV3StoreNames,
  DEFAULT_V3_STORE_TABLE_PREFIX,
  normalizeTablePrefix,
  parseV3StoreConfig,
} from './config';

describe('V3 store config & table prefix', () => {
  it('defaults to runsheet_v3_ when prefix is omitted or blank', () => {
    expect(normalizeTablePrefix()).toBe(DEFAULT_V3_STORE_TABLE_PREFIX);
    expect(normalizeTablePrefix('')).toBe(DEFAULT_V3_STORE_TABLE_PREFIX);
    expect(normalizeTablePrefix('   ')).toBe(DEFAULT_V3_STORE_TABLE_PREFIX);
  });

  it('appends trailing underscore when missing and accepts valid lowercase prefixes', () => {
    expect(normalizeTablePrefix('favor_v3')).toBe('favor_v3_');
    expect(normalizeTablePrefix('favor_v3_')).toBe('favor_v3_');
    expect(normalizeTablePrefix('a1_b2')).toBe('a1_b2_');
  });

  it('rejects invalid or unsafe prefixes', () => {
    expect(() => normalizeTablePrefix('Runsheet_V3_')).toThrow(/Invalid V3 store table prefix/);
    expect(() => normalizeTablePrefix('123_prefix')).toThrow(/Invalid V3 store table prefix/);
    expect(() => normalizeTablePrefix('bad-prefix')).toThrow(/Invalid V3 store table prefix/);
    expect(() => normalizeTablePrefix('x; DROP TABLE users;--')).toThrow(/Invalid V3 store table prefix/);
    expect(() => normalizeTablePrefix('a'.repeat(30))).toThrow(/Invalid V3 store table prefix/);
    expect(normalizeTablePrefix('a'.repeat(28))).toBe(`${'a'.repeat(28)}_`);
  });

  it('builds every table and RPC name using only the configured prefix', () => {
    const names = buildV3StoreNames('staging_rs');
    for (const value of Object.values(names)) {
      expect(value.startsWith('staging_rs_')).toBe(true);
    }
    expect(names).toEqual({
      channelRevisions: 'staging_rs_channel_revisions',
      changeLog: 'staging_rs_change_log',
      versionSnapshots: 'staging_rs_version_snapshots',
      seenMarkers: 'staging_rs_seen_markers',
      presence: 'staging_rs_presence',
      appendChangesRpc: 'staging_rs_append_changes',
    });
  });

  it('returns null when URL or service role key is missing or URL is invalid', () => {
    expect(parseV3StoreConfig({})).toBeNull();
    expect(parseV3StoreConfig({ RUNSHEET_V3_STORE_URL: 'https://example.supabase.co' })).toBeNull();
    expect(parseV3StoreConfig({ RUNSHEET_V3_STORE_SERVICE_ROLE_KEY: 'secret-key' })).toBeNull();
    expect(
      parseV3StoreConfig({
        RUNSHEET_V3_STORE_URL: 'ftp://example.supabase.co',
        RUNSHEET_V3_STORE_SERVICE_ROLE_KEY: 'secret-key',
      }),
    ).toBeNull();
    expect(
      parseV3StoreConfig({
        RUNSHEET_V3_STORE_URL: 'not-a-url',
        RUNSHEET_V3_STORE_SERVICE_ROLE_KEY: 'secret-key',
      }),
    ).toBeNull();
    expect(
      parseV3StoreConfig({
        RUNSHEET_V3_STORE_URL: 'https://v3.supabase.co?foo=bar',
        RUNSHEET_V3_STORE_SERVICE_ROLE_KEY: 'secret-key',
      }),
    ).toBeNull();
    expect(
      parseV3StoreConfig({
        RUNSHEET_V3_STORE_URL: 'https://v3.supabase.co#section',
        RUNSHEET_V3_STORE_SERVICE_ROLE_KEY: 'secret-key',
      }),
    ).toBeNull();
  });

  it('falls back to SUPABASE_* when primary env vars are whitespace-only', () => {
    expect(
      parseV3StoreConfig({
        RUNSHEET_V3_STORE_URL: '   ',
        SUPABASE_URL: 'https://fallback.supabase.co',
        RUNSHEET_V3_STORE_SERVICE_ROLE_KEY: '   ',
        SUPABASE_SERVICE_ROLE_KEY: 'svc-fallback',
      }),
    ).toEqual({
      url: 'https://fallback.supabase.co',
      serviceRoleKey: 'svc-fallback',
      tablePrefix: 'runsheet_v3_',
    });
  });

  it('parses RUNSHEET_V3_STORE_* env vars and falls back to SUPABASE_* env vars', () => {
    expect(
      parseV3StoreConfig({
        RUNSHEET_V3_STORE_URL: 'https://v3.supabase.co///',
        RUNSHEET_V3_STORE_SERVICE_ROLE_KEY: '  svc-key-1  ',
        RUNSHEET_V3_STORE_TABLE_PREFIX: 'custom_rs',
      }),
    ).toEqual({
      url: 'https://v3.supabase.co',
      serviceRoleKey: 'svc-key-1',
      tablePrefix: 'custom_rs_',
    });

    expect(
      parseV3StoreConfig({
        SUPABASE_URL: 'https://fallback.supabase.co/',
        SUPABASE_SERVICE_ROLE_KEY: 'svc-key-2',
      }),
    ).toEqual({
      url: 'https://fallback.supabase.co',
      serviceRoleKey: 'svc-key-2',
      tablePrefix: 'runsheet_v3_',
    });
  });
});
