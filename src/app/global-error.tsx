'use client';

import './globals.css';
import { AppErrorScreen, type RouteErrorProps } from '@/v3/recovery/ErrorScreens';
import { THEME_COLOR } from '@/lib/theme-color';
import { V3Root } from '@/v3/shell/V3Root';

/** Replaces the root layout when it, or the V3 layout, fails, so it renders its own document. */
export default function GlobalError({ error }: RouteErrorProps) {
  return (
    <html lang="en">
      <body>
        <meta name="theme-color" content={THEME_COLOR} />
        <title>Something went wrong · Runsheet Studio</title>
        <V3Root>
          <AppErrorScreen digest={error.digest} onReload={() => window.location.reload()} />
        </V3Root>
      </body>
    </html>
  );
}
