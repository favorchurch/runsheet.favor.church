import type { Metadata } from 'next';
import { UserProvider } from '@auth0/nextjs-auth0/client';
import { ReactQueryProvider } from '@/components/providers/ReactQueryProvider';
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
        <UserProvider>
          <ReactQueryProvider>{children}</ReactQueryProvider>
        </UserProvider>
      </body>
    </html>
  );
}
