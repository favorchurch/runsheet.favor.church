'use client';

import { ArrowLeftIcon, XMarkIcon } from '@heroicons/react/24/outline';
import type { ReactNode, RefObject } from 'react';
import { IconButton } from '@/v3/ui';

/** What the screen gives the open song: the window it is in, and where to put the focus. */
export interface PaneBarRefs {
  /** From 900 the song is a window over the list. Under it, a page of its own. */
  inWindow?: boolean;
  /** The bar's one way out: Back on the page, Close in the window. */
  outRef?: RefObject<HTMLButtonElement | null>;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  headingId?: string;
}

/** The open song's top bar: with Back on its page, and as the head of its window with Close. */
export function SongPaneBar({
  title,
  sub,
  backLabel = 'Back to Songs',
  onClose,
  inWindow = false,
  outRef,
  headingRef,
  headingId,
}: PaneBarRefs & {
  title: ReactNode;
  sub?: ReactNode;
  backLabel?: string;
  onClose: () => void;
}) {
  if (inWindow) {
    return (
      <div className="v3-sheet-h sg-bar">
        <div className="sg-bar-t">
          <h2 ref={headingRef} id={headingId} tabIndex={-1}>
            {title}
          </h2>
          {sub ? <p className="v3-muted v3-small">{sub}</p> : null}
        </div>
        <IconButton ref={outRef} label="Close" icon={<XMarkIcon aria-hidden="true" className="v3-ic" />} onClick={onClose} />
      </div>
    );
  }
  return (
    <header className="v3-svc-top sg-bar">
      <div className="v3-svc-bar">
        <IconButton ref={outRef} label={backLabel} icon={<ArrowLeftIcon aria-hidden="true" className="v3-ic" />} onClick={onClose} />
        <div className="v3-svc-ttl">
          <h1 ref={headingRef} id={headingId} tabIndex={-1}>
            {title}
          </h1>
          {sub ? <p className="v3-svc-sub">{sub}</p> : null}
        </div>
      </div>
    </header>
  );
}
