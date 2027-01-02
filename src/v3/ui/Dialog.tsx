'use client';

import { XMarkIcon } from '@heroicons/react/24/outline';
import { useEffect, useId, useLayoutEffect, useRef, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { IconButton } from './Button';
import { useOverlayHistory } from './overlayHistory';
import { cx } from './cx';
import { getTabbable } from './focus';
import { useSheetDrag } from './sheetDrag';
import {
  enterPanel,
  enterScrim,
  exitPanel,
  exitScrim,
  ghostOut,
  isWideViewport,
  overlayKind,
  uiMotion,
} from './uiMotion';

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
  /** Left out when the content draws its own head (`headingId`). */
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /**
   * sheet: bottom sheet under 600, centered dialog above. wide: 760 dialog. full: full screen or right drawer.
   * song: a song's window, 896 wide from 900 and a sheet under it. The page under it does not scroll.
   */
  size?: 'sheet' | 'wide' | 'full' | 'song';
  className?: string;
  /**
   * The id of the heading the content draws itself. The content is then the whole panel, with its own head,
   * scrolling body and foot, and that heading names the dialog. Focus that is inside already stays there.
   */
  headingId?: string;
  /**
   * Shown as a part of the page, and not as a window over it: no scrim, no focus trap, no Escape. The content stays
   * mounted when this changes, so a resize loses nothing in it.
   */
  page?: boolean;
  /** Element to focus on open. Defaults to the first tabbable element after the close button, then the close button. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Element to focus on close. Defaults to whatever had focus when the dialog opened (its opener). */
  returnFocusRef?: RefObject<HTMLElement | null>;
  /** Clicking the scrim closes unless this is false (destructive confirms may keep it). */
  closeOnScrim?: boolean;
  closeLabel?: string;
  /** False while it must stay open (a write on its way): X, Escape, the scrim, a drag and Back leave it. */
  canClose?: boolean;
}

/**
 * Modal dialog (SPEC section 8): focus moves in on open, Tab and Shift+Tab stay inside,
 * Escape closes, and focus returns to the opener on close. Under 600 it is a bottom sheet with a
 * grabber that can be dragged down by its header (C8). From 600 it is a dialog (C9).
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'sheet',
  className,
  headingId,
  page = false,
  initialFocusRef,
  returnFocusRef,
  closeOnScrim = true,
  closeLabel = 'Close',
  canClose = true,
}: DialogProps) {
  const ownId = useId();
  const titleId = headingId ?? ownId;
  const modal = open && !page;
  const pageRef = useRef(page);
  pageRef.current = page;
  const motionSize = size === 'song' ? 'wide' : size;
  const panelRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const canCloseRef = useRef(canClose);
  canCloseRef.current = canClose;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = () => {
    if (canCloseRef.current) onClose();
  };
  const close = () => onCloseRef.current();
  // The later presses of a double click on a row land in the song that its first press opened: they do nothing
  // there, until a press of its own. A key press has detail 0.
  const openedByPress = useRef(false);
  useLayoutEffect(() => {
    openedByPress.current = open;
  }, [open]);
  const onPress = (event: MouseEvent) => {
    if (event.detail <= 1) openedByPress.current = false;
    if (!openedByPress.current) return;
    event.preventDefault();
    event.stopPropagation();
  };
  // The mouse down too: it would move the focus or select a word.
  const pressGuard = size === 'song' ? { onMouseDownCapture: onPress, onClickCapture: onPress } : undefined;
  // Read at close time, so a target that mounts after open is still honoured.
  const returnFocusTarget = useRef(returnFocusRef);
  returnFocusTarget.current = returnFocusRef;
  const dismissedByDrag = useRef(false);
  // Issue 342: an open dialog is one history entry, so the phone's Back closes it.
  useOverlayHistory(modal, close, { canClose: () => canCloseRef.current });
  const sheetDrag = useSheetDrag({
    open: modal,
    enabled: () => canCloseRef.current && size !== 'full' && !isWideViewport(),
    panelRef,
    scrimRef,
    onDismiss: close,
    dismissedRef: dismissedByDrag,
  });

  // The panel and scrim come in before first paint. Size and viewport are read as the dialog opens.
  useLayoutEffect(() => {
    if (!modal) return;
    const kind = overlayKind(motionSize, isWideViewport());
    const scrim = enterScrim(uiMotion, scrimRef.current);
    const panel = enterPanel(uiMotion, kind, panelRef.current);
    return () => {
      scrim.cancel();
      panel.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modal]);

  // React has removed the panel by the time this cleanup runs, so a copy plays the exit. A panel
  // that is still attached was only re-run (not closed), and one dragged off screen has left already.
  useEffect(() => {
    const panel = panelRef.current;
    const scrim = scrimRef.current;
    if (!modal || !panel) return;
    const host = panel.parentElement;
    return () => {
      if (panel.isConnected) return;
      if (dismissedByDrag.current) {
        dismissedByDrag.current = false;
        return;
      }
      const kind = overlayKind(motionSize, isWideViewport());
      if (scrim) ghostOut(scrim, host, (ghost) => exitScrim(uiMotion, ghost));
      ghostOut(panel, host, (ghost) => exitPanel(uiMotion, kind, ghost));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modal]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!modal || !panel) return;
    // A nested dialog that opened in the same commit already holds focus: leave it there.
    const hasOpenChild = openPanels.some((other) => panel.contains(other));
    // Content with its own head may have taken the focus: its first field, or what had it while this was a page.
    const taken = hasOpenChild || (headingId !== undefined && panel.contains(document.activeElement));
    const opener = !taken && document.activeElement instanceof HTMLElement ? document.activeElement : null;
    openPanels.push(panel);
    if (!taken) focusInto(panel, initialFocusRef?.current);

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
      // It became a part of the page: nothing closed, and the focus stays where it is.
      if (panel.isConnected && pageRef.current) return;
      const back = returnFocusTarget.current?.current ?? opener;
      const top = topmostPanel();
      // Focus never lands behind a dialog that is still open.
      if (back && back.isConnected && (!top || top.contains(back))) back.focus(size === 'song' ? { preventScroll: true } : undefined);
      else if (top) focusInto(top);
    };
    // Focus handling runs once per open; refs are read at open and close time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modal]);

  if (!open) return null;

  return (
    <>
      {page ? null : <div ref={scrimRef} className="v3-scrim" aria-hidden="true" onClick={closeOnScrim ? close : undefined} {...pressGuard} />}
      <div
        ref={panelRef}
        role={page ? 'complementary' : 'dialog'}
        aria-modal={page ? undefined : true}
        aria-labelledby={titleId}
        tabIndex={page ? undefined : -1}
        className={cx(!page && 'v3-sheet', !page && size !== 'sheet' && `v3-sheet-${size}`, className)}
        {...pressGuard}
      >
        {headingId !== undefined ? (
          children
        ) : (
          <>
            <div className="v3-sheet-h" {...sheetDrag}>
              {size === 'full' ? null : <span className="v3-grab" aria-hidden="true" />}
              <h2 id={titleId}>{title}</h2>
              <IconButton label={closeLabel} icon={<XMarkIcon aria-hidden="true" className="v3-ic" />} onClick={close} disabled={!canClose} />
            </div>
            <div className="v3-sheet-b">{children}</div>
            {footer ? <div className="v3-sheet-f">{footer}</div> : null}
          </>
        )}
      </div>
    </>
  );
}
