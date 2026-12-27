'use client';

import { useState } from 'react';
import { R6Screen, type R6Options } from '@/v3/live-edit/fixtures/screens';
import { useDrive } from '../read/useDrive';

/**
 * A fixture that opens a sheet, a menu or the editor by itself: nothing is drawn until Next's router has marked
 * the history entry, or the dev server reloads the page without end (see useDrive).
 */
export function AfterRouter({ options }: { options: R6Options }) {
  const [ready, setReady] = useState(false);
  useDrive(() => {
    setReady(true);
    return true;
  });
  return ready ? <R6Screen {...options} /> : null;
}
