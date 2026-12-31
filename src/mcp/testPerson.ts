import 'server-only';

import { rockFetch } from '@/server-actions/internal/rockFetch';
import type { AppMcpOptions } from './kernel/app-mcp';

const ACTIVE = 3;
const TEST_LAST_NAME = 'ZZ Test';

/**
 * The person the preview role proof asks for, read from Rock: an active test person, or `null` for anyone else. The
 * address that asks is mounted on a preview only and takes a server secret; this is its second limit.
 */
export const testPerson: NonNullable<AppMcpOptions<never>['testPerson']> = async (personId) => {
  // Nobody is signed in here: the server secret was checked before this is called.
  const rows = (await rockFetch(
    '/People',
    'GET',
    { $filter: `Id eq ${personId}`, $select: 'Id,LastName,RecordStatusValueId,IsDeceased', $top: 1 },
    undefined,
    true,
    undefined,
    true,
  )) as { Id?: number; LastName?: string; RecordStatusValueId?: number; IsDeceased?: boolean }[] | null;
  const person = rows?.[0];
  if (person?.Id !== personId || person.RecordStatusValueId !== ACTIVE || person.IsDeceased !== false) return null;
  if (!person.LastName?.startsWith(TEST_LAST_NAME)) return null;
  // A test person has no sign-in, so the pass names where it came from instead.
  return { sub: `role-proof|${personId}`, lastName: person.LastName };
};
