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
import { currentServiceKeys, joinSongKeys, normalizeSongKeys, removeKeyAt, setKeyAt } from './model';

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
 * Service song key control (runsheet 251, R1 key list, K5 single line button).
 * The line shows one button with the full key text (or "Set key").
 * When two or more keys are set, the dialog shows them in played order under the heading
 * so any key can be selected and changed, and every key after the first can be removed.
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
  // Normalize enharmonic title keys (e.g. A# -> Bb) inside the picker and when editing; leave the unedited line untouched.
  const editableKeys = current.source === 'title' ? normalizeSongKeys(current.keys) : current.keys;
  const [open, setOpen] = useState(false);
  /** Index being edited: 0 for primary/first key, k for further key, keys.length to append. */
  const [targetIndex, setTargetIndex] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);
  const focusGridRef = useRef(false);
  const focusAfterRemoveRef = useRef<{ nextText: string; focusIndex: number } | null>(null);
  const id = useId();
  const labelId = `${id}-h`;

  const close = useCallback((refocus = true) => {
    setOpen(false);
    focusAfterRemoveRef.current = null;
    focusGridRef.current = false;
    if (refocus) triggerRef.current?.focus();
  }, []);

  const openPicker = () => {
    if (disabled) return;
    setTargetIndex(0);
    setOpen(true);
  };

  // Position the floating dialog near its trigger without overflowing the viewport.
  const locate = useCallback(() => {
    const panel = panelRef.current;
    const anchor = triggerRef.current;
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
  }, [open, locate, current.keys.length]);

  useEffect(() => {
    if (disabled && open) close(false);
  }, [disabled, open, close]);

  const isAdding = targetIndex >= current.keys.length && current.keys.length > 0;

  // Focus the active grid option on open, or the first grid option when switching into "Add another key".
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open) return;
    if (justOpened) {
      const selected = panelRef.current?.querySelector<HTMLButtonElement>('.v3-sk-opt[aria-pressed="true"]');
      const first = panelRef.current?.querySelector<HTMLButtonElement>('.v3-sk-opt');
      (selected ?? first)?.focus();
      return;
    }
    if (focusGridRef.current && isAdding) {
      focusGridRef.current = false;
      panelRef.current?.querySelector<HTMLButtonElement>('.v3-sk-opt')?.focus();
    }
  }, [open, isAdding]);

  // After removing a key from the row, keep the dialog open and place focus on a remaining control inside it.
  useEffect(() => {
    if (!open) {
      focusAfterRemoveRef.current = null;
      return;
    }
    const pending = focusAfterRemoveRef.current;
    if (!pending || current.text !== pending.nextText) return;
    focusAfterRemoveRef.current = null;
    const panel = panelRef.current;
    if (!panel) return;
    if (current.keys.length >= 2) {
      const buttons = panel.querySelectorAll<HTMLButtonElement>('.v3-sk-seq-key');
      const nextButton = buttons[Math.min(pending.focusIndex, buttons.length - 1)];
      if (nextButton) {
        nextButton.focus();
        return;
      }
    }
    const selected = panel.querySelector<HTMLButtonElement>('.v3-sk-opt[aria-pressed="true"]');
    const first = panel.querySelector<HTMLButtonElement>('.v3-sk-opt');
    (selected ?? first)?.focus();
  }, [open, current.text, current.keys.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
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
      return;
    }
    if (event.key === 'Tab') {
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.tabIndex >= 0);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (event.shiftKey) {
        if (!active || active === panel || !panel.contains(active) || active === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === panel || !panel.contains(active) || active === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  const pickKey = (picked: string) => {
    if (disabled) return;
    const next = setKeyAt(editableKeys, targetIndex, picked);
    onChange(joinSongKeys(next));
    close(true);
  };

  const clearKeys = () => {
    if (disabled) return;
    onChange('');
    close(true);
  };

  const removeFurther = (index: number) => {
    if (disabled || index <= 0) return;
    const next = removeKeyAt(editableKeys, index);
    const nextText = joinSongKeys(next);
    focusAfterRemoveRef.current = {
      nextText,
      focusIndex: Math.min(index, Math.max(0, next.length - 1)),
    };
    if (isAdding) {
      setTargetIndex(next.length);
    } else if (index < targetIndex) {
      setTargetIndex(targetIndex - 1);
    } else if (index === targetIndex) {
      setTargetIndex(Math.min(index, Math.max(0, next.length - 1)));
    }
    onChange(nextText);
  };

  const activeKey = isAdding ? undefined : editableKeys[targetIndex];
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
            tabIndex={-1}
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

            {editableKeys.length >= 2 ? (
              <div className="v3-sk-seq" role="group" aria-label="Keys in order">
                {editableKeys.map((key, index) => {
                  const selected = !isAdding && targetIndex === index;
                  return (
                    <span key={`${index}-${key}`} className={cx('v3-sk-seq-item', selected && 'is-selected')}>
                      <button
                        type="button"
                        className={cx('v3-sk-seq-key', selected && 'is-selected')}
                        aria-pressed={selected}
                        aria-label={`Key ${index + 1} of ${editableKeys.length}: ${key}${forSong}`}
                        disabled={disabled}
                        onClick={() => setTargetIndex(index)}
                      >
                        {key}
                      </button>
                      {index > 0 ? (
                        <button
                          type="button"
                          className="v3-sk-seq-rm"
                          aria-label={`Remove key ${key}${forSong}`}
                          disabled={disabled}
                          onClick={(event) => {
                            event.stopPropagation();
                            removeFurther(index);
                          }}
                        >
                          <XMarkIcon aria-hidden="true" className="v3-ic-s" />
                        </button>
                      ) : null}
                    </span>
                  );
                })}
              </div>
            ) : null}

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
                  onClick={() => {
                    focusGridRef.current = true;
                    setTargetIndex(current.keys.length);
                  }}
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
      <button
        ref={triggerRef}
        type="button"
        className={cx(
          'v3-sk-btn',
          current.keys.length === 0 && 'is-empty',
          current.source === 'title' && 'is-title',
          compact && 'is-compact',
        )}
        aria-label={triggerLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={(event) => {
          event.stopPropagation();
          if (open) close(true);
          else openPicker();
        }}
      >
        <span className="v3-sk-pill">{current.keys.length === 0 ? 'Set key' : current.text}</span>
      </button>
      {after}
      {dialog}
    </span>
  );
}
