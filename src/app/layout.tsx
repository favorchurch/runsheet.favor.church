import type { Metadata, Viewport } from 'next';
import { AppToaster } from '@/components/providers/AppToaster';
import { THEME_COLOR } from '@/lib/theme-color';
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

/** Chrome's address and status bars take the header green on phones. */
export const viewport: Viewport = { themeColor: THEME_COLOR };

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        {children}
        <AppToaster />
      </body>
    </html>
  );
}
