import type { Metadata } from 'next';
import '@/v3/workspace/workspace.css';
import '@/v3/offline/offline.css';
import { OfflinePage } from '@/v3/offline/OfflinePage';

export const metadata: Metadata = {
  title: 'Offline · Runsheet Studio',
  robots: { index: false, follow: false },
};

/**
 * The app shell the service worker keeps for when a page cannot load (public/v3-sw.js caches this
 * page only, identified by data-v3-offline-shell). It holds no runsheet data: the client reads the
 * last confirmed plans this person kept on the device.
 */
export default function OfflineShellPage() {
  return (
    <div data-v3-offline-shell="">
      <OfflinePage />
    </div>
  );
}
