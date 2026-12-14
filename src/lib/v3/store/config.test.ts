import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  buildV3StoreNames,
  normalizeTablePrefix,
  parseV3StoreConfig,
  PRODUCTION_V3_STORE_TABLE_PREFIX,
  resetV3StoreConfigWarningsForTests,
} from './config';

const BASE_ENV = {
  RUNSHEET_V3_STORE_URL: 'https://v3.supabase.co',
  RUNSHEET_V3_STORE_SERVICE_ROLE_KEY: 'svc-key',
};

describe('V3 store config & table prefix', () => {
  let warnSpy: ReturnType<typeof jest.spyOn>;

  beforeEach(() => {
    resetV3StoreConfigWarningsForTests();
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('has no default prefix: normalizeTablePrefix throws when omitted or blank', () => {
    expect(() => normalizeTablePrefix()).toThrow(/prefix is required/);
    expect(() => normalizeTablePrefix('')).toThrow(/prefix is required/);
    expect(() => normalizeTablePrefix('   ')).toThrow(/prefix is required/);
    expect(() => buildV3StoreNames()).toThrow(/prefix is required/);
  });

  it('returns null and warns once when RUNSHEET_V3_STORE_TABLE_PREFIX is unset', () => {
    expect(parseV3StoreConfig({ ...BASE_ENV })).toBeNull();
    expect(parseV3StoreConfig({ ...BASE_ENV, VERCEL_ENV: 'production' })).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0]?.[1])).toMatch(/RUNSHEET_V3_STORE_TABLE_PREFIX is unset or empty/);
  });

  it('returns null and warns when RUNSHEET_V3_STORE_TABLE_PREFIX is empty or whitespace', () => {
    expect(parseV3StoreConfig({ ...BASE_ENV, RUNSHEET_V3_STORE_TABLE_PREFIX: '' })).toBeNull();
    expect(parseV3StoreConfig({ ...BASE_ENV, RUNSHEET_V3_STORE_TABLE_PREFIX: '   ' })).toBeNull();
    expect(
      parseV3StoreConfig({ ...BASE_ENV, RUNSHEET_V3_STORE_TABLE_PREFIX: '', VERCEL_ENV: 'production' }),
    ).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it.each([['preview'], ['development'], [undefined]])(
    'refuses the production prefix when VERCEL_ENV is %s',
    (vercelEnv) => {
      for (const prefix of ['runsheet_v3_', 'runsheet_v3', '  runsheet_v3_  ']) {
        expect(
          parseV3StoreConfig({ ...BASE_ENV, RUNSHEET_V3_STORE_TABLE_PREFIX: prefix, VERCEL_ENV: vercelEnv }),
        ).toBeNull();
      }
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(String(warnSpy.mock.calls[0]?.[1])).toMatch(/refused outside VERCEL_ENV=production/);
    },
  );

  it('accepts the production prefix only when VERCEL_ENV is production', () => {
    for (const prefix of [PRODUCTION_V3_STORE_TABLE_PREFIX, 'runsheet_v3', '  runsheet_v3_  ']) {
      expect(
        parseV3StoreConfig({ ...BASE_ENV, RUNSHEET_V3_STORE_TABLE_PREFIX: prefix, VERCEL_ENV: 'production' }),
      ).toEqual({ url: 'https://v3.supabase.co', serviceRoleKey: 'svc-key', tablePrefix: 'runsheet_v3_' });
    }
    expect(
      parseV3StoreConfig({ ...BASE_ENV, RUNSHEET_V3_STORE_TABLE_PREFIX: 'runsheet_v3_', VERCEL_ENV: 'Production' }),
    ).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it('accepts a non-production prefix on preview without warning', () => {
    expect(
      parseV3StoreConfig({ ...BASE_ENV, RUNSHEET_V3_STORE_TABLE_PREFIX: 'preview_v3', VERCEL_ENV: 'preview' }),
    ).toEqual({ url: 'https://v3.supabase.co', serviceRoleKey: 'svc-key', tablePrefix: 'preview_v3_' });
    expect(warnSpy).not.toHaveBeenCalled();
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
        RUNSHEET_V3_STORE_TABLE_PREFIX: 'stage_v3',
        RUNSHEET_V3_STORE_URL: '   ',
        SUPABASE_URL: 'https://fallback.supabase.co',
        RUNSHEET_V3_STORE_SERVICE_ROLE_KEY: '   ',
        SUPABASE_SERVICE_ROLE_KEY: 'svc-fallback',
      }),
    ).toEqual({
      url: 'https://fallback.supabase.co',
      serviceRoleKey: 'svc-fallback',
      tablePrefix: 'stage_v3_',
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
        RUNSHEET_V3_STORE_TABLE_PREFIX: 'stage_v3_',
      }),
    ).toEqual({
      url: 'https://fallback.supabase.co',
      serviceRoleKey: 'svc-key-2',
      tablePrefix: 'stage_v3_',
    });
  });
});
