'use client';

import { useRef } from 'react';
import { Button, Dialog } from '@/v3/ui';
import { MOVED_WORDS } from './words';

/** Another tab took this draft (issue 542, D5): this one stops editing, and says so. */
export function MovedDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const okRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      initialFocusRef={okRef}
      title={MOVED_WORDS.title}
      footer={
        <Button ref={okRef} variant="primary" onClick={onClose}>
          OK
        </Button>
      }
    >
      <p className="v3-dr-p">{MOVED_WORDS.body}</p>
    </Dialog>
  );
}
