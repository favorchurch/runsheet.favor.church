import type { Metadata } from 'next';
import '@/v3/workspace/workspace.css';
import '@/v3/offline/offline.css';
// The editor and grid load their styles on demand online; offline there is no network to fetch that
// chunk, so the shell carries them (src/v3/offline/serviceWorkerSource.ts caches what this page's HTML names).
import '@/v3/editor/editor.css';
import '@/v3/bulk/bulk.css';
import '@/v3/songs/key/key.css';
import '@/v3/sync/sync.css';
import { OfflinePage } from '@/v3/offline/OfflinePage';
import { requireV3User } from '@/v3/signin/gate';

export const metadata: Metadata = {
  title: 'Offline',
  robots: { index: false, follow: false },
};

/**
 * The app shell the service worker keeps for when a page cannot load (src/v3/offline/serviceWorkerSource.ts caches this
 * page only, identified by data-v3-offline-shell). It holds no runsheet data: the client reads the
 * last confirmed plans this person kept on the device.
 *
 * The page asks the gate itself, as every (v3) page does: Next sends a page's content beside the layout's answer,
 * so without it the marker would reach someone who is not let in.
 */
export default async function OfflineShellPage() {
  await requireV3User('/offline');
  return (
    <div data-v3-offline-shell="">
      <OfflinePage />
    </div>
  );
}
