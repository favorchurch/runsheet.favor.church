'use client';

import { TrashIcon } from '@heroicons/react/24/outline';
import { useState } from 'react';
import { Button, Dialog, Note } from '@/v3/ui';
import type { ServiceActionsApi } from './types';

/** Delete service, confirmed: names the service and says what goes. Failure keeps the sheet open. */
export function DeleteServiceSheet({
  channelId,
  label,
  activityCount,
  api,
  onClose,
  onDeleted,
}: {
  channelId: number;
  /** e.g. "Sunday Service · 9:00 AM · Sun 13 Dec". */
  label: string;
  activityCount: number;
  api: Pick<ServiceActionsApi, 'deleteService'>;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.deleteService(channelId);
      if (result.success) onDeleted();
      else setError(result.error ?? 'Could not delete this service.');
    } catch {
      setError('Could not delete this service.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Delete this service?"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="danger"
            icon={<TrashIcon aria-hidden="true" className="v3-ic" />}
            busy={busy}
            busyLabel="Deleting"
            onClick={() => void remove()}
          >
            Delete service
          </Button>
        </>
      }
    >
      {error ? (
        <div role="alert" className="v3-act-gap">
          <Note tone="bad">
            <b>{error}</b> Some activities may already be removed. Try again to finish.
          </Note>
        </div>
      ) : null}
      <p>
        <b>{label}.</b> The runsheet and its {activityCount} {activityCount === 1 ? 'activity are' : 'activities are'} removed for everyone.
      </p>
      <p className="v3-muted v3-act-gap">This cannot be undone from Runsheet.</p>
    </Dialog>
  );
}
