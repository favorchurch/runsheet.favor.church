'use client';

import { ClipboardIcon, DocumentDuplicateIcon, ScissorsIcon } from '@heroicons/react/24/outline';
import { useLayoutEffect, useRef, type ComponentType, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type SVGProps } from 'react';

export type ClipAction = 'cut' | 'copy' | 'paste';

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
const CLIP: Array<{ action: ClipAction; label: string; icon: Icon }> = [
  { action: 'cut', label: 'Cut', icon: ScissorsIcon },
  { action: 'copy', label: 'Copy', icon: DocumentDuplicateIcon },
  { action: 'paste', label: 'Paste', icon: ClipboardIcon },
];

/** The top row of a menu of the grid: Cut, Copy, Paste, then what else acts on the cells, scrolling sideways. */
export function MenuStrip({ label, onClip, children }: { label: string; onClip: (action: ClipAction) => void; children?: ReactNode }) {
  const strip = useRef<HTMLDivElement>(null);
  const onScroll = () => {
    const el = strip.current;
    el?.toggleAttribute('data-end', el.scrollWidth - el.scrollLeft - el.clientWidth < 2);
  };
  useLayoutEffect(onScroll);
  return (
    <div ref={strip} className="v3-bk-mstrip" role="toolbar" aria-label={label} onScroll={onScroll}>
      {CLIP.map(({ action, label: name, icon: Glyph }) => (
        <button key={action} type="button" aria-label={name} title={name} onClick={() => onClip(action)}>
          <Glyph aria-hidden="true" />
        </button>
      ))}
      {children}
      <i className="v3-bk-mfade" aria-hidden="true" />
    </div>
  );
}

/** Down and up go through Cut, Copy, Paste and the rows; left and right go along the row of icons. */
export function menuArrows(event: ReactKeyboardEvent, panel: HTMLElement) {
  const sideways = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
  if (!sideways && !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  const all = [...panel.querySelectorAll<HTMLButtonElement>(sideways ? '.v3-bk-mstrip button' : '.v3-bk-mstrip > button, .v3-bk-mi')].filter(
    (button) => !button.disabled && button.getAttribute('aria-disabled') !== 'true',
  );
  const at = all.indexOf(document.activeElement as HTMLButtonElement);
  if (sideways && at < 0) return;
  event.preventDefault();
  const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight';
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : (at + all.length + (forward ? 1 : -1)) % all.length;
  all[next]?.focus();
}
