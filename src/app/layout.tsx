import type { Metadata, Viewport } from 'next';
import { AppToaster } from '@/components/providers/AppToaster';
import { THEME_COLOR } from '@/lib/theme-color';
import { lookBoot } from '@/v3/type-controls/look';
import './globals.css';

// Favicon and app icon come from the file conventions src/app/icon.svg and src/app/apple-icon.png.
export const metadata: Metadata = {
  title: {
    default: 'Runsheet Studio',
    template: '%s · Runsheet Studio',
  },
  description: 'Service plans and serving schedules for Favor Church.',
  applicationName: 'Runsheet Studio',
};

/**
 * Chrome's address and status bars take the header green on phones. Next renders this tag with each
 * page, so a tab switch drops it until the next page arrives; RootLayout's own tag covers that gap.
 * This one covers the error document Next streams before a cold-loaded not-found page.
 */
export const viewport: Viewport = { themeColor: THEME_COLOR };

/** The browser bar colour of the Classic look; must equal --nav-bg under html[data-look='classic'] in tokens.css (tested). */
const CLASSIC_THEME_COLOR = '#141414';

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // The V3 root sets data-tc-size and data-tc-font here before hydration (issue 322); the look boot below sets data-look (issue 302).
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Stays mounted across tab switches, so the browser bar never loses its colour. */}
        <meta name="theme-color" content={THEME_COLOR} suppressHydrationWarning />
        {/* Issue 302: the saved look applies before paint, and both theme-color tags follow it. */}
        <script dangerouslySetInnerHTML={{ __html: lookBoot({ green: THEME_COLOR, classic: CLASSIC_THEME_COLOR }) }} />
      </head>
      <body>
        {children}
        <AppToaster />
      </body>
    </html>
  );
}
