'use client';

import './globals.css';
import { AppErrorScreen, type RouteErrorProps } from '@/v3/recovery/ErrorScreens';
import { THEME_COLOR } from '@/lib/theme-color';
import { lookBoot } from '@/v3/type-controls/look';
import { V3Root } from '@/v3/shell/V3Root';

/** The browser bar colour of the Classic look; must equal --nav-bg under html[data-look='classic'] in tokens.css (tested). */
const CLASSIC_THEME_COLOR = '#141414';

/** Replaces the root layout when it, or the V3 layout, fails, so it renders its own document. */
export default function GlobalError({ error }: RouteErrorProps) {
  return (
    <html lang="en">
      <body>
        <meta name="theme-color" content={THEME_COLOR} />
        <script dangerouslySetInnerHTML={{ __html: lookBoot({ green: THEME_COLOR, classic: CLASSIC_THEME_COLOR }) }} />
        <title>Something went wrong · Runsheet Studio</title>
        <V3Root>
          <AppErrorScreen digest={error.digest} onReload={() => window.location.reload()} />
        </V3Root>
      </body>
    </html>
  );
}
