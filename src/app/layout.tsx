import type { Metadata } from 'next';
import { AppToaster } from '@/components/providers/AppToaster';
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
