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
import { createPortal } from 'react-dom';
import { cx } from './cx';
import { getTabbable } from './focus';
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
  /** Escape a clipped or isolated host such as an animated timeline row. */
  viewportAnchored?: boolean;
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
  viewportAnchored = false,
}: MenuProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [layer, setLayer] = useState<Element | null>(null);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const popRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !popRef.current) return;
    const handle = enterPopover(uiMotion, popRef.current);
    return handle.cancel;
  }, [open, layer]);

  useLayoutEffect(() => {
    if (!open || !layer) return;
    const pop = popRef.current;
    const trigger = triggerRef.current;
    if (!pop || !trigger) return;
    const nav = layer.querySelector('.v3-tabbar');
    const viewport = window.visualViewport;

    const position = () => {
      const gap = 8;
      const width = viewport?.width ?? document.documentElement.clientWidth;
      const height = viewport?.height ?? document.documentElement.clientHeight;
      if (!width || !height) return;
      const leftEdge = (viewport?.offsetLeft ?? 0) + gap;
      const topEdge = (viewport?.offsetTop ?? 0) + gap;
      const rightEdge = leftEdge + width - gap * 2;
      const navBox = nav?.getBoundingClientRect();
      const bottomEdge = Math.min(topEdge + height - gap, navBox?.height ? navBox.top : Infinity) - gap;
      const anchor = trigger.getBoundingClientRect();
      if (anchor.bottom <= topEdge || anchor.top >= bottomEdge || anchor.right <= leftEdge || anchor.left >= rightEdge) {
        setOpen(false);
        return;
      }
      pop.style.maxWidth = `${Math.max(1, rightEdge - leftEdge)}px`;
      const below = Math.max(0, bottomEdge - anchor.bottom - gap);
      const above = Math.max(0, anchor.top - gap - topEdge);
      const upward = below < pop.scrollHeight && above > below;
      const room = upward ? above : below;
      pop.style.maxHeight = `${Math.max(1, Math.min(room, bottomEdge - topEdge))}px`;
      pop.style.left = `${Math.max(leftEdge, Math.min(anchor.right - pop.offsetWidth, rightEdge - pop.offsetWidth))}px`;
      pop.style.top = `${Math.max(topEdge, Math.min(upward ? anchor.top - gap - pop.offsetHeight : anchor.bottom + gap, bottomEdge - pop.offsetHeight))}px`;
      pop.style.transformOrigin = upward ? 'bottom right' : 'top right';
    };

    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    viewport?.addEventListener('resize', position);
    viewport?.addEventListener('scroll', position);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
      viewport?.removeEventListener('resize', position);
      viewport?.removeEventListener('scroll', position);
    };
  }, [open, layer]);

  // The popover is already out of the page when this cleanup runs: a copy plays the exit.
  useEffect(() => {
    const pop = popRef.current;
    if (!open || !pop) return;
    const host = pop.parentElement;
    return () => {
      if (!pop.isConnected) ghostOut(pop, host, (ghost) => exitPopover(uiMotion, ghost));
    };
  }, [open, layer]);

  useEffect(() => {
    if (open) itemRefs.current[active]?.focus();
  }, [open, active, layer]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!wrapRef.current?.contains(target) && !popRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const openAt = (index: number) => {
    if (items.length === 0) return;
    if (viewportAnchored) setLayer(triggerRef.current?.closest('.v3') ?? document.body);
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
      case 'Tab': {
        // The portal is not next to the trigger in DOM order. Restore the starting point
        // so native Tab / Shift+Tab continues from the trigger rather than the V3 root's end.
        if (layer && triggerRef.current) {
          const candidates = getTabbable(document.body).filter((el) => !popRef.current?.contains(el));
          const index = candidates.indexOf(triggerRef.current);
          const target = index < 0 ? undefined : candidates[index + (event.shiftKey ? -1 : 1)];
          if (target) {
            event.preventDefault();
            target.focus();
            close(false);
          } else {
            close(true);
          }
        } else {
          close(false);
        }
        break;
      }
      default:
        break;
    }
  };

  const choose = (item: MenuItem) => {
    if (item.disabled) return;
    close(true);
    item.onSelect?.();
  };

  const panel = open ? (
    <div
      ref={popRef}
      id={menuId}
      role="menu"
      aria-label={label}
      className={cx('v3-pop', layer ? 'v3-pop-viewport' : `v3-pop-${placement}`)}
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
  ) : null;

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
      {layer && panel ? createPortal(panel, layer) : panel}
    </div>
  );
}
