'use client';

import { DocumentDuplicateIcon } from '@heroicons/react/24/outline';
import { createPortal } from 'react-dom';
import { SHARED_BAR_ATTR } from '@/v3/editor/BulkFormatBar';
import { useMenuPanel } from '../menu/useMenuPanel';

export interface BlockMenuProps {
  /** "12 selected cells"; for someone who may only read, "Selected cells". */
  label: string;
  cell: () => HTMLElement | null;
  host: HTMLElement;
  onCopy: () => void;
  onClose: (refocus: boolean) => void;
}

/**
 * The menu of a block, and of any cell for someone who may only read (issue 671 B and I): the cell menu's own
 * panel. So far it holds Copy alone.
 */
export function BlockMenu({ label, cell, host, onCopy, onClose }: BlockMenuProps) {
  const { panel, style } = useMenuPanel(cell, onClose);
  return createPortal(
    <section
      ref={panel}
      className="v3-bk-menu"
      role="group"
      aria-label={label}
      style={style}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose(true);
      }}
      onBlur={(event) => {
        const to = event.relatedTarget as Element | null;
        if (to && !panel.current?.contains(to)) onClose(false);
      }}
      {...{ [SHARED_BAR_ATTR]: '' }}
    >
      <button type="button" className="v3-bk-mi v3-bk-mi-ic" onClick={onCopy}>
        <DocumentDuplicateIcon aria-hidden="true" />
        Copy
      </button>
    </section>,
    host,
  );
}
