'use client';

import { ArrowLeftIcon, XMarkIcon } from '@heroicons/react/24/outline';
import type { ReactNode, RefObject } from 'react';
import { IconButton } from '@/v3/ui';

/** The open song's top bar: Back under 1180, where it is a page of its own, and Close beside the list. */
export function SongPaneBar({
  title,
  sub,
  onClose,
  backRef,
  closeRef,
  headingRef,
  headingId,
}: {
  title: ReactNode;
  sub?: ReactNode;
  onClose: () => void;
  backRef?: RefObject<HTMLButtonElement | null>;
  closeRef?: RefObject<HTMLButtonElement | null>;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  headingId?: string;
}) {
  return (
    <header className="v3-svc-top sg-bar">
      <div className="v3-svc-bar">
        <IconButton
          ref={backRef}
          className="sg-back"
          label="Back to Songs"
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
