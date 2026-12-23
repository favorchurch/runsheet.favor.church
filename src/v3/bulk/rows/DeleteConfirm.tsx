'use client';

import { useEffect, useId, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Button, getTabbable } from '@/v3/ui';

/**
 * Delete activity asks first (issue 351 M6): a small dialog over the table at every size, never a sheet. Focus is
 * on the dialog, so Tab reaches Keep activity first; Escape and a press outside keep the activity too.
 */
export function DeleteConfirm({ name, host, onKeep, onDelete }: { name: string; host: HTMLElement; onKeep: () => void; onDelete: () => void }) {
  const title = useId();
  const body = useId();
  const panel = useRef<HTMLElement>(null);
  useEffect(() => panel.current?.focus(), []);

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onKeep();
      return;
    }
    if (event.key !== 'Tab' || !panel.current) return;
    // Focus stays in the dialog.
    const tabbable = getTabbable(panel.current);
    const at = tabbable.indexOf(document.activeElement as HTMLElement);
    event.preventDefault();
    tabbable[at < 0 ? (event.shiftKey ? tabbable.length - 1 : 0) : (at + (event.shiftKey ? -1 : 1) + tabbable.length) % tabbable.length]?.focus();
  };

  return createPortal(
    <div
      className="v3-bk-scrim"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onKeep();
      }}
    >
      <section ref={panel} tabIndex={-1} className="v3-bk-confirm" role="alertdialog" aria-modal="true" aria-labelledby={title} aria-describedby={body} onKeyDown={onKeyDown}>
        <h2 id={title}>Delete {name}?</h2>
        <p id={body}>Notes and people will be removed. You can undo this.</p>
        <div className="v3-bk-confirm-acts">
          <Button onClick={onKeep}>
            Keep activity
          </Button>
          <Button variant="danger" onClick={onDelete}>
            Delete activity
          </Button>
        </div>
      </section>
    </div>,
    host,
  );
}
