'use client';

import { ArrowLeftIcon, XMarkIcon } from '@heroicons/react/24/outline';
import type { ReactNode } from 'react';
import { IconButton } from '@/v3/ui';

/** The open song's top bar: Back under 1180, where it is a page of its own, and Close beside the list. */
export function SongPaneBar({ title, onClose }: { title: ReactNode; onClose: () => void }) {
  return (
    <header className="v3-svc-top sg-bar">
      <div className="v3-svc-bar">
        <IconButton className="sg-back" label="Back to Songs" icon={<ArrowLeftIcon aria-hidden="true" className="v3-ic" />} onClick={onClose} />
        <div className="v3-svc-ttl">
          <h1>{title}</h1>
        </div>
        <div className="v3-svc-tools">
          <IconButton className="sg-x" label="Close" icon={<XMarkIcon aria-hidden="true" className="v3-ic" />} onClick={onClose} />
        </div>
      </div>
    </header>
  );
}
