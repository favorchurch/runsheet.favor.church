'use client';

import { useEffect, useState } from 'react';
import { Dot, VisuallyHidden } from '@/v3/ui';
import type { AwarenessClient } from './types';

/** At most this many services are checked at once (Home and Services list a few weeks). */
export const MAX_UNSEEN_CHANNELS = 60;

/**
 * Which of these services changed since the person last opened them, for the Home and Services
 * flags. Checked on mount and whenever the page becomes visible again; a service whose check
 * fails, or a store that is not configured, is simply not flagged.
 */
export function useUnseen(channelIds: readonly number[], getAwareness: AwarenessClient['getAwareness']): ReadonlySet<number> {
  const [unseen, setUnseen] = useState<ReadonlySet<number>>(() => new Set());
  // The caller lists services in the order that matters (soonest first): cap in that order.
  const key = Array.from(new Set(channelIds)).slice(0, MAX_UNSEEN_CHANNELS).sort((a, b) => a - b).join(',');

  useEffect(() => {
    const ids = key ? key.split(',').map(Number) : [];
    let cancelled = false;
    const check = async () => {
      const results = await Promise.all(
        ids.map((id) =>
          getAwareness(id).then(
            (result) => (result.success && result.awareness?.hasUnseenChanges ? id : null),
            () => null,
          ),
        ),
      );
      if (!cancelled) setUnseen(new Set(results.filter((id): id is number => id !== null)));
    };
    const onVisibility = () => {
      if (document.visibilityState !== 'hidden') void check();
    };
    void check();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [key, getAwareness]);

  return unseen;
}

/** The orange dot Home and Services put on a service with unseen changes. */
export function UnseenFlag() {
  return (
    <span>
      <Dot />
      <VisuallyHidden>Changed since you last opened</VisuallyHidden>
    </span>
  );
}
