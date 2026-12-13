import fs from 'fs';
import path from 'path';
import { describe, expect, it } from '@jest/globals';
import { buildV3StoreNames, PRODUCTION_V3_STORE_TABLE_PREFIX } from './config';
import { buildV3StoreDdl } from './ddl';

describe('V3 store DDL', () => {
  it('keeps db/v3/001_v3_store.sql in exact sync with buildV3StoreDdl()', () => {
    const sqlPath = path.resolve(process.cwd(), 'db/v3/001_v3_store.sql');
    const diskSql = fs.readFileSync(sqlPath, 'utf8');
    expect(diskSql).toBe(buildV3StoreDdl(PRODUCTION_V3_STORE_TABLE_PREFIX));
  });

  it('is idempotent and uses only the configured prefix for every object', () => {
    const prefix = 'favor_stage_';
    const ddl = buildV3StoreDdl(prefix);
    const names = buildV3StoreNames(prefix);

    // No default prefix leaks when a custom prefix is configured
    expect(ddl).not.toContain('runsheet_v3_');

    // Every table is created with IF NOT EXISTS
    const tables = [
      names.channelRevisions,
      names.changeLog,
      names.versionSnapshots,
      names.seenMarkers,
      names.presence,
    ];
    for (const table of tables) {
      expect(ddl).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`);
      expect(ddl).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
      expect(ddl).toContain(`REVOKE ALL ON TABLE public.${table} FROM PUBLIC, anon, authenticated;`);
      expect(ddl).toContain(`GRANT ALL ON TABLE public.${table} TO service_role;`);
    }

    // All CREATE TABLE / CREATE INDEX / CREATE FUNCTION statements are idempotent
    const createTableMatches = ddl.match(/CREATE TABLE\b(?! IF NOT EXISTS)/gi);
    const createIndexMatches = ddl.match(/CREATE (?:UNIQUE )?INDEX\b(?! IF NOT EXISTS)/gi);
    const createFunctionMatches = ddl.match(/CREATE\s+FUNCTION\b/gi);
    expect(createTableMatches).toBeNull();
    expect(createIndexMatches).toBeNull();
    expect(createFunctionMatches).toBeNull();

    // Every public.<identifier> referenced in DDL uses only the configured prefix
    const publicRefs = Array.from(ddl.matchAll(/\bpublic\.([a-z0-9_]+)/g), (m) => m[1]);
    expect(publicRefs.length).toBeGreaterThan(0);
    for (const identifier of publicRefs) {
      expect(identifier.startsWith(prefix)).toBe(true);
    }

    // Every index name uses only the configured prefix
    const indexNames = Array.from(
      ddl.matchAll(/CREATE (?:UNIQUE )?INDEX IF NOT EXISTS ([a-z0-9_]+)/g),
      (m) => m[1],
    );
    expect(indexNames.length).toBeGreaterThan(0);
    for (const indexName of indexNames) {
      expect(indexName.startsWith(prefix)).toBe(true);
    }

    // Function is idempotent and granted only to service_role
    expect(ddl).toContain(`CREATE OR REPLACE FUNCTION public.${names.appendChangesRpc}(`);
    expect(ddl).toContain(
      `REVOKE ALL ON FUNCTION public.${names.appendChangesRpc}(integer, integer, text, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;`,
    );
    expect(ddl).toContain(
      `GRANT EXECUTE ON FUNCTION public.${names.appendChangesRpc}(integer, integer, text, jsonb, jsonb, text) TO service_role;`,
    );
  });

  it('enables RLS with no anon or authenticated policies (service role only) and redacts GUID-keyed preacher notes in SQL', () => {
    const ddl = buildV3StoreDdl();
    expect(ddl).not.toMatch(/CREATE\s+POLICY/i);
    expect(ddl).not.toMatch(/GRANT\b[^\n]*\bTO\s+anon\b/i);
    expect(ddl).not.toMatch(/GRANT\b[^\n]*\bTO\s+authenticated\b/i);
    expect(ddl).toContain("= 'b69f2184210144b484e3d6b63b6ce151'");

    // Longest generated index name stays within PostgreSQL's 63-byte identifier limit at max prefix length
    const maxPrefixDdl = buildV3StoreDdl('a'.repeat(28));
    const maxIndexNames = Array.from(
      maxPrefixDdl.matchAll(/CREATE (?:UNIQUE )?INDEX IF NOT EXISTS ([a-z0-9_]+)/g),
      (m) => m[1],
    );
    for (const name of maxIndexNames) {
      expect(name.length).toBeLessThanOrEqual(63);
    }
  });
});
