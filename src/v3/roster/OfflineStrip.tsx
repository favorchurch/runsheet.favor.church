import { SignalSlashIcon } from '@heroicons/react/24/outline';

/** Strip above the page header while offline (M10). */
export function OfflineStrip({ loadedAt }: { loadedAt?: string }) {
  return (
    <div className="v3-offline-strip" role="status">
      <SignalSlashIcon aria-hidden="true" className="v3-ic-s" />
      <span>{loadedAt ? `Offline. Showing what was last confirmed at ${loadedAt}.` : 'Offline. Showing what was last confirmed.'}</span>
    </div>
  );
}
