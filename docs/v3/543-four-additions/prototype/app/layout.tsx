import '@/v3/styles/tokens.css';
import '@/v3/styles/v3.css';
import '@/v3/type-controls/type-controls.css';
import '@/v3/shell/shell.css';
import { THEME_COLORS } from '@/lib/theme-color';
import { v3FontVariables } from '@/v3/styles/fonts';
import { lookBoot } from '@/v3/type-controls/look';
import { TYPE_PREFS_BOOT } from '@/v3/type-controls/prefs';
import { SIDE_PREF_BOOT } from '@/v3/workspace/sidePreference';
import './review.css';
// Prototype only: look=green|classic and size=-3..3 set what this device has saved before the app's own boot scripts read it.
const SEED = "(function(){try{var q=new URLSearchParams(location.search),L=localStorage;L.setItem('runsheet.look.v1',q.get('look')==='classic'?'classic':'green');L.setItem('runsheet.typeControls.v1',JSON.stringify({v:2,size:Number(q.get('size')||0)}))}catch(e){}})();";
export const metadata = { title: 'Runsheet 543 · four additions · R1' };
export const viewport = { width: 'device-width', initialScale: 1 };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: SEED + lookBoot(THEME_COLORS) }} /></head>
      <body style={{ margin: 0 }}>
        <div className={`v3 ${v3FontVariables}`}>
          <script dangerouslySetInnerHTML={{ __html: TYPE_PREFS_BOOT + SIDE_PREF_BOOT }} />
          {children}
        </div>
      </body>
    </html>
  );
}
