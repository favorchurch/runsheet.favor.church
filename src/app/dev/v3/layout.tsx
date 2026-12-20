import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@/v3/styles/tokens.css';
import '@/v3/styles/v3.css';
import '@/v3/type-controls/type-controls.css';
import { v3FontVariables } from '@/v3/styles/fonts';
import { TYPE_PREFS_BOOT } from '@/v3/type-controls/prefs';
import { SIDE_PREF_BOOT } from '@/v3/workspace/sidePreference';

export const metadata: Metadata = {
  title: 'Runsheet Studio · fixture gallery',
  robots: { index: false, follow: false },
};

export default function V3DevLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`v3 ${v3FontVariables}`}>
      <script dangerouslySetInnerHTML={{ __html: TYPE_PREFS_BOOT + SIDE_PREF_BOOT }} />
      {children}
    </div>
  );
}
