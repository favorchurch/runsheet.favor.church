'use client';

import { useLayoutEffect } from 'react';
import { endAccess, takeOutsideRead } from './readAccess';

/** On a page outside the shell: gives its read to the shell's check. No stamp says nobody was let in. */
export function OutsideRead({ stamp, readAt }: { stamp?: string | null; readAt?: string }) {
  useLayoutEffect(() => {
    if (stamp === undefined) endAccess();
    else takeOutsideRead(stamp, readAt);
  }, [stamp, readAt]);
  return null;
}
