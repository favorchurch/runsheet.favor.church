'use client';

import { ChevronDownIcon } from '@heroicons/react/24/outline';
import { useId, type ReactNode } from 'react';

/** A context section under 1180 (key roles, preacher notes): one button with aria-expanded. */
export function Disclosure({
  icon,
  title,
  summary,
  open,
  onToggle,
  children,
  aside,
}: {
  icon: ReactNode;
  title: string;
  summary?: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  /** A link on the heading row, before the chevron. A sibling of the button, never inside it. */
  aside?: ReactNode;
}) {
  const bodyId = useId();
  return (
    <div className="v3-ws-disc" data-open={open} data-aside={aside ? '' : undefined}>
      <button
        type="button"
        className="v3-ws-disc-h"
        aria-expanded={open}
        aria-controls={open ? bodyId : undefined}
        onClick={onToggle}
      >
        {icon}
        <span className="v3-ws-disc-t">{title}</span>
        {summary ? <span className="v3-muted">{summary}</span> : null}
        <ChevronDownIcon aria-hidden="true" className="v3-ic v3-chev" />
      </button>
      {aside}
      {open ? (
        <div className="v3-ws-disc-b" id={bodyId}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
