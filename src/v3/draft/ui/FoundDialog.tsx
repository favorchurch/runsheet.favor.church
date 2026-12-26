'use client';

import { Button, Dialog } from '@/v3/ui';
import { foundCopy } from './words';

/** A draft kept on this device, offered again (issue 542, D5). Closing it keeps the draft, as Continue does. */
export function FoundDialog({
  open,
  count,
  savedAt,
  activity,
  onDiscard,
  onContinue,
}: {
  open: boolean;
  count: number;
  /** When the draft last changed (ISO). */
  savedAt: string;
  activity?: string;
  onDiscard: () => void;
  onContinue: () => void;
}) {
  const copy = foundCopy(count, savedAt, activity);
  return (
    <Dialog
      open={open}
      onClose={onContinue}
      closeOnScrim={false}
      title="Pick up your unsaved changes?"
      footer={
        <>
          <Button onClick={onDiscard}>Discard</Button>
          <Button variant="primary" onClick={onContinue}>
            Continue
          </Button>
        </>
      }
    >
      <p>{copy.what}</p>
      <p className="v3-small v3-muted">{copy.kept}</p>
    </Dialog>
  );
}
