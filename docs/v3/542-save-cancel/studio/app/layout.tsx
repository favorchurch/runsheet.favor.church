import '@/v3/styles/tokens.css';
import '@/v3/styles/v3.css';
import '@/v3/type-controls/type-controls.css';
import '@/v3/shell/shell.css';
import '@/v3/signin/signin.css';
import '@/v3/recovery/recovery.css';
import { THEME_COLOR, THEME_COLORS } from '@/lib/theme-color';
import { v3FontVariables } from '@/v3/styles/fonts';
import { lookBoot } from '@/v3/type-controls/look';
import { TYPE_PREFS_BOOT } from '@/v3/type-controls/prefs';
import { SIDE_PREF_BOOT } from '@/v3/workspace/sidePreference';
import './prototype.css';
// Prototype only: the address sets what this device has saved BEFORE the app's own boot scripts read it.
// look=green|classic|none, size=-3..3|none, seen=1|0. The app's real boot scripts then run unchanged.
const SEED = "(function(){try{var q=new URLSearchParams(location.search),L=localStorage;var l=q.get('look');if(l==='green'||l==='classic')L.setItem('runsheet.look.v1',l);if(l==='none')L.removeItem('runsheet.look.v1');var s=q.get('size');if(s==='none')L.removeItem('runsheet.typeControls.v1');else if(s!==null)L.setItem('runsheet.typeControls.v1',JSON.stringify({v:2,size:Number(s)}));var w=q.get('seen');if(w==='1')L.setItem('runsheet.welcome.v1','1');if(w==='0')L.removeItem('runsheet.welcome.v1');if(q.get('capture'))document.documentElement.setAttribute('data-capture','')}catch(e){}})();";
export const metadata = { title: 'Runsheet 542 · Save and Cancel · R1' };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="theme-color" content={THEME_COLOR} suppressHydrationWarning />
        <script dangerouslySetInnerHTML={{ __html: SEED + lookBoot(THEME_COLORS) }} />
      </head>
      <body style={{ margin: 0 }}>
        <div className={`v3 ${v3FontVariables}`}>
          <script dangerouslySetInnerHTML={{ __html: TYPE_PREFS_BOOT + SIDE_PREF_BOOT }} />
          {children}
        </div>
      </body>
    </html>
  );
}
