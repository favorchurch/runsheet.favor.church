'use client';

import { ArrowLeftIcon, XMarkIcon } from '@heroicons/react/24/outline';
import type { ReactNode, RefObject } from 'react';
import { IconButton } from '@/v3/ui';

/** Where the screen reaches the bar, to put the focus. */
export interface PaneBarRefs {
  backRef?: RefObject<HTMLButtonElement | null>;
  closeRef?: RefObject<HTMLButtonElement | null>;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  headingId?: string;
}

/** The open song's top bar: Back under 1180, where it is a page of its own, and Close beside the list. */
export function SongPaneBar({
  title,
  sub,
  backLabel = 'Back to Songs',
  onClose,
  backRef,
  closeRef,
  headingRef,
  headingId,
}: PaneBarRefs & {
  title: ReactNode;
  sub?: ReactNode;
  backLabel?: string;
  onClose: () => void;
}) {
  return (
    <header className="v3-svc-top sg-bar">
      <div className="v3-svc-bar">
        <IconButton
          ref={backRef}
          className="sg-back"
          label={backLabel}
          icon={<ArrowLeftIcon aria-hidden="true" className="v3-ic" />}
          onClick={onClose}
        />
        <div className="v3-svc-ttl">
          <h1 ref={headingRef} id={headingId} tabIndex={-1}>
            {title}
          </h1>
          {sub ? <p className="v3-svc-sub">{sub}</p> : null}
        </div>
        <div className="v3-svc-tools">
          <IconButton
            ref={closeRef}
            className="sg-x"
            label="Close"
            icon={<XMarkIcon aria-hidden="true" className="v3-ic" />}
            onClick={onClose}
          />
        </div>
      </div>
    </header>
  );
}
