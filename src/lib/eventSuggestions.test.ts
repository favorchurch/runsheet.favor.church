import { describe, expect, it } from '@jest/globals';
import { readFileSync, readdirSync, statSync } from 'fs';
import path from 'path';
import {
  buildSuggestionDedupeKey,
  eventSuggestionsTableName,
  isSuggestionId,
  normalizeEventSuggestionInput,
  resolveSupabasePrefix,
  isStalledAccept,
  STALLED_ACCEPT_MS,
  toEventSuggestion,
  type EventSuggestionInput,
} from './eventSuggestions';

const ROOT = path.resolve(__dirname, '..', '..');
const base: EventSuggestionInput = { campus: 'MNL', title: 'Leaders Night', date: '2026-12-20', sessionTimes: ['7PM'] };

describe('isStalledAccept', () => {
  const now = Date.parse('2026-12-13T12:00:00Z');
  const ago = (ms: number) => new Date(now - ms).toISOString();

  it.each([
    ['accepted, no ids, old', { status: 'accepted', created_runsheet_ids: [], resolved_at: ago(STALLED_ACCEPT_MS) }, true],
    ['accepted, ids stored, old', { status: 'accepted', created_runsheet_ids: [501], resolved_at: ago(STALLED_ACCEPT_MS * 6) }, false],
    ['accepted, no ids, recent', { status: 'accepted', created_runsheet_ids: [], resolved_at: ago(STALLED_ACCEPT_MS - 1000) }, false],
    ['accepted, no resolved_at', { status: 'accepted', created_runsheet_ids: [], resolved_at: null }, false],
    ['pending', { status: 'pending', created_runsheet_ids: [], resolved_at: ago(STALLED_ACCEPT_MS * 6) }, false],
    ['dismissed', { status: 'dismissed', created_runsheet_ids: [], resolved_at: ago(STALLED_ACCEPT_MS * 6) }, false],
  ] as Array<[string, Record<string, unknown>, boolean]>)('%s -> %p', (_label, row, expected) => {
    expect(isStalledAccept(row as any, now)).toBe(expected);
  });
});

describe('resolveSupabasePrefix', () => {
  it('has no default: unset or blank is refused', () => {
    expect(resolveSupabasePrefix(undefined)).toBeNull();
    expect(resolveSupabasePrefix('')).toBeNull();
    expect(resolveSupabasePrefix('  ')).toBeNull();
  });

  it('accepts runsheet_ prefixes of lowercase letters, digits and underscores', () => {
    expect(resolveSupabasePrefix('runsheet_preview_')).toBe('runsheet_preview_');
    expect(resolveSupabasePrefix('runsheet_')).toBe('runsheet_');
  });

  it.each(['public_', 'Runsheet_', 'runsheet', 'runsheet_x;drop table y', 'runsheet_a-b', 'runsheet_"x', 'runsheet_' + 'a'.repeat(20)])(
    'rejects unsafe prefix %p',
    (raw) => {
      expect(resolveSupabasePrefix(raw)).toBeNull();
    },
  );

  it('builds the table name and refuses an unsafe prefix', () => {
    expect(eventSuggestionsTableName('runsheet_preview_')).toBe('runsheet_preview_event_suggestions');
    expect(() => eventSuggestionsTableName('x; drop')).toThrow();
  });
});

describe('normalizeEventSuggestionInput', () => {
  it('normalizes, de-duplicates and sorts session times', () => {
    const result = normalizeEventSuggestionInput({ ...base, title: '  Leaders   Night ', sessionTimes: ['7:00 pm', '9AM', '7PM'] });
    expect(result).toEqual({
      ok: true,
      value: {
        campus: 'MNL',
        title: 'Leaders Night',
        eventDate: '2026-12-20',
        sessions: ['9AM', '7PM'],
        venue: null,
        source: 'runsheet',
        sourceRef: null,
        dedupeKey: 'MNL|2026-12-20|leaders night',
      },
    });
  });

  it.each<[string, Partial<EventSuggestionInput>]>([
    ['unknown campus', { campus: 'XYZ' as any }],
    ['empty title', { title: '  ' }],
    ['title with //', { title: 'A // B' }],
    ['title for another campus', { title: 'BNE Leaders Night' }],
    ['invalid date', { date: '2026-02-30' }],
    ['no sessions', { sessionTimes: [] }],
    ['invalid time', { sessionTimes: ['25PM'] }],
    ['too many sessions', { sessionTimes: Array.from({ length: 13 }, (_, i) => `${(i % 12) + 1}:${i < 12 ? '00' : '30'}AM`) }],
    ['unknown source', { source: 'web' as any }],
  ])('rejects %s', (_label, patch) => {
    expect(normalizeEventSuggestionInput({ ...base, ...patch }).ok).toBe(false);
  });

  it('keeps a rock source and its reference', () => {
    const result = normalizeEventSuggestionInput({ ...base, source: 'rock', sourceRef: ' 900 ', venue: 'Main Hall' });
    expect(result.ok && [result.value.source, result.value.sourceRef, result.value.venue]).toEqual(['rock', '900', 'Main Hall']);
  });
});

describe('buildSuggestionDedupeKey', () => {
  it('ignores case, punctuation and a leading campus code', () => {
    expect(buildSuggestionDedupeKey('MNL', '2026-12-20', 'MNL Leaders-Night!')).toBe(
      buildSuggestionDedupeKey('MNL', '2026-12-20', 'leaders night'),
    );
  });

  it('separates campuses and dates', () => {
    const key = buildSuggestionDedupeKey('MNL', '2026-12-20', 'Leaders Night');
    expect(buildSuggestionDedupeKey('BNE', '2026-12-20', 'Leaders Night')).not.toBe(key);
    expect(buildSuggestionDedupeKey('MNL', '2026-12-21', 'Leaders Night')).not.toBe(key);
  });
});

it('maps a stored row to the client shape', () => {
  const row = {
    id: '00000000-0000-4000-8000-000000000001',
    campus: 'MNL' as const,
    title: 'Leaders Night',
    event_date: '2026-12-20',
    sessions: ['7PM'],
    venue: null,
    source: 'rock' as const,
    source_ref: '900',
    dedupe_key: 'k',
    status: 'accepted' as const,
    suggested_by_person_id: 1,
    resolved_by_person_id: 2,
    created_runsheet_ids: [10, 11],
    created_at: 'c',
    updated_at: 'u',
    resolved_at: 'r',
  };
  expect(toEventSuggestion(row)).toEqual({
    id: row.id,
    campus: 'MNL',
    title: 'Leaders Night',
    date: '2026-12-20',
    sessions: ['7PM'],
    venue: null,
    source: 'rock',
    sourceRef: '900',
    status: 'accepted',
    suggestedByPersonId: 1,
    resolvedByPersonId: 2,
    createdRunsheetIds: [10, 11],
    createdAt: 'c',
    updatedAt: 'u',
    resolvedAt: 'r',
  });
  expect(isSuggestionId(row.id)).toBe(true);
  expect(isSuggestionId('1 or 1=1')).toBe(false);
});

describe('checked-in Supabase SQL', () => {
  const preview = readFileSync(path.join(ROOT, 'supabase/runsheet_preview_event_suggestions.sql'), 'utf8');
  const prod = readFileSync(path.join(ROOT, 'supabase/runsheet_event_suggestions.sql'), 'utf8');

  it('ships one schema for both prefixes', () => {
    expect(preview.replace(/runsheet_preview_/g, 'runsheet_')).toBe(prod);
  });

  it.each([
    ['runsheet_preview_', preview],
    ['runsheet_', prod],
  ])('%s file is idempotent, locked down and enforces one pending suggestion per event', (prefix, sql) => {
    const table = `public.${prefix}event_suggestions`;
    expect(sql).toContain(`create table if not exists ${table} (`);
    for (const column of [
      'id uuid', 'campus text', 'title text', 'event_date date', 'sessions jsonb', 'venue text', 'source text',
      'source_ref text', 'dedupe_key text', 'status text', 'suggested_by_person_id integer',
      'resolved_by_person_id integer', 'created_runsheet_ids jsonb', 'created_at timestamptz', 'updated_at timestamptz',
    ]) {
      expect(sql).toContain(column);
    }
    expect(sql).toContain("check (source in ('runsheet', 'rock'))");
    expect(sql).toContain("check (status in ('pending', 'accepted', 'dismissed'))");
    expect(sql).toMatch(new RegExp(`create unique index if not exists ${prefix}event_suggestions_pending_dedupe_key\\s+on ${table.replace('.', '\\.')} \\(dedupe_key\\)\\s+where status = 'pending';`));
    expect(sql).toContain(`alter table ${table} enable row level security;`);
    expect(sql).toContain(`revoke all on table ${table} from anon, authenticated;`);
    expect(sql).not.toMatch(/create policy/i);
    expect(sql).not.toMatch(/^\s*create (table|index|unique index) (?!if not exists)/im);
  });
});

describe('client bundle hygiene', () => {
  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      return statSync(full).isDirectory() ? sourceFiles(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
    });
  }

  it('never exposes Supabase settings as NEXT_PUBLIC_ variables', () => {
    const offenders = sourceFiles(path.join(ROOT, 'src')).filter(
      (f) => !f.endsWith('.test.ts') && /NEXT_PUBLIC_SUPABASE/.test(readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('keeps the service-role client and its env behind server-only', () => {
    for (const rel of ['src/server-actions/internal/supabaseClient.ts', 'src/constants/server.ts']) {
      expect(readFileSync(path.join(ROOT, rel), 'utf8')).toMatch(/^import 'server-only';$/m);
    }
  });
});
