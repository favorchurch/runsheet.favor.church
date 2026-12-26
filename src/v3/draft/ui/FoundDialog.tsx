'use client';

import { useRef } from 'react';
import { Button, Dialog } from '@/v3/ui';
import { foundCopy } from './words';

/**
 * A draft kept on this device, offered again (issue 542, D5). Focus starts on Continue, so Enter keeps the draft,
 * and closing the dialog keeps it too.
 */
export function FoundDialog({
  open,
  count,
  savedAt,
  activity,
  typedEarlier,
  onDiscard,
  onContinue,
}: {
  open: boolean;
  count: number;
  /** When the draft last changed (ISO), or when it was found where `typedEarlier`. */
  savedAt: string;
  activity?: string;
  /** It holds older texts with no time of their own. */
  typedEarlier?: boolean;
  onDiscard: () => void;
  onContinue: () => void;
}) {
  const copy = foundCopy(count, savedAt, activity, undefined, typedEarlier);
  const continueRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open={open}
      onClose={onContinue}
      closeOnScrim={false}
      initialFocusRef={continueRef}
      title="Pick up your unsaved changes?"
      footer={
        <>
          <Button onClick={onDiscard}>Discard</Button>
          <Button ref={continueRef} variant="primary" onClick={onContinue}>
            Continue
          </Button>
        </>
      }
    >
      <p className="v3-dr-p">{copy.what}</p>
      <p className="v3-dr-p v3-small v3-muted">{copy.kept}</p>
    </Dialog>
  );
}
