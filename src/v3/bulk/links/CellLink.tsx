'use client';

import { LinkIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { LINK_PLACEHOLDER, linkSiteName, parseCellLink, safeLinkHref } from './linkModel';

export interface CellLinkChipProps {
  url: string;
  /** True while the cell is open for editing: shows the remove button beside the chip. */
  editable?: boolean;
  onRemove?: () => void;
}

/**
 * Link chip inside a Bulk edit text cell (issue 351 R3): shows the site name, opens in a new tab,
 * and never selects or opens the cell editor. While the cell is open, carries a remove button.
 */
export function CellLinkChip({ url, editable = false, onRemove }: CellLinkChipProps) {
  const href = safeLinkHref(url);
  if (!href) return null;
  const site = linkSiteName(url);
  const stop = (event: ReactMouseEvent) => event.stopPropagation();

  const chip = (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="v3-bk-chip"
      title={url}
      aria-label={'Open ' + site}
      onClick={stop}
      onMouseDown={stop}
      onDoubleClick={stop}
    >
      <LinkIcon aria-hidden="true" />
      <span>{site}</span>
    </a>
  );

  if (!editable || !onRemove) return chip;

  return (
    <div className="v3-bk-linkrow">
      {chip}
      <button
        type="button"
        aria-label="Remove link"
        title="Remove link"
        onMouseDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onClick={(event) => {
          event.stopPropagation();
          onRemove();
        }}
      >
        <XMarkIcon aria-hidden="true" />
      </button>
    </div>
  );
}

export interface CellLinkFieldProps {
  initialUrl: string | null;
  onSubmit: (url: string) => void;
  onCancel: () => void;
  onTab?: (shift: boolean) => boolean | void;
}

/**
 * In-cell link input (issue 351 R3): "Paste a link, then Enter".
 * Validates on Enter; Escape closes without saving and keeps the cell open.
 */
export function CellLinkField({ initialUrl, onSubmit, onCancel, onTab }: CellLinkFieldProps) {
  const [draft, setDraft] = useState(initialUrl ?? '');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = inputRef.current;
    input?.focus();
    input?.select();
  }, []);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
      return;
    }
    if (event.key === 'Tab' && onTab) {
      if (onTab(event.shiftKey) !== false) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      const parsed = parseCellLink(draft);
      if ('error' in parsed) {
        setError(parsed.error);
        return;
      }
      onSubmit(parsed.url);
    }
  };

  return (
    <>
      <div className="v3-bk-link">
        <LinkIcon aria-hidden="true" />
        <input
          ref={inputRef}
          type="url"
          className="v3-bk-url"
          aria-label="Attach link"
          aria-invalid={error !== null || undefined}
          placeholder={LINK_PLACEHOLDER}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            if (error) setError(null);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      {error ? (
        <span className="v3-bk-problem" role="alert">
          {error}
        </span>
      ) : null}
    </>
  );
}
