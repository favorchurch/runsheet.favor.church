'use client';

import { XMarkIcon } from '@heroicons/react/24/outline';
import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { IconButton } from './Button';
import { cx } from './cx';
import { getTabbable } from './focus';

/** Panels of open dialogs, in the order their effects ran. */
const openPanels: HTMLElement[] = [];

/**
 * The dialog that owns Escape and the Tab trap: the most recently opened panel that has no other
 * open panel inside it. Containment wins over effect order, because React runs a nested dialog's
 * effect before its parent's when both open in the same commit.
 */
function topmostPanel(): HTMLElement | undefined {
  const leaves = openPanels.filter((panel) => !openPanels.some((other) => other !== panel && panel.contains(other)));
  return leaves[leaves.length - 1];
}

function focusInto(panel: HTMLElement, preferred?: HTMLElement | null) {
  const tabbable = getTabbable(panel);
  (preferred ?? tabbable[1] ?? tabbable[0] ?? panel).focus();
}

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** sheet: bottom sheet under 600, centered dialog above. wide: 760 dialog. full: full screen or right drawer. */
  size?: 'sheet' | 'wide' | 'full';
  /** Element to focus on open. Defaults to the first tabbable element after the close button, then the close button. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Element to focus on close. Defaults to whatever had focus when the dialog opened (its opener). */
  returnFocusRef?: RefObject<HTMLElement | null>;
  /** Clicking the scrim closes unless this is false (destructive confirms may keep it). */
  closeOnScrim?: boolean;
  closeLabel?: string;
}

/**
 * Modal dialog (SPEC section 8): focus moves in on open, Tab and Shift+Tab stay inside,
 * Escape closes, and focus returns to the opener on close.
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'sheet',
  initialFocusRef,
  returnFocusRef,
  closeOnScrim = true,
  closeLabel = 'Close',
}: DialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Read at close time, so a target that mounts after open is still honoured.
  const returnFocusTarget = useRef(returnFocusRef);
  returnFocusTarget.current = returnFocusRef;

  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    // A nested dialog that opened in the same commit already holds focus: leave it there.
    const hasOpenChild = openPanels.some((other) => panel.contains(other));
    const opener =
      !hasOpenChild && document.activeElement instanceof HTMLElement ? document.activeElement : null;
    openPanels.push(panel);
    if (!hasOpenChild) focusInto(panel, initialFocusRef?.current);

    // Bubble phase on document: widgets inside the dialog (a Menu) see Escape first and mark it
    // handled with preventDefault, so one Escape closes only the innermost layer.
    const onKeyDown = (event: KeyboardEvent) => {
      if (topmostPanel() !== panel) return;
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return;
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const tabbable = getTabbable(panelRef.current);
      if (tabbable.length === 0) {
        event.preventDefault();
        panelRef.current.focus();
        return;
      }
      const first = tabbable[0];
      const last = tabbable[tabbable.length - 1];
      const active = document.activeElement;
      const outside = !panelRef.current.contains(active);
      if (event.shiftKey && (active === first || active === panelRef.current || outside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || outside)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      openPanels.splice(openPanels.indexOf(panel), 1);
      const back = returnFocusTarget.current?.current ?? opener;
      const top = topmostPanel();
      // Focus never lands behind a dialog that is still open.
      if (back && back.isConnected && (!top || top.contains(back))) back.focus();
      else if (top) focusInto(top);
    };
    // Focus handling runs once per open; refs are read at open and close time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  return (
    <>
      <div className="v3-scrim" aria-hidden="true" onClick={closeOnScrim ? onClose : undefined} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx('v3-sheet', size === 'wide' && 'v3-sheet-wide', size === 'full' && 'v3-sheet-full')}
      >
        <div className="v3-sheet-h">
          <h2 id={titleId}>{title}</h2>
          <IconButton label={closeLabel} icon={<XMarkIcon aria-hidden="true" className="v3-ic" />} onClick={onClose} />
        </div>
        <div className="v3-sheet-b">{children}</div>
        {footer ? <div className="v3-sheet-f">{footer}</div> : null}
      </div>
    </>
  );
}
