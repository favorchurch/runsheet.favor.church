'use client';

import { PlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { SHARED_BAR_ATTR } from '@/v3/editor/BulkFormatBar';
import { SearchPopover } from '@/v3/editor/SearchPopover';
import type { EditorServices } from '@/v3/editor/types';
import { splitPeople } from '@/v3/sync/values';
import { Button } from '@/v3/ui';
import { useSheetDrag } from '@/v3/ui/sheetDrag';
import { isWideViewport } from '@/v3/ui/uiMotion';
import { stickyBottom } from '../stickyTop';
import { PEOPLE_OFFLINE_NOTE, rawPerson, withGuestSwitched, withPerson, withoutPerson, type PersonRole } from './peopleModel';

/** What marks the picker, so the grid knows focus moving into it has not left the open cell. */
export const PEOPLE_PICKER_ATTR = 'data-bulk-people';
/** Room left between the cell and the popover, and between the popover and the screen's edge. */
const CELL_GAP = 4;
const EDGE = 12;
const HEADER_ROOM = 72;

/** Phones up to 599px get a bottom sheet; from 600 up an anchored popover (P4). */
const isSheet = () => !isWideViewport();

export interface PeoplePickerProps {
  /** For the dialog's name. */
  activityName: string;
  /** One chip row per person column on the activity, with the Timeline's label. */
  roles: readonly PersonRole[];
  valueOf: (key: string) => string;
  onChange: (key: string, value: string) => void;
  /** Rock search; without it (no editor services) people can be removed and switched but not added. */
  search?: EditorServices['searchPeople'];
  offline: boolean;
  /** The open cell the popover hangs from. */
  cell: () => HTMLElement | null;
  /** The grid's scrolling frame: a sheet keeps the cell above it. */
  frame: () => HTMLElement | null;
  /** Where the picker is drawn: inside the app's own styles. */
  host: HTMLElement;
  /** The keyboard's height over the screen, so a sheet or popover sits above it. */
  inset: number;
  /** A key typed on the selected cell: it starts the search. */
  initialQuery?: string;
  /** Escape, a click outside or the sheet dragged away. Focus goes back to the cell only for the first. */
  onClose: (refocus: boolean) => void;
}

/**
 * The People cell's editor (issue 351 P1 to P5, C6): the Timeline's own chips and Rock search for each person
 * column of the activity, with no title, close button, Done or Saved footer. An anchored popover from 600 up,
 * a bottom sheet on phones. Each change goes straight to the cell's field, so it saves and undoes like any cell.
 */
export function PeoplePicker({ activityName, roles, valueOf, onChange, search, offline, cell, frame, host, inset, initialQuery, onClose }: PeoplePickerProps) {
  const panelRef = useRef<HTMLElement>(null);
  const scrimRef = useRef<HTMLElement>(null);
  const dismissed = useRef(false);
  /** The column whose search is open: the first one opens with the picker. */
  const [find, setFind] = useState<number>(search && !offline ? 0 : -1);
  const [typed, setTyped] = useState(initialQuery);
  const adds = useRef(new Map<number, HTMLButtonElement>());
  const refocus = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const drag = useSheetDrag({ open: true, enabled: isSheet, panelRef, scrimRef, onDismiss: () => onCloseRef.current(true), dismissedRef: dismissed });

  const locate = () => {
    const panel = panelRef.current;
    const anchor = cell();
    if (!panel || !anchor) return;
    const room = window.innerHeight - inset;
    const a = anchor.getBoundingClientRect();
    if (isSheet()) {
      panel.style.bottom = inset ? inset + 'px' : '';
      // The sheet never covers the cell: the grid scrolls it up above the sheet.
      const scroller = frame();
      // Never so far that the cell goes under what sticks at the top of the table.
      const over = scroller ? Math.min(a.bottom + 8 - (room - panel.offsetHeight), a.top - stickyBottom(scroller)) : 0;
      if (over > 0 && scroller) scroller.scrollTop += over;
      return;
    }
    panel.style.bottom = '';
    const scroller = frame();
    const bounds = scroller?.getBoundingClientRect();
    // The popover keeps off the app's header and off what sticks at the top of the table (issue 520).
    const ceiling = Math.max(HEADER_ROOM, scroller ? stickyBottom(scroller) : 0);
    const height = panel.offsetHeight;
    const below = a.bottom + CELL_GAP;
    const above = a.top - height - CELL_GAP;
    panel.style.left = Math.max((bounds?.left ?? 0) + 8, Math.min(a.left, window.innerWidth - panel.offsetWidth - EDGE)) + 'px';
    panel.style.top = (below + height + 8 <= room ? below : above >= ceiling ? above : Math.max(ceiling, room - height - 8)) + 'px';
  };
  const locateRef = useRef(locate);
  locateRef.current = locate;

  useLayoutEffect(() => {
    locateRef.current();
    const again = () => locateRef.current();
    const scroller = frame();
    window.addEventListener('resize', again);
    scroller?.addEventListener('scroll', again, { passive: true });
    const observer = typeof ResizeObserver === 'function' && panelRef.current ? new ResizeObserver(again) : null;
    if (observer && panelRef.current) observer.observe(panelRef.current);
    return () => {
      window.removeEventListener('resize', again);
      scroller?.removeEventListener('scroll', again);
      observer?.disconnect();
    };
    // Placed when it opens and whenever the page or its own size changes; the closures read the latest props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => locateRef.current(), [inset, roles.length]);

  // Without a search to focus, the panel takes focus so Escape and Tab work from the keyboard.
  useEffect(() => {
    if (find < 0) panelRef.current?.focus({ preventScroll: true });
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // After a pick the search closes and Add person takes focus again, ready for the next one.
  useEffect(() => {
    if (find >= 0 || refocus.current === null) return;
    adds.current.get(refocus.current)?.focus();
    refocus.current = null;
  }, [find]);

  // A press outside the picker, the open cell and the grid closes it; one inside the grid is the grid's to read.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target?.closest) return;
      if (panelRef.current?.contains(target) || target.closest('.v3-bk-grid, [' + SHARED_BAR_ATTR + '], .tc-pop')) return;
      onCloseRef.current(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, []);

  const closeSearch = (key?: number) => {
    if (key !== undefined) refocus.current = key;
    setTyped(undefined);
    setFind(-1);
  };

  const onPanelKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      onClose(true);
    }
  };

  const lastRole = roles.length - 1;
  return createPortal(
    <section
      ref={panelRef}
      className="v3-bk-people"
      role="dialog"
      aria-label={'People, ' + activityName}
      tabIndex={-1}
      {...{ [PEOPLE_PICKER_ATTR]: '' }}
      onKeyDown={onPanelKeyDown}
    >
      <i className="v3-bk-grab" aria-hidden="true" {...drag} />
      {roles.map((role, k) => {
        const value = valueOf(role.key);
        const tokens = splitPeople(value);
        return (
          <div className="v3-bk-prole" key={role.key}>
            <div className="v3-lab">
              <span>{role.label}</span>
              {offline ? <span className="v3-small v3-muted">Offline</span> : null}
            </div>
            <div className="v3-chips v3-menu-wrap">
              {tokens.map((token, i) => (
                <span key={token.raw + '#' + i} className="v3-chip" data-guest={token.isGuest || undefined}>
                  {token.name}
                  <button
                    type="button"
                    className="v3-bk-guest"
                    aria-pressed={token.isGuest}
                    aria-label={token.name + ' is a guest'}
                    onClick={() => onChange(role.key, withGuestSwitched(value, i))}
                  >
                    Guest
                  </button>
                  <button type="button" aria-label={'Remove ' + token.name} onClick={() => onChange(role.key, withoutPerson(value, i))}>
                    <XMarkIcon aria-hidden="true" className="v3-ic-s" />
                  </button>
                </span>
              ))}
              {search && find !== k ? (
                <Button
                  ref={(el) => {
                    if (el) adds.current.set(k, el);
                    else adds.current.delete(k);
                  }}
                  icon={<PlusIcon aria-hidden="true" className="v3-ic" />}
                  disabled={offline}
                  onClick={() => {
                    setTyped(undefined);
                    setFind(k);
                  }}
                >
                  Add person
                </Button>
              ) : null}
            </div>
            {search && find === k ? (
              <SearchPopover
                label="Search people in Rock"
                placeholder="Search by name"
                minChars={2}
                enterPicks
                initialQuery={typed}
                search={async (query) => (await search(query)).map((p) => ({ id: 'p:' + p.id, label: p.name }))}
                extra={(query) => (query.length >= 2 ? { id: 'guest:' + query, label: 'Add “' + query + '” as a guest' } : null)}
                onClose={() => closeSearch(k)}
                onPick={(option) => {
                  const next = withPerson(value, rawPerson(option.id, option.label));
                  // Someone already there is skipped: nothing changes.
                  if (next !== null) onChange(role.key, next);
                  closeSearch(k);
                }}
              />
            ) : null}
            {offline && k === lastRole ? <p className="v3-small v3-muted v3-bk-off">{PEOPLE_OFFLINE_NOTE}</p> : null}
          </div>
        );
      })}
    </section>,
    host,
  );
}
