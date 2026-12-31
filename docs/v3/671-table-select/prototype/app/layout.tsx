import '@/v3/styles/tokens.css';
import '@/v3/styles/v3.css';
import '@/v3/type-controls/type-controls.css';
import '@/v3/shell/shell.css';
import '@/v3/signin/signin.css';
import '@/v3/recovery/recovery.css';
import { v3FontVariables } from '@/v3/styles/fonts';
import { TYPE_PREFS_BOOT } from '@/v3/type-controls/prefs';
import { SIDE_PREF_BOOT } from '@/v3/workspace/sidePreference';
import '@/v3/proto671/proto671.css';
import './prototype.css';
// Mock boot: ?size=-3..3 sets the Runsheet text size for this load (the Aa button still changes it).
const SIZE_BOOT = "(function(){try{var q=new URLSearchParams(location.search);var s=q.get('size');if(s!==null){localStorage.setItem('runsheet.typeControls.v1',JSON.stringify({size:+s,v:2}));var d=document.documentElement;if(s==='0')d.removeAttribute('data-tc-size');else d.setAttribute('data-tc-size',s)}if(q.get('capture'))document.documentElement.setAttribute('data-capture','')}catch(e){}})();";
export const metadata = { title: 'Runsheet 671 · select many cells, format while typing' };
export const viewport = { width: 'device-width', initialScale: 1 };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>
        <div className={`v3 ${v3FontVariables}`}>
          <script dangerouslySetInnerHTML={{ __html: SIZE_BOOT + TYPE_PREFS_BOOT + SIDE_PREF_BOOT }} />
          {children}
        </div>
      </body>
    </html>
  );
}
