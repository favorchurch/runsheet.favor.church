import '@/v3/styles/tokens.css';
import '@/v3/styles/v3.css';
import '@/v3/type-controls/type-controls.css';
import '@/v3/shell/shell.css';
import '@/v3/apply/apply.css';
import './review.css';
import { v3FontVariables } from '@/v3/styles/fonts';
import { TYPE_PREFS_BOOT } from '@/v3/type-controls/prefs';
import { SIDE_PREF_BOOT } from '@/v3/workspace/sidePreference';
export const metadata = { title: 'Runsheet 308 · R1' };
export const viewport = { width: 'device-width', initialScale: 1 };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>
        <div className={`v3 ${v3FontVariables}`}>
          <script dangerouslySetInnerHTML={{ __html: TYPE_PREFS_BOOT + SIDE_PREF_BOOT }} />
          {children}
        </div>
      </body>
    </html>
  );
}
