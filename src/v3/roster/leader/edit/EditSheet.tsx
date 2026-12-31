'use client';

import { XMarkIcon } from '@heroicons/react/24/outline';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { getTabbable, IconButton } from '@/v3/ui';
import { useOverlayHistory } from '@/v3/ui/overlayHistory';

/**
 * The editor's modal: a bottom sheet under 720 (460 wide at most, 90dvh high, title and close pinned),
 * a centred dialog from 720. Focus moves in on every step, Tab stays inside, Escape closes.
 */
export function EditSheet({
  step,
  title,
  context,
  onClose,
  children,
}: {
  /** Which step is showing: focus moves when this changes, never for a title that only reads differently. */
  step: unknown;
  title: ReactNode;
  context: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // Issue 342: the phone's Back closes the sheet.
  useOverlayHistory(true, () => closeRef.current());

  // Each step names itself: the title takes focus so a screen reader reads where it is.
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const el = panel.current;
      if (!el) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const tabbable = getTabbable(el);
      if (tabbable.length === 0) {
        event.preventDefault();
        heading.current?.focus();
        return;
      }
      const first = tabbable[0];
      const last = tabbable[tabbable.length - 1];
      const active = document.activeElement;
      const outside = !el.contains(active);
      if (event.shiftKey && (active === first || active === heading.current || outside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || outside)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="v3-le-layer">
      <div
        className="v3-le-frame"
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} className="v3-le-sheet">
          <div className="v3-le-h">
            <h2 id={titleId} ref={heading} tabIndex={-1}>
              {title}
            </h2>
            <IconButton label="Close" icon={<XMarkIcon aria-hidden="true" className="v3-ic" />} onClick={onClose} />
          </div>
          <div className="v3-le-b">
            <p className="v3-le-ctx">{context}</p>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
