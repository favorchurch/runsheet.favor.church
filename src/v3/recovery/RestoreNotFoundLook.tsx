'use client';

import { THEME_COLORS } from '@/lib/theme-color';
import { useRestoredLook } from '@/v3/type-controls/useLook';

/** Restore the saved look when Next creates the not-found page in the browser. */
export function RestoreNotFoundLook() {
  useRestoredLook(THEME_COLORS);
  return null;
}
