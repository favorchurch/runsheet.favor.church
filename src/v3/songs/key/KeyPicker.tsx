'use client';

import { PlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { MAJOR_KEYS, MINOR_KEYS } from '@/lib/v3/songs/serviceKey';
import { cx } from '@/v3/ui';
import { currentServiceKeys, joinSongKeys, removeKeyAt, setKeyAt } from './model';

export interface KeyPickerProps {
  /** Stored SONGKEYS value for the activity. */
  songKeys?: string;
  /** Plain activity title text (used only when no key is stored). */
  activityTitle: string;
  /** Library song's original key (shown small and muted in the key list). */
  originalKey?: string;
  /** Optional song title for clearer accessible labels. */
  songTitle?: string;
  /** Disables interaction (e.g. offline). */
  disabled?: boolean;
  /** Renders in a compact style beside a song line in the Table or Card header. */
  compact?: boolean;
  /** Called with the new stored SONGKEYS value ('' to clear). */
  onChange: (nextKeys: string) => void;
  /** Optional slot for "Also set for 4PM" right after the key control. */
  after?: ReactNode;
  className?: string;
}

const stop = (event: ReactMouseEvent) => event.stopPropagation();

const EDGE = 12;
const GAP = 4;

/**
 * Service song key control (runsheet 251, R1 key list).
 * One tap opens the 28-key list; one tap picks a key and saves it to the draft.
 * Supports any number of additional keys (each removable on its own) and Clear.
 */
export function KeyPicker({
  songKeys,
  activityTitle,
  originalKey,
  songTitle,
  disabled = false,
  compact = false,
  onChange,
  after,
  className,
}: KeyPickerProps) {
  const current = currentServiceKeys({ songKeys, titleText: activityTitle });
  const [open, setOpen] = useState(false);
  /** Index being edited: 0 for primary/first key, k for further key, keys.length to append. */
  const [targetIndex, setTargetIndex] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const activeOpenerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const labelId = `${id}-h`;

  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) (activeOpenerRef.current ?? triggerRef.current)?.focus();
  }, []);

  const openFor = (index: number, opener: HTMLButtonElement | null) => {
    if (disabled) return;
    activeOpenerRef.current = opener;
    setTargetIndex(index);
    setOpen(true);
  };

  // Position the floating dialog near its trigger without overflowing the viewport.
  const locate = useCallback(() => {
    const panel = panelRef.current;
    const anchor = activeOpenerRef.current ?? triggerRef.current;
    if (!panel || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    const isPhone = window.innerWidth < 600;
    if (isPhone) {
      panel.style.left = '';
      panel.style.top = '';
      panel.style.bottom = '';
      return;
    }
    const width = panel.offsetWidth || 320;
    const height = panel.offsetHeight || 300;
    const left = Math.max(EDGE, Math.min(rect.left, window.innerWidth - width - EDGE));
    const below = rect.bottom + GAP;
    const above = rect.top - height - GAP;
    const top = below + height + EDGE <= window.innerHeight ? below : above >= EDGE ? above : Math.max(EDGE, window.innerHeight - height - EDGE);
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
    panel.style.bottom = '';
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    locate();
    window.addEventListener('resize', locate);
    window.addEventListener('scroll', locate, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', locate);
      window.removeEventListener('scroll', locate, { capture: true });
    };
  }, [open, locate]);

  useEffect(() => {
    if (disabled && open) close(false);
  }, [disabled, open, close]);

  useEffect(() => {
    if (!open) return;
    const selected = panelRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    const first = panelRef.current?.querySelector<HTMLButtonElement>('.v3-sk-opt');
    (selected ?? first)?.focus();
  }, [open, targetIndex]);

  useEffect(() => {
    if (disabled && open) close(false);
  }, [disabled, open, close]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      if (activeOpenerRef.current?.contains(target)) return;
      close(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open, close]);

  const onPanelKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  };

  const pickKey = (picked: string) => {
    if (disabled) return;
    const next = setKeyAt(current.keys, targetIndex, picked);
    onChange(joinSongKeys(next));
    close(true);
  };

  const clearKeys = () => {
    if (disabled) return;
    onChange('');
    close(true);
  };

  const removeFurther = (index: number) => {
    if (disabled) return;
    const next = removeKeyAt(current.keys, index);
    onChange(joinSongKeys(next));
  };

  const isAdding = targetIndex >= current.keys.length && current.keys.length > 0;
  const activeKey = isAdding ? undefined : current.keys[targetIndex];
  const forSong = songTitle ? ` for ${songTitle}` : '';
  const triggerLabel = current.text
    ? `Change key ${current.text}${forSong}`
    : `Set key${forSong}`;

  const dialog = open && typeof document !== 'undefined'
    ? createPortal(
        <>
          <div className="v3-sk-scrim" aria-hidden="true" onClick={() => close(true)} />
          <div
            ref={panelRef}
            className="v3-sk-pop"
            role="dialog"
            aria-labelledby={labelId}
            data-bulk-song=""
            data-song-key-dialog=""
            onMouseDown={stop}
            onClick={stop}
            onKeyDown={onPanelKeyDown}
          >
            <div className="v3-sk-head">
              <div>
                <h3 id={labelId} className="v3-sk-title">
                  {isAdding ? 'Add another key' : 'Key for this service'}
                </h3>
                {originalKey ? (
                  <p className="v3-sk-orig">Original key {originalKey}</p>
                ) : null}
              </div>
              <button
                type="button"
                className="v3-sk-close"
                aria-label="Close key list"
                onClick={() => close(true)}
              >
                <XMarkIcon aria-hidden="true" className="v3-ic" />
              </button>
            </div>

            <div className="v3-sk-groups">
              <div className="v3-sk-group" role="group" aria-label="Major keys">
                <div className="v3-sk-lab">Major</div>
                <div className="v3-sk-grid">
                  {MAJOR_KEYS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      className={cx('v3-sk-opt', activeKey === key && 'is-active')}
                      aria-pressed={activeKey === key}
                      disabled={disabled}
                      onClick={() => pickKey(key)}
                    >
                      {key}
                    </button>
                  ))}
                </div>
              </div>
              <div className="v3-sk-group" role="group" aria-label="Minor keys">
                <div className="v3-sk-lab">Minor</div>
                <div className="v3-sk-grid">
                  {MINOR_KEYS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      className={cx('v3-sk-opt', activeKey === key && 'is-active')}
                      aria-pressed={activeKey === key}
                      disabled={disabled}
                      onClick={() => pickKey(key)}
                    >
                      {key}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="v3-sk-foot">
              {current.keys.length > 0 && !isAdding ? (
                <button
                  type="button"
                  className="v3-sk-act"
                  disabled={disabled}
                  onClick={() => setTargetIndex(current.keys.length)}
                >
                  <PlusIcon aria-hidden="true" className="v3-ic-s" />
                  Add another key
                </button>
              ) : (
                <span />
              )}
              {current.keys.length > 0 ? (
                <button type="button" className="v3-sk-act v3-sk-clear" disabled={disabled} onClick={clearKeys}>
                  Clear
                </button>
              ) : null}
            </div>
          </div>
        </>,
        document.querySelector('.v3') ?? document.body,
      )
    : null;

  return (
    <span className={cx('v3-sk-wrap', compact && 'is-compact', className)} onMouseDown={stop} onDoubleClick={stop} onClick={stop}>
      {current.keys.length === 0 ? (
        <button
          ref={triggerRef}
          type="button"
          className={cx('v3-sk-btn', 'is-empty', compact && 'is-compact')}
          aria-label={triggerLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          disabled={disabled}
          onClick={(event) => {
            event.stopPropagation();
            if (open) close(true);
            else openFor(0, event.currentTarget);
          }}
        >
          Set key
        </button>
      ) : (
        <span className="v3-sk-chips">
          <button
            ref={triggerRef}
            type="button"
            className={cx('v3-sk-btn', current.source === 'title' && 'is-title', compact && 'is-compact')}
            aria-label={triggerLabel}
            aria-haspopup="dialog"
            aria-expanded={open}
            disabled={disabled}
            onClick={(event) => {
              event.stopPropagation();
              if (open && !isAdding) close(true);
              else openFor(0, event.currentTarget);
            }}
          >
            {current.text}
          </button>
          {current.keys.slice(1).map((key, offset) => {
            const index = offset + 1;
            return (
              <span key={`${index}-${key}`} className="v3-sk-extra">
                <button
                  type="button"
                  className="v3-sk-extra-rm"
                  aria-label={`Remove key ${key}${forSong}`}
                  disabled={disabled}
                  onClick={(event) => {
                    event.stopPropagation();
                    removeFurther(index);
                  }}
                >
                  <span>{key}</span>
                  <XMarkIcon aria-hidden="true" className="v3-ic-s" />
                </button>
              </span>
            );
          })}
          {!compact ? (
            <button
              type="button"
              className="v3-sk-add"
              aria-label={`Add another key${forSong}`}
              aria-haspopup="dialog"
              aria-expanded={open && isAdding}
              disabled={disabled}
              onClick={(event) => {
                event.stopPropagation();
                openFor(current.keys.length, event.currentTarget);
              }}
            >
              <PlusIcon aria-hidden="true" className="v3-ic-s" />
              Add another key
            </button>
          ) : null}
        </span>
      )}
      {after}
      {dialog}
    </span>
  );
}
