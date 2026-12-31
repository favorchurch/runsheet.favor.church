'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { R6Screen, type R6Options } from '@/v3/live-edit/fixtures/screens';
import type { DraftHost } from '@/v3/workspace/cardsDraft/useCardsDraft';

/**
 * The three services of Sunday 13 December as tabs (issue 670), each at its own address (?service=2292) as on the
 * real routes. A Save takes a moment and stores nothing.
 */
const DAY: Record<string, NonNullable<R6Options['service']>> = { '2291': 'sun9', '2292': 'sun11', '2293': 'sun16' };
const PERSON = { personId: 9, campus: 'MNL' } as const;
const SAVE_MS = 1500;

function stored(input: SaveDraftInput): SaveDraftResult {
  return {
    status: 'saved',
    saveKey: input.saveKey,
    items: input.fields.map(({ itemId, field }) => ({ target: { kind: 'field', itemId, field }, state: 'stored' })),
    conflicts: [],
    newIds: {},
    changes: [],
  } as unknown as SaveDraftResult;
}

export function ServiceTabsScreen({ role = 'planner', alone = false }: { role?: R6Options['role']; alone?: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const id = useSearchParams().get('service') ?? '2291';
  const href = useCallback((to: number) => `${path}?service=${to}`, [path]);
  const draft = useMemo<DraftHost>(
    () => ({ identity: PERSON, keep: true, send: (input) => new Promise((resolve) => window.setTimeout(() => resolve(stored(input)), SAVE_MS)) }),
    [],
  );
  return (
    <R6Screen
      key={id}
      service={alone ? 'sun9b' : (DAY[id] ?? 'sun9')}
      role={role}
      clock="before"
      top
      compare
      editing={role === 'planner'}
      draft={role === 'planner' ? draft : undefined}
      tabs={{ href, navigate: (to) => router.push(to) }}
    />
  );
}
