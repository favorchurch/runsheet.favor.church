import type { ReactNode } from 'react';
import '@/v3/styles/tokens.css';
import '@/v3/styles/v3.css';
import '@/v3/type-controls/type-controls.css';
import '@/v3/shell/shell.css';
import '@/v3/signin/signin.css';
import '@/v3/recovery/recovery.css';
import '@/v3/welcome/welcome.css';
import { v3FontVariables } from '@/v3/styles/fonts';
import { TYPE_PREFS_BOOT } from '@/v3/type-controls/prefs';
import { SIDE_PREF_BOOT } from '@/v3/workspace/sidePreference';

/**
 * Root element for V3 routes: tokens, primitives, shell and sign-in styles, and the Favor font
 * variables. Styles are imported here rather than in the components so Jest can load those.
 */
export function V3Root({ children }: { children: ReactNode }) {
  return (
    <div className={`v3 ${v3FontVariables}`}>
      {/* Issue 322: the saved Runsheet text size and font apply before paint, so they never flash. */}
      <script dangerouslySetInnerHTML={{ __html: TYPE_PREFS_BOOT + SIDE_PREF_BOOT }} />
      {children}
    </div>
  );
}
