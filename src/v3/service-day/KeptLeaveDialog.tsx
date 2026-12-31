'use client';

import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { discardAndLeave, getPending, keepEditing, saveAndLeave, subscribe } from '@/v3/draft/leave/guard';
import { LeaveDialog } from '@/v3/draft/ui/LeaveDialog';
import { leaveCopy } from '@/v3/draft/ui/words';
import { NoOverlayEntry } from '@/v3/ui/overlayHistory';

/**
 * The leave question about a service of the day that is not on screen (issue 670). A Save that does not go through
 * opens that service, where what stopped it is shown.
 */
export function KeptLeaveDialog({ onOpen }: { onOpen?: (channelId: number) => void }) {
  const pending = useSyncExternalStore(subscribe, getPending, () => null);
  const kept = pending?.screen.kept;
  if (!pending || !kept) return null;
  const { id, screen, running } = pending;
  const save = async () => {
    await saveAndLeave(id);
    if (screen.dirty()) onOpen?.(kept.channelId);
  };
  return createPortal(
    <NoOverlayEntry.Provider value>
      <LeaveDialog
        open
        count={kept.count()}
        copy={leaveCopy(kept.count(), kept.name)}
        saving={running !== null}
        onKeep={keepEditing}
        onDiscard={() => void discardAndLeave(id)}
        onSave={() => void save()}
      />
    </NoOverlayEntry.Provider>,
    document.querySelector('.v3') ?? document.body,
  );
}
