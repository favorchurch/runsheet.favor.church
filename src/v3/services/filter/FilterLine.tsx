'use client';

import { MagnifyingGlassIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isOverlayStep, withoutOverlay } from '@/v3/ui/overlayHistory';
import { toneOf } from './tone';
import { ARCHIVED_CHIP, readFilterAddress, writeFilterAddress, type FilterAddress, type FilterChip } from './index';

const EMPTY_ADDRESS: FilterAddress = { show: '', q: '' };

/** Tells every mounted copy of the filter: the campus list stays mounted while Global is shown. */
const CHANGED = 'runsheet:filter-address';

/**
 * The history state without Next's own keys. Handed a state that has them, Next skips its router sync
 * and keeps the old address, so a later refresh would write the filter out of the address again.
 */
export function ownState(): Record<string, unknown> {
  const state: Record<string, unknown> = { ...window.history.state };
  delete state.__NA;
  delete state.__PRIVATE_NEXTJS_INTERNALS_TREE;
  return state;
}

/**
 * Safari refuses more than 100 history writes in 10 seconds, and Next repeats each of ours. Its repeat has
 * no catch, so past the limit the whole app would fall to the error page: fast typing is written in steps.
 */
const TYPING_WRITE_MS = 400;
let lastTypingWrite = 0;
/** The typed filter that is not in the address yet, and the address it belongs to. */
let pending: { from: string; next: FilterAddress; timer: number } | null = null;

function currentAddress(): FilterAddress {
  if (typeof window === 'undefined') return EMPTY_ADDRESS;
  if (pending?.from === window.location.href) return pending.next;
  return readFilterAddress(window.location.search);
}

function writeTyping(next: FilterAddress): void {
  lastTypingWrite = Date.now();
  try {
    window.history.replaceState(ownState(), '', writeFilterAddress(window.location.href, next));
  } catch {
    // The box and the list follow without the address.
  }
}

function dropPending(): void {
  if (pending) window.clearTimeout(pending.timer);
  pending = null;
}

/** Writes what is waiting, unless the address has moved on to another page or filter since. */
function flushTyping(): void {
  const waiting = pending;
  dropPending();
  if (waiting && waiting.from === window.location.href) writeTyping(waiting.next);
}

/** The first change and an emptied box are written at once, a run of changes at most every TYPING_WRITE_MS. */
function typeAddress(next: FilterAddress): void {
  dropPending();
  const wait = lastTypingWrite + TYPING_WRITE_MS - Date.now();
  if (!next.q || wait <= 0) writeTyping(next);
  else pending = { from: window.location.href, next, timer: window.setTimeout(flushTyping, wait) };
}

/**
 * The address holds the filter: pressing a chip pushes a history step for Back; typing rewrites
 * the current step so Back leaves the chip or page instead of stepping through keystrokes.
 */
export function useFilterAddress(): [FilterAddress, (next: FilterAddress) => void] {
  const [value, setValue] = useState<FilterAddress>(EMPTY_ADDRESS);
  useEffect(() => {
    setValue(currentAddress());
    const onPop = () => {
      if (!isOverlayStep()) setValue(currentAddress());
    };
    const onChange = (event: Event) => setValue((event as CustomEvent<FilterAddress>).detail);
    window.addEventListener('popstate', onPop);
    window.addEventListener(CHANGED, onChange);
    // A press may open a service or another list, so the address is complete before anything handles it.
    window.addEventListener('click', flushTyping, true);
    window.addEventListener('pagehide', flushTyping);
    return () => {
      flushTyping();
      lastTypingWrite = 0;
      window.removeEventListener('click', flushTyping, true);
      window.removeEventListener('pagehide', flushTyping);
      window.removeEventListener('popstate', onPop);
      window.removeEventListener(CHANGED, onChange);
    };
  }, []);
  const change = useCallback((next: FilterAddress) => {
    if (currentAddress().show === next.show) typeAddress(next);
    else {
      flushTyping();
      try {
        window.history.pushState(withoutOverlay(ownState()), '', writeFilterAddress(window.location.href, next));
      } catch {
        // The box and the list follow without the address.
      }
    }
    window.dispatchEvent(new CustomEvent(CHANGED, { detail: next }));
  }, []);
  return [value, change];
}

/** Calls back when the address changes under a mounted list, by a chip, by typing or by the router. Returns the way to stop. */
export function onFilterAddress(call: () => void): () => void {
  window.addEventListener(CHANGED, call);
  return () => window.removeEventListener(CHANGED, call);
}

/**
 * A router navigation that changes only the query (the Services link pressed on a filtered /services) keeps the screen
 * mounted and fires no popstate, so the filter reads the address again whenever the router's query changes.
 */
export function useFilterAddressSync(): void {
  const query = useSearchParams();
  useEffect(() => {
    if (!isOverlayStep()) window.dispatchEvent(new CustomEvent(CHANGED, { detail: currentAddress() }));
  }, [query]);
}

export function filterEmptyMessage(chip: FilterChip | null, archived: boolean, query: string, noun = 'services'): string {
  const typed = query.trim();
  if (archived && !typed) return `No archived ${noun}.`;
  return `No ${archived ? 'archived ' : ''}${chip ? `${chip.label} ` : ''}${noun} match${typed ? ` “${typed}”` : ''}.`;
}

/**
 * One 44 px line: a filter box on the left, then clickable words that scroll sideways and fade at
 * edges with more. Planners get Archived as the last chip after a hairline rule.
 */
export function FilterLine({
  value,
  onChange,
  chips,
  archived = false,
  waiting = false,
  label = 'Filter services',
}: {
  value: FilterAddress;
  onChange: (next: FilterAddress) => void;
  chips: readonly FilterChip[];
  archived?: boolean;
  waiting?: boolean;
  label?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const el = stripRef.current;
    if (!el) return;
    const next = { left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 };
    setEdge((was) => (was.left === next.left && was.right === next.right ? was : next));
  }, []);

  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const chosen = el.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (chosen) {
      const room = 32;
      if (chosen.offsetLeft < el.scrollLeft + room) el.scrollLeft = chosen.offsetLeft - room;
      else if (chosen.offsetLeft + chosen.offsetWidth > el.scrollLeft + el.clientWidth - room) {
        el.scrollLeft = chosen.offsetLeft + chosen.offsetWidth - el.clientWidth + room;
      }
    }
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [chips, value.show, measure]);

  const press = (key: string) => onChange({ ...value, show: value.show === key ? '' : key });
  const all = waiting ? [] : archived ? [...chips, { key: ARCHIVED_CHIP, label: 'Archived', words: [] }] : chips;
  const typed = Boolean(value.q && !waiting);

  return (
    <div className="v3-fl" role="search" aria-label={label} data-typed={typed ? '' : undefined}>
      <div className="v3-fl-in">
        <MagnifyingGlassIcon aria-hidden="true" className="v3-ic-s" />
        <input
          ref={inputRef}
          type="search"
          aria-label={label}
          placeholder="Filter"
          disabled={waiting}
          value={value.q}
          onChange={(event) => onChange({ ...value, q: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && value.q) {
              event.preventDefault();
              onChange({ ...value, q: '' });
            }
          }}
        />
        {typed ? (
          <button
            type="button"
            className="v3-fl-x"
            aria-label="Clear filter text"
            onClick={() => {
              onChange({ ...value, q: '' });
              inputRef.current?.focus();
            }}
          >
            <XMarkIcon aria-hidden="true" className="v3-ic-s" />
          </button>
        ) : null}
      </div>
      {all.length > 0 ? (
        <div
          className="v3-fl-strip"
          ref={stripRef}
          role="group"
          aria-label="Show only"
          onScroll={measure}
          data-left={edge.left || undefined}
          data-right={edge.right || undefined}
        >
          {all.map((chip) => (
            <button
              key={chip.key}
              type="button"
              className={chip.key === ARCHIVED_CHIP ? 'v3-fl-chip v3-fl-chip-last' : `v3-fl-chip v3-tone-${toneOf(chip.key)}`}
              aria-pressed={value.show === chip.key}
              // The box keeps the focus: losing it narrows the box and slides the words from under the pointer.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => press(chip.key)}
            >
              {chip.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Disabled filter line used while Services loads so the list keeps its place (issue 543 B). */
export function FilterLineWaiting({ label = 'Filter services' }: { label?: string }) {
  return (
    <div className="v3-svcs-tools">
      <FilterLine value={EMPTY_ADDRESS} onChange={() => undefined} chips={[]} waiting label={label} />
    </div>
  );
}
