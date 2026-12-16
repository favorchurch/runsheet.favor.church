'use client';

import { CheckIcon } from '@heroicons/react/24/outline';
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { cx } from './cx';
import { POPOVER_ORIGIN, enterPopover, exitPopover, ghostOut, uiMotion } from './uiMotion';

export interface MenuItem {
  id: string;
  label: ReactNode;
  icon?: ReactNode;
  onSelect?: () => void;
  /** Shown at 50% and not activatable; it stays reachable with the arrow keys so its label is read. */
  disabled?: boolean;
  /** Radio-style menus (view selector): the selected option shows a check and bold. */
  selected?: boolean;
  /** Destructive option: danger text. */
  danger?: boolean;
  /** Draw a rule above this item. */
  separatorBefore?: boolean;
}

export interface MenuProps {
  /** Accessible name of the trigger, e.g. "More actions" or "View: All". */
  label: string;
  /** Visible trigger content; when absent the label is visually hidden and the icon is used. */
  trigger: ReactNode;
  triggerClassName?: string;
  items: MenuItem[];
  caption?: ReactNode;
  placement?: 'end' | 'start' | 'up';
  /** Radio menus use menuitemradio. */
  selectable?: boolean;
}

/**
 * Menu button (SPEC section 8): Enter, Space and ArrowDown open on the first item, ArrowUp on the
 * last; ArrowUp/ArrowDown wrap, Home/End jump; Escape closes and returns focus to the trigger; Tab
 * closes; a click outside closes. It grows from the corner nearest its button over one 90 ms fade, with
 * no item stagger (C10).
 */
export function Menu({
  label,
  trigger,
  triggerClassName,
  items,
  caption,
  placement = 'end',
  selectable = false,
}: MenuProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const popRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const handle = enterPopover(uiMotion, popRef.current);
    return handle.cancel;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // The popover is already out of the page when this cleanup runs: a copy plays the exit.
  useEffect(() => {
    const pop = popRef.current;
    if (!open || !pop) return;
    const host = pop.parentElement;
    return () => {
      if (!pop.isConnected) ghostOut(pop, host, (ghost) => exitPopover(uiMotion, ghost));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open) itemRefs.current[active]?.focus();
  }, [open, active]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const openAt = (index: number) => {
    if (items.length === 0) return;
    setActive(index);
    setOpen(true);
  };

  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  };

  const startIndex = () => {
    const selected = selectable ? items.findIndex((item) => item.selected) : -1;
    return selected >= 0 ? selected : 0;
  };

  const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openAt(startIndex());
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      openAt(items.length - 1);
    }
  };

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const count = Math.max(items.length, 1);
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActive((index) => (index + 1) % count);
        break;
      case 'ArrowUp':
        event.preventDefault();
        setActive((index) => (index - 1 + count) % count);
        break;
      case 'Home':
        event.preventDefault();
        setActive(0);
        break;
      case 'End':
        event.preventDefault();
        setActive(count - 1);
        break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        close(true);
        break;
      case 'Tab':
        close(false);
        break;
      default:
        break;
    }
  };

  const choose = (item: MenuItem) => {
    if (item.disabled) return;
    close(true);
    item.onSelect?.();
  };

  return (
    <div className="v3-menu-wrap" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className={triggerClassName ?? 'v3-btn v3-btn-icon'}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={items.length === 0}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        onClick={() => (open ? close(false) : openAt(startIndex()))}
        onKeyDown={onTriggerKeyDown}
      >
        {trigger}
      </button>
      {open ? (
        <div
          ref={popRef}
          id={menuId}
          role="menu"
          aria-label={label}
          className={cx('v3-pop', `v3-pop-${placement}`)}
          style={{ transformOrigin: POPOVER_ORIGIN[placement] }}
          onKeyDown={onMenuKeyDown}
        >
          {caption ? (
            <div className="v3-pop-cap" role="presentation">
              {caption}
            </div>
          ) : null}
          {items.map((item, index) => (
            <Fragment key={item.id}>
              {item.separatorBefore ? <hr role="separator" /> : null}
              <button
                ref={(el) => {
                  itemRefs.current[index] = el;
                }}
                type="button"
                role={selectable ? 'menuitemradio' : 'menuitem'}
                aria-checked={selectable ? Boolean(item.selected) : undefined}
                aria-disabled={item.disabled || undefined}
                tabIndex={index === active ? 0 : -1}
                className={cx('v3-opt', item.danger && 'v3-opt-danger')}
                onClick={() => choose(item)}
                onFocus={() => setActive(index)}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.selected ? <CheckIcon aria-hidden="true" className="v3-ic v3-ck" /> : null}
              </button>
            </Fragment>
          ))}
        </div>
      ) : null}
    </div>
  );
}
