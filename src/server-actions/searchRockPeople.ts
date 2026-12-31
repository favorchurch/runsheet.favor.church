'use server';

import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { peopleSearchScope } from '@/lib/peopleSearchScope';
import { ALL_CAMPUSES } from '@/lib/runsheetCampus';
import { rockGet } from '@/server-actions/internal/rockFetch';

const MIN_QUERY_LENGTH = 2;
const MAX_RESULTS = 15;
const MAX_WORDS = 4;

export interface RockPersonSearchResult {
  id: number;
  name: string;
  firstName: string;
  lastName: string;
  email?: string;
}

/** The people a search found. `unread`: part of the search failed, so others may be missing. */
export interface RockPeopleFound {
  people: RockPersonSearchResult[];
  unread: boolean;
}

/** Escapes a value for use inside an OData string literal. */
function escapeODataString(value: string): string {
  return value.replace(/'/g, "''");
}

/** Only the HTTP status: a Rock error message can quote the searched name. */
function errorStatus(err: unknown): string {
  return `status ${(err as { status?: number } | null)?.status ?? 'unknown'}`;
}

type Match = (field: string, word: string) => string;
const startsWith: Match = (field, word) => `startswith(${field}, '${word}')`;
const contains: Match = (field, word) => `substringof('${word}', ${field})`;

/** One Rock `/People` read limited to `campusIds`; each row's campus is checked again here. */
async function queryCampusPeople(typed: string[], campusIds: number[], match: Match): Promise<RockPeopleFound> {
  const campuses = campusIds.map((id) => `PrimaryCampusId eq ${id}`).join(' or ');
  const words = typed
    .map(escapeODataString)
    .map((word) => `(${['FirstName', 'NickName', 'LastName'].map((field) => match(field, word)).join(' or ')})`);
  const rows = (await rockGet(
    '/People',
    {
      $filter: [`(${campuses})`, 'IsDeceased eq false', ...words].join(' and '),
      $select: 'Id,FirstName,NickName,LastName,Email,PrimaryCampusId',
      $orderby: 'LastName,FirstName,Id',
      $top: MAX_RESULTS,
    },
    true,
  )) as any[];

  if (!Array.isArray(rows)) return { people: [], unread: true };
  const people = rows
    .filter((person) => campusIds.includes(person?.PrimaryCampusId))
    .map((person) => ({
      id: person.Id,
      name: `${person.NickName || person.FirstName || ''} ${person.LastName || ''}`.trim(),
      firstName: person.FirstName || '',
      lastName: person.LastName || '',
      email: person.Email || '',
    }));
  return { people, unread: false };
}

/**
 * Search for a campus-limited editor. At most 2 Rock calls: starts-with, then
 * one contains query only when the first gives fewer than MAX_RESULTS.
 * `/People/Search` is never used because it cannot be limited by campus.
 */
async function searchCampusPeople(query: string, campusIds: number[]): Promise<RockPeopleFound> {
  // Commas split too, for "Last, First". With no word left, the filter would match the whole campus.
  const words = query.split(/[\s,]+/).filter(Boolean).slice(0, MAX_WORDS);
  if (words.length === 0) return { people: [], unread: false };

  let first: RockPersonSearchResult[];
  try {
    first = (await queryCampusPeople(words, campusIds, startsWith)).people;
  } catch (err) {
    console.error('Campus person search failed:', errorStatus(err));
    return { people: [], unread: true };
  }
  if (first.length >= MAX_RESULTS) return { people: first, unread: false };

  try {
    const known = new Set(first.map((person) => person.id));
    // Whoever a name starts with is in this one too, so it alone tells whether anybody is missing.
    const { people, unread } = await queryCampusPeople(words, campusIds, contains);
    return { people: [...first, ...people.filter((person) => !known.has(person.id))].slice(0, MAX_RESULTS), unread };
  } catch (err) {
    console.error('Campus person contains-search failed:', errorStatus(err));
    return { people: first, unread: true };
  }
}

/**
 * Looks up people in Rock for the runsheet's Person-backed columns, limited to
 * the campuses the session can edit (`peopleSearchScope`).
 *
 * A Global editor gets Rock's own `/People/Search` first (it handles nicknames
 * and partial names), then an OData `substringof` query on first/last name.
 */
export async function searchRockPeople(query: string): Promise<RockPersonSearchResult[]> {
  return (await findRockPeople(query)).people;
}

/** The same search, which also says whether it could be read. */
export async function findRockPeople(query: string): Promise<RockPeopleFound> {
  const trimmed = typeof query === 'string' ? query.trim() : '';
  if (trimmed.length < MIN_QUERY_LENGTH) return { people: [], unread: false };

  // Person search powers the assign affordance, so viewers get nobody even
  // though viewer-level runsheet content reads remain allowed by D4.
  let scope: ReturnType<typeof peopleSearchScope>;
  try {
    scope = peopleSearchScope(await getRockSession());
  } catch (err) {
    console.error('Could not resolve Rock session for person search:', err);
    return { people: [], unread: true };
  }
  if (scope !== ALL_CAMPUSES) return scope.length ? searchCampusPeople(trimmed, scope) : { people: [], unread: false };

  let unread = true;
  try {
    const searchResults = (await rockGet('/People/Search', { name: trimmed }, true)) as any[];
    unread = !Array.isArray(searchResults);

    if (Array.isArray(searchResults) && searchResults.length > 0) {
      const people = searchResults.slice(0, MAX_RESULTS).map((person) => ({
        id: person.Id || person.PersonId || person.id,
        name: person.Name || `${person.FirstName || ''} ${person.LastName || ''}`.trim(),
        firstName: person.FirstName || '',
        lastName: person.LastName || '',
        email: person.Email || person.email || '',
      }));
      return { people, unread };
    }
  } catch (err) {
    console.warn('Rock /People/Search failed, falling back to OData:', errorStatus(err));
  }

  try {
    const escaped = escapeODataString(trimmed);
    const odataResults = (await rockGet(
      '/People',
      {
        $filter: `substringof('${escaped}', FirstName) or substringof('${escaped}', LastName)`,
        $select: 'Id,FirstName,LastName,Email',
        $top: MAX_RESULTS,
        $orderby: 'Id',
      },
      true,
    )) as any[];

    if (Array.isArray(odataResults)) {
      const people = odataResults.map((person) => ({
        id: person.Id,
        name: `${person.FirstName || ''} ${person.LastName || ''}`.trim(),
        firstName: person.FirstName || '',
        lastName: person.LastName || '',
        email: person.Email,
      }));
      return { people, unread };
    }
  } catch (err) {
    console.error('Error searching Rock people:', errorStatus(err));
  }

  return { people: [], unread: true };
}
