'use client';

import { useRef } from 'react';
import { Button, Dialog } from '@/v3/ui';
import { leaveCopy } from './words';

/**
 * The one question on every way out with unsaved changes (issue 542, D5). Focus starts on Keep editing, and
 * Escape, X, the scrim and Back all mean Keep editing. The shared Dialog puts focus back where it was.
 */
export function LeaveDialog({
  open,
  count,
  activity,
  copy: said,
  canSave = true,
  saving = false,
  onKeep,
  onDiscard,
  onSave,
}: {
  open: boolean;
  count: number;
  /** The activity's title when asked from the editor. */
  activity?: string;
  /** Its own words, for something that is no activity and no Table. */
  copy?: { title: string; body: string };
  /** False when what was typed cannot be saved as it is. */
  canSave?: boolean;
  /** While the save is on its way: the dialog stays and nothing else can be pressed. */
  saving?: boolean;
  onKeep: () => void;
  onDiscard: () => void;
  onSave: () => void;
}) {
  const keepRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const copy = said ?? leaveCopy(count, activity);
  return (
    <Dialog
      open={open}
      onClose={onKeep}
      title={copy.title}
      // Opened while a save is on its way, only the busy Save can take focus.
      initialFocusRef={saving ? saveRef : keepRef}
      canClose={!saving}
      footer={
        <>
          <Button ref={keepRef} variant="quiet" disabled={saving} onClick={onKeep}>
            Keep editing
          </Button>
          <Button disabled={saving} onClick={onDiscard}>
            Discard
          </Button>
          <Button ref={saveRef} variant="primary" busy={saving} busyLabel="Saving" disabled={!canSave} onClick={onSave}>
            Save
          </Button>
        </>
      }
    >
      <p className={said ? undefined : 'v3-dr-p'}>{copy.body}</p>
    </Dialog>
  );
}
