import type { Metadata } from 'next';
import { OpenInBrowserScreen } from '@/v3/browser-link/OpenInBrowserScreen';
import { openPath } from '@/v3/browser-link/openPath';
import { V3Root } from '@/v3/shell/V3Root';

export const metadata: Metadata = { title: 'Open in your browser' };

/** Reads the address and nothing else: no sign-in, no service. The page it links to makes its own checks. */
export default async function OpenInBrowserPage({ searchParams }: { searchParams: Promise<{ to?: string | string[] }> }) {
  const { to } = await searchParams;
  return (
    <V3Root>
      <OpenInBrowserScreen path={openPath(to)} />
    </V3Root>
  );
}
